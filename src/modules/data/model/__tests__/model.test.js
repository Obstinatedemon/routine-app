import {
  dateKey, monthKey, blocksForDay, ensureBlockIds, upsertBlock, removeBlock,
  editedVersion, findOverlaps, validateBlock, toTimeInput, fromTimeInput,
  CATEGORIES, categoryInfo, fmtMinutes, upcomingBlocks, blockNotes, blocksForDate,
  yearKey, itemScopeKey, newTask, shiftPeriod, periodTitle,
  newObjective, objectiveProgress, objectiveSummary,
  applyChange, fmtDayDate,
  inQuietHours, DEFAULT_QUIET_HOURS,
  inDateRange, rangesMeet, daysSummary, nthOccurrence, countOccurrences, resolveRepeat, repeatMode, dateRangeLabel
} from 'data/model';
import { SEED } from 'data/seed';

describe('dateKey', () => {
  it('uses the local calendar date, not UTC', () => {
    // 1:00 AM local time: toISOString() would give the previous day in IST.
    const d = new Date(2026, 11, 14, 1, 0);
    expect(dateKey(d)).toBe('2026-12-14');
  });

  it('pads month and day', () => {
    expect(dateKey(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(monthKey(new Date(2026, 0, 5))).toBe('2026-01');
  });
});

/** A small block with sensible defaults. */
const block = (over) => ({
  id: over.id || over.key, key: over.key || over.id, title: over.title || over.id,
  start: '09:00', days: [1], category: 'routine', ...over
});

describe('ensureBlockIds', () => {
  it('adds an id to rows without one and keeps existing ids', () => {
    const v = { ...SEED, blocks: [{ ...SEED.blocks[0], id: 'keep' }, SEED.blocks[1]] };
    const out = ensureBlockIds(v);
    expect(out.blocks[0].id).toBe('keep');
    expect(out.blocks[1].id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('gives rows that share a key different ids', () => {
    const out = ensureBlockIds(SEED);
    const temples = out.blocks.filter((b) => b.key === 'temple');
    expect(temples).toHaveLength(2);
    expect(temples[0].id).not.toBe(temples[1].id);
    expect(new Set(out.blocks.map((b) => b.id)).size).toBe(out.blocks.length);
  });

  it('returns the same object when nothing is missing', () => {
    const v = ensureBlockIds(SEED);
    expect(ensureBlockIds(v)).toBe(v);
  });
});

describe('upsertBlock', () => {
  const blocks = [block({ id: 'a', key: 'gym', title: 'Gym' })];

  it('adds a new block with a new id and a random key', () => {
    const out = upsertBlock(blocks, { title: 'Read', start: '20:00', days: [1], category: 'learning' });
    expect(out).toHaveLength(2);
    expect(out[1].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(out[1].key).toMatch(/^[0-9a-f-]{36}$/);
    expect(out[1].key).not.toBe('read');
  });

  it('keeps the stored key when a block is edited, even if the edit changes it', () => {
    const out = upsertBlock(blocks, { ...blocks[0], title: 'Weights', start: '07:00', key: 'changed' });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: 'a', key: 'gym', title: 'Weights', start: '07:00' });
  });

  it('does not store derived fields like startMin or range', () => {
    const [derived] = blocksForDay(blocks, 1);
    const out = upsertBlock(blocks, derived);
    expect(out[0]).not.toHaveProperty('startMin');
    expect(out[0]).not.toHaveProperty('range');
  });
});

describe('removeBlock', () => {
  it('removes only the row with that id, not other rows sharing its key', () => {
    const v = ensureBlockIds(SEED);
    const sunTemple = v.blocks.find((b) => b.key === 'temple' && b.days.includes(0));
    const out = removeBlock(v.blocks, sunTemple.id);
    expect(out).toHaveLength(v.blocks.length - 1);
    expect(out.filter((b) => b.key === 'temple')).toHaveLength(1);
  });
});

describe('editedVersion', () => {
  const current = { ...ensureBlockIds(SEED), id: 'v1', effectiveFrom: '2026-12-13' };

  it('creates a new version from today when the current one started earlier', () => {
    const blocks = removeBlock(current.blocks, current.blocks[0].id);
    const next = editedVersion(current, blocks, '2026-12-20');
    expect(next.id).not.toBe('v1');
    expect(next.effectiveFrom).toBe('2026-12-20');
    expect(next.blocks).toBe(blocks);
    expect(next.dayDetails).toBe(current.dayDetails);
    expect(next.deleted).toBe(false);
    // The past is untouched: the old version still has the removed block.
    expect(current.blocks).toHaveLength(SEED.blocks.length);
  });

  it('updates the version in place when it already started today', () => {
    const blocks = removeBlock(current.blocks, current.blocks[0].id);
    const next = editedVersion(current, blocks, '2026-12-13');
    expect(next.id).toBe('v1');
    expect(next.effectiveFrom).toBe('2026-12-13');
    expect(next.blocks).toBe(blocks);
  });
});

describe('findOverlaps', () => {
  const gym = block({ id: 'gym', start: '08:30', end: '10:30', days: [1, 2] });
  const lunch = block({ id: 'lunch', start: '13:00', end: '13:30', days: [1, 2] });

  it('finds a block that overlaps on a shared day, and names the days', () => {
    const hits = findOverlaps([gym, lunch], { title: 'Run', start: '10:00', end: '11:00', days: [2, 3], category: 'run' });
    expect(hits).toEqual([{ id: 'gym', title: 'gym', range: '8:30 AM–10:30 AM', days: [2] }]);
  });

  it('ignores blocks on other days', () => {
    expect(findOverlaps([gym], { title: 'X', start: '09:00', end: '10:00', days: [3], category: 'run' })).toEqual([]);
  });

  it('treats touching blocks as not overlapping', () => {
    expect(findOverlaps([gym], { title: 'X', start: '10:30', end: '11:00', days: [1], category: 'run' })).toEqual([]);
  });

  it('does not compare a block with its own old row when editing', () => {
    expect(findOverlaps([gym, lunch], { ...gym, start: '09:00' })).toEqual([]);
  });

  it('lets an open-ended block run until the next one, without overlapping it', () => {
    expect(findOverlaps([gym], { title: 'Wake', start: '08:00', days: [1], category: 'routine' })).toEqual([]);
  });

  it('flags an open-ended block that starts inside another block', () => {
    const hits = findOverlaps([gym, lunch], { title: 'Call', start: '09:00', days: [1], category: 'work' });
    expect(hits.map((h) => h.id)).toEqual(['gym']);
  });

  it('finds no overlaps in the seed timetable, including the 24:00 sleep block', () => {
    const v = ensureBlockIds(SEED);
    for (const b of v.blocks) expect(findOverlaps(v.blocks, b)).toEqual([]);
  });
});

describe('validateBlock', () => {
  const ok = { title: 'Gym', start: '08:30', end: '10:30', days: [1], category: 'gym' };

  it('accepts a complete block, with or without an end', () => {
    expect(validateBlock(ok)).toEqual({});
    expect(validateBlock({ ...ok, end: null })).toEqual({});
    expect(validateBlock({ ...ok, start: '23:30', end: '24:00' })).toEqual({});
  });

  it('reports each missing or wrong field', () => {
    expect(validateBlock({ title: ' ', start: '', days: [], category: '' })).toEqual({
      title: 'Enter a title.', start: 'Enter a start time.',
      days: 'Choose at least one day.', category: 'Choose a category.'
    });
    expect(validateBlock({ ...ok, end: '08:00' })).toEqual({ end: 'End must be after the start.' });
    expect(validateBlock({ ...ok, end: '08:30' })).toEqual({ end: 'End must be after the start.' });
    expect(validateBlock({ ...ok, start: '25:00' })).toEqual({ start: 'Enter a start time.' });
  });
});

describe('time inputs', () => {
  it('shows 24:00 as 00:00, since a time input cannot show 24:00', () => {
    expect(toTimeInput('24:00')).toBe('00:00');
    expect(toTimeInput('08:30')).toBe('08:30');
    expect(toTimeInput(null)).toBe('');
  });

  it('stores an end of 00:00 as midnight at the end of the day', () => {
    expect(fromTimeInput('00:00', 'end', '23:00')).toBe('24:00');
    expect(fromTimeInput('', 'end', '23:00')).toBeNull();
  });

  it('keeps a 24:00 start as 24:00, and a real 00:00 start as 00:00', () => {
    expect(fromTimeInput('00:00', 'start', '24:00')).toBe('24:00');
    expect(fromTimeInput('00:00', 'start', '23:00')).toBe('00:00');
  });
});

describe('categoryInfo', () => {
  it('gives every editor category a label and a colour', () => {
    for (const c of CATEGORIES) {
      const info = categoryInfo(c);
      expect(info.label).toBeTruthy();
      expect(info.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(info.tint).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(categoryInfo('care').label).toBe('Skin care');
  });
  it('labels an unknown category by its own name in grey', () => {
    expect(categoryInfo('temple')).toEqual({ label: 'Temple', color: '#80868b', tint: '#ececea' });
  });
});

describe('fmtMinutes', () => {
  it('writes minutes and hours as the Today design does', () => {
    expect(fmtMinutes(45)).toBe('45 min');
    expect(fmtMinutes(120)).toBe('2 h');
    expect(fmtMinutes(65)).toBe('1 h 5 min');
    expect(fmtMinutes(-3)).toBe('0 min');
  });
});

describe('upcomingBlocks', () => {
  it('lists the next two blocks today with the seconds until each', () => {
    const at = new Date(2026, 11, 14, 9, 0); // Monday, during gym
    const up = upcomingBlocks(SEED, at);
    expect(up.map((b) => b.title)).toEqual(['Shower and morning skin care', 'Temple time']);
    expect(up[0]).toMatchObject({ tomorrow: false, secondsUntil: 100 * 60 });
  });

  it('runs into tomorrow when today has too few blocks left', () => {
    const at = new Date(2026, 11, 14, 23, 50); // Monday night
    const up = upcomingBlocks(SEED, at);
    expect(up.map((b) => [b.title, b.tomorrow])).toEqual([['Sleep', false], ['Wake up', true]]);
    expect(up[1].secondsUntil).toBe((10 + 8 * 60) * 60);
  });
});

describe('blockNotes', () => {
  const monday = new Date(2026, 11, 14, 9, 0);
  const notesFor = (key) => blockNotes(SEED, monday, blocksForDate(SEED, monday).find((b) => b.key === key));

  it('puts the day\'s details under the block they belong to', () => {
    expect(notesFor('gym')).toEqual(['Warm-up, lifting, abs (Tue/Thu/Sat), stretching', 'Chest + Triceps']);
    expect(notesFor('shower')).toContain('Hair wash: Triclenz');
    expect(notesFor('night')).toContain('Active: Kojivit');
  });

  it('gives a block with no detail and no day details no notes', () => {
    expect(blockNotes(SEED, monday, { key: 'custom' })).toEqual([]);
  });
});

describe('blocksForDay ranges', () => {
  it('shows a block with no length as a single time, not 12:00 AM–12:00 AM', () => {
    const sleep = blocksForDate(SEED, new Date(2026, 11, 14)).find((b) => b.key === 'sleep');
    expect(sleep.range).toBe('12:00 AM');
  });
});

describe('task levels', () => {
  const d = new Date(2026, 11, 13, 9);

  it('keys each of the five levels', () => {
    expect(yearKey(d)).toBe('2026');
    expect(itemScopeKey('block', d, 'gym')).toBe('2026-12-13|gym');
    expect(itemScopeKey('day', d)).toBe('2026-12-13');
    expect(itemScopeKey('month', d)).toBe('2026-12');
    expect(itemScopeKey('year', d)).toBe('2026');
    expect(itemScopeKey('global', d)).toBe('global');
  });

  it('uses the local date, not UTC, just after midnight', () => {
    const early = new Date(2026, 11, 14, 0, 30); // still 13 Dec in UTC
    expect(itemScopeKey('day', early)).toBe('2026-12-14');
  });

  it('makes a task with the base fields, trimmed text and its category', () => {
    const t = newTask({ scope: 'month', d, text: '  Read 2 books ', category: 'learning' });
    expect(t).toMatchObject({ kind: 'task', scope: 'month', scopeKey: '2026-12', text: 'Read 2 books', done: false, category: 'learning', deleted: false });
    expect(t.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(t.updatedAt).toEqual(expect.any(Number));
    expect(t.date).toBeUndefined();
  });

  it('gives block tasks their date and block', () => {
    const t = newTask({ scope: 'block', d, text: 'Stretch', category: 'gym', blockKey: 'gym' });
    expect(t).toMatchObject({ scopeKey: '2026-12-13|gym', date: '2026-12-13', blockKey: 'gym' });
  });

  it('moves between days, months and years without spilling over', () => {
    expect(dateKey(shiftPeriod('day', d, 19))).toBe('2027-01-01');
    expect(dateKey(shiftPeriod('day', d, -13))).toBe('2026-11-30');
    expect(monthKey(shiftPeriod('month', new Date(2027, 0, 31), 1))).toBe('2027-02');
    expect(monthKey(shiftPeriod('month', d, -12))).toBe('2025-12');
    expect(yearKey(shiftPeriod('year', d, 1))).toBe('2027');
  });

  it('titles periods as on the design', () => {
    expect(periodTitle('day', d, d)).toBe('Today, Sun 13 Dec');
    expect(periodTitle('day', shiftPeriod('day', d, 1), d)).toBe('Tomorrow, Mon 14 Dec');
    expect(periodTitle('day', shiftPeriod('day', d, -1), d)).toBe('Yesterday, Sat 12 Dec');
    expect(periodTitle('day', shiftPeriod('day', d, 5), d)).toBe('Fri 18 Dec');
    expect(periodTitle('month', d, d)).toBe('December 2026');
    expect(periodTitle('year', shiftPeriod('year', d, 1), d)).toBe('2027');
  });

  it('has a Personal category', () => {
    expect(CATEGORIES).toContain('personal');
    expect(categoryInfo('personal')).toMatchObject({ label: 'Personal', color: '#4d7c0f' });
  });
});

describe('block objectives', () => {
  const objectives = [
    { id: 'o1', text: 'Warm-up' },
    { id: 'o2', text: 'Lifting', subs: [{ id: 's1', text: 'Squats' }, { id: 's2', text: 'Lunges' }] }
  ];

  it('makes an objective with an id, trimmed text and no sub-steps', () => {
    const o = newObjective('  Stretching ');
    expect(o).toEqual({ id: expect.any(String), text: 'Stretching', subs: [] });
    expect(newObjective('x').id).not.toBe(o.id);
  });

  it('counts objectives and sub-steps, ignoring ticks for removed ones', () => {
    expect(objectiveProgress(objectives, ['o1', 's2', 'gone'])).toEqual({ done: 2, total: 4 });
    expect(objectiveProgress(undefined, [])).toEqual({ done: 0, total: 0 });
  });

  it('summarises objectives only, and nothing for a block without any', () => {
    expect(objectiveSummary(objectives, ['o1', 's1'])).toBe('1 of 2 objectives');
    expect(objectiveSummary([], [])).toBe('');
    expect(objectiveSummary(undefined, [])).toBe('');
  });

  it('keeps objectives and the key when a block is edited', () => {
    const blocks = [{ id: 'g1', key: 'gym', title: 'Gym', start: '08:30', days: [1], category: 'gym' }];
    const [saved] = upsertBlock(blocks, { ...blocks[0], key: 'changed', objectives });
    expect(saved.key).toBe('gym');
    expect(saved.objectives).toEqual(objectives);
  });

  it('starts a changed objective list from today, leaving earlier days as they were', () => {
    const current = { id: 'v1', updatedAt: 1, deleted: false, effectiveFrom: '2026-12-01', dayDetails: {},
      blocks: [{ id: 'g1', key: 'gym', title: 'Gym', start: '08:30', days: [1], category: 'gym' }] };
    const next = editedVersion(current, upsertBlock(current.blocks, { ...current.blocks[0], objectives }), '2026-12-14');
    expect(next.id).not.toBe('v1');
    expect(next.effectiveFrom).toBe('2026-12-14');
    expect(current.blocks[0].objectives).toBeUndefined();
  });
});

describe('repeat dates', () => {
  const MON_SAT = [1, 2, 3, 4, 5, 6];
  const version = (blocks) => ({ id: 'v', updatedAt: 0, deleted: false, effectiveFrom: '2026-01-01', dayDetails: {}, blocks });
  const b = (key, start, end, extra = {}) => ({ id: key, key, title: key, start, end, days: [0, 1, 2, 3, 4, 5, 6], category: 'routine', ...extra });

  it('reads picked days as people say them', () => {
    expect(daysSummary([0, 1, 2, 3, 4, 5, 6])).toBe('Every day');
    expect(daysSummary([5, 1, 3, 2, 4])).toBe('Weekdays');
    expect(daysSummary([6, 0])).toBe('Weekends');
    expect(daysSummary([1, 2, 3, 4])).toBe('Mon–Thu');
    expect(daysSummary(MON_SAT)).toBe('Mon–Sat');
    expect(daysSummary([5, 6, 0])).toBe('Fri–Sun');
    expect(daysSummary([1, 3, 5])).toBe('Mon, Wed, Fri');
    expect(daysSummary([1, 2])).toBe('Mon, Tue');
  });

  it('includes both the start and the end day', () => {
    const r = { startDate: '2026-12-14', endDate: '2026-12-20' };
    expect(['2026-12-13', '2026-12-14', '2026-12-20', '2026-12-21'].map((k) => inDateRange(r, k))).toEqual([false, true, true, false]);
    expect(inDateRange({}, '1999-01-01')).toBe(true);
    expect(inDateRange({ startDate: '2026-12-14' }, '2099-01-01')).toBe(true);
  });

  it('finds the n-th picked day, counting from the start even when it is not a picked day', () => {
    expect(nthOccurrence('2026-12-14', MON_SAT, 1)).toBe('2026-12-14'); // Monday
    expect(nthOccurrence('2026-12-14', MON_SAT, 7)).toBe('2026-12-21'); // skips Sunday 20th
    expect(nthOccurrence('2026-12-13', [1], 1)).toBe('2026-12-14'); // Sunday start, Mondays only
    expect(nthOccurrence('2026-12-14', [1], 3)).toBe('2026-12-28');
    expect(nthOccurrence('2026-12-14', [], 3)).toBeNull();
  });

  it('counts the picked days in a range across a month and year end', () => {
    expect(countOccurrences('2026-12-14', '2026-12-20', MON_SAT)).toBe(6);
    expect(countOccurrences('2026-12-28', '2027-01-03', [0])).toBe(1);
    expect(countOccurrences('2026-12-14', '2026-12-14', [0])).toBe(0);
  });

  it('shows a block only on days inside its dates', () => {
    const v = version([b('a', '08:00', '09:00', { startDate: '2026-12-15', endDate: '2026-12-16' }), b('z', '20:00', '21:00')]);
    const keys = (y, m, d) => blocksForDate(v, new Date(y, m, d, 10)).map((x) => x.key);
    expect(keys(2026, 11, 14)).toEqual(['z']);
    expect(keys(2026, 11, 15)).toEqual(['a', 'z']);
    expect(keys(2026, 11, 16)).toEqual(['a', 'z']);
    expect(keys(2026, 11, 17)).toEqual(['z']);
  });

  it('lets an open-ended block run on when the next block is outside its dates', () => {
    const v = version([b('read', '18:00', null), b('gym', '19:00', '20:00', { endDate: '2026-12-14' }), b('dinner', '21:00', '21:30')]);
    const read = (d) => blocksForDate(v, d).find((x) => x.key === 'read').range;
    expect(read(new Date(2026, 11, 14, 10))).toBe('6:00 PM–7:00 PM');
    expect(read(new Date(2026, 11, 15, 10))).toBe('6:00 PM–9:00 PM');
  });

  it('flags overlaps only when the date ranges meet', () => {
    const plan = b('plan', '08:00', '09:00', { endDate: '2027-03-31' });
    expect(rangesMeet(plan, { startDate: '2027-04-01' })).toBe(false);
    expect(rangesMeet(plan, { startDate: '2027-03-31' })).toBe(true);
    expect(rangesMeet({}, plan)).toBe(true);
    expect(findOverlaps([plan], { title: 'New', start: '08:30', end: '09:30', days: [1], startDate: '2027-04-01' })).toEqual([]);
    expect(findOverlaps([plan], { title: 'New', start: '08:30', end: '09:30', days: [1], startDate: '2027-03-01' })
      .map((o) => o.id)).toEqual(['plan']);
  });

  describe('resolveRepeat', () => {
    const r = (over) => resolveRepeat({ days: MON_SAT, startDate: '2026-12-14', mode: 'never', ...over });

    it('never: from the start date, no end', () => {
      expect(r()).toEqual({ invalid: false, line1: 'Mon–Sat, from 14 Dec 2026',
        line2: 'No end date. It keeps repeating until you stop it.', fields: { startDate: '2026-12-14' } });
      expect(r({ startDate: '' })).toMatchObject({ invalid: false, line1: 'Mon–Sat', fields: {} });
    });

    it('on a date: counts the times, both dates included', () => {
      expect(r({ mode: 'date', endDate: '2026-12-20' })).toEqual({ invalid: false,
        line1: 'Mon–Sat · 14 Dec 2026 → 20 Dec 2026', line2: '6 times in this range, both dates included.',
        fields: { startDate: '2026-12-14', endDate: '2026-12-20' } });
      expect(r({ mode: 'date', endDate: '2026-12-14' }).line2).toBe('1 time in this range, both dates included.');
      expect(r({ mode: 'date', startDate: '', endDate: '2026-12-20' })).toMatchObject({ invalid: false,
        line1: 'Mon–Sat, until 20 Dec 2026', fields: { endDate: '2026-12-20' } });
    });

    it('after N times: saves the count and the end date it gives', () => {
      expect(r({ mode: 'count', repeatCount: '7' })).toEqual({ invalid: false,
        line1: 'Mon–Sat · 14 Dec 2026 → 21 Dec 2026', line2: '7 times. The last one is on 21 Dec 2026.',
        fields: { startDate: '2026-12-14', endDate: '2026-12-21', repeatCount: 7 } });
      expect(r({ mode: 'count', repeatCount: 1 }).line2).toBe('1 time. The last one is on 14 Dec 2026.');
    });

    it('explains every choice that cannot be saved', () => {
      const bad = (over) => { const x = r(over); return x.invalid ? [x.line1, x.line2] : x; };
      expect(bad({ days: [] })).toEqual(['Pick at least one day', 'The block repeats on the days you pick.']);
      expect(bad({ mode: 'date' })).toEqual(['Pick an end date', 'Or choose “After … times” or “Never”.']);
      expect(bad({ mode: 'date', endDate: '2026-12-13' })).toEqual(['The end date is before the start', 'Pick an end on or after 14 Dec 2026.']);
      expect(bad({ mode: 'date', days: [0], endDate: '2026-12-19' })).toEqual(['None of the picked days fall in this range', 'Pick other days or other dates.']);
      expect(bad({ mode: 'count', startDate: '', repeatCount: 5 })).toEqual(['Pick a start date', 'Counting starts from this day.']);
      for (const n of ['', '0', '1000', '2.5', 'x']) {
        expect(bad({ mode: 'count', repeatCount: n })).toEqual(['Enter how many times', 'A whole number from 1 to 999.']);
      }
    });
  });

  it('knows the editor mode of a saved block', () => {
    expect(repeatMode({})).toBe('never');
    expect(repeatMode({ endDate: '2027-01-01' })).toBe('date');
    expect(repeatMode({ endDate: '2027-01-01', repeatCount: 5 })).toBe('count');
  });

  it('labels dated blocks for the timetable', () => {
    const today = '2026-12-14';
    expect(dateRangeLabel({}, today)).toBe('');
    expect(dateRangeLabel({ endDate: '2026-12-13' }, today)).toBe('Ended 13 Dec');
    expect(dateRangeLabel({ startDate: '2027-01-01', endDate: '2027-03-31' }, today)).toBe('From 1 Jan');
    expect(dateRangeLabel({ startDate: '2026-12-01', endDate: '2027-03-31' }, today)).toBe('Until 31 Mar');
    expect(dateRangeLabel({ startDate: '2026-12-01' }, today)).toBe('');
  });

  it('keeps repeat fields and the key when a block is edited', () => {
    const [saved] = upsertBlock([b('gym', '08:30', '10:30')],
      { ...b('gym', '08:30', '10:30'), key: 'changed', startDate: '2026-12-14', endDate: '2026-12-21', repeatCount: 7 });
    expect(saved).toMatchObject({ key: 'gym', startDate: '2026-12-14', endDate: '2026-12-21', repeatCount: 7 });
  });
});

describe('applyChange: timetable changes from a chosen date', () => {
  const gym = { id: 'g', key: 'gym', title: 'Gym', start: '08:30', end: '10:30', days: [1], category: 'gym' };
  const run = { id: 'r', key: 'run', title: 'Run', start: '17:00', end: '18:00', days: [3], category: 'run' };
  const v = (id, effectiveFrom, blocks) => ({ id, updatedAt: 1, deleted: false, effectiveFrom, dayDetails: { 1: { gym: 'Legs' } }, blocks });
  const now = v('v1', '2026-12-01', [gym, run]);

  it('starts a change on a later date as a new version, leaving earlier days alone', () => {
    const out = applyChange([now], '2026-12-21', { type: 'upsert', block: { ...gym, start: '07:00' } });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ effectiveFrom: '2026-12-21', dayDetails: now.dayDetails });
    expect(out[0].id).not.toBe('v1');
    expect(out[0].blocks.find((b) => b.id === 'g')).toMatchObject({ key: 'gym', start: '07:00' });
    expect(now.blocks[0].start).toBe('08:30');
  });

  it('updates the version that already starts that day, instead of adding one', () => {
    const planned = v('v2', '2026-12-21', [gym, run]);
    const out = applyChange([now, planned], '2026-12-21', { type: 'upsert', block: { ...run, title: 'Easy run' } });
    expect(out.map((x) => x.id)).toEqual(['v2']);
    expect(out[0].blocks.find((b) => b.id === 'r').title).toBe('Easy run');
  });

  it('carries the change into later versions, which keep their own edits', () => {
    const later = v('v3', '2026-12-28', [{ ...gym, title: 'Weights' }, run]);
    const out = applyChange([now, later], '2026-12-21', { type: 'upsert', block: { ...gym, start: '07:00' } });
    expect(out.map((x) => x.effectiveFrom)).toEqual(['2026-12-21', '2026-12-28']);
    expect(out[1].id).toBe('v3');
    expect(out[1].blocks.find((b) => b.id === 'g')).toMatchObject({ key: 'gym', title: 'Weights', start: '07:00' });
  });

  it('clears a field in later versions when the change removes it', () => {
    const dated = { ...gym, endDate: '2027-03-31' };
    const later = v('v3', '2026-12-28', [dated]);
    const { endDate, ...open } = dated;
    const out = applyChange([v('v1', '2026-12-01', [dated]), later], '2026-12-21', { type: 'upsert', block: open });
    expect(out[1].blocks[0]).not.toHaveProperty('endDate');
  });

  it('adds a new block to later versions with the same id and key', () => {
    const later = v('v3', '2026-12-28', [gym]);
    const out = applyChange([now, later], '2026-12-21', { type: 'upsert', block: { title: 'Read', start: '22:00', days: [1], category: 'learning' } });
    const added = out[0].blocks.find((b) => b.title === 'Read');
    expect(added.key).toEqual(expect.any(String));
    expect(out[1].blocks.find((b) => b.title === 'Read')).toEqual(added);
  });

  it('leaves a block deleted where a later version deleted it', () => {
    const later = v('v3', '2026-12-28', [run]);
    const out = applyChange([now, later], '2026-12-21', { type: 'upsert', block: { ...gym, start: '07:00' } });
    expect(out[1].blocks.map((b) => b.id)).toEqual(['r']);
  });

  it('deletes from the chosen date on, keeping earlier days', () => {
    const later = v('v3', '2026-12-28', [gym, run]);
    const out = applyChange([now, later], '2026-12-21', { type: 'remove', id: 'g' });
    expect(out.map((x) => x.blocks.map((b) => b.id))).toEqual([['r'], ['r']]);
    expect(now.blocks.map((b) => b.id)).toEqual(['g', 'r']);
  });

  it('refuses a date before the first version', () => {
    expect(() => applyChange([now], '2026-11-30', { type: 'remove', id: 'g' })).toThrow('No timetable in effect on 2026-11-30');
  });

  it('formats a day as "Mon 21 Dec"', () => {
    expect(fmtDayDate('2026-12-21')).toBe('Mon 21 Dec');
  });
});

describe('inQuietHours', () => {
  const m = (h, min = 0) => h * 60 + min;
  it('is never quiet while switched off or with no setting', () => {
    expect(inQuietHours(m(23), DEFAULT_QUIET_HOURS)).toBe(false);
    expect(inQuietHours(m(23), null)).toBe(false);
  });

  it('runs across midnight: from inside, to outside', () => {
    const q = { on: true, from: '22:00', to: '07:00' };
    expect([m(21, 59), m(22), m(23, 30), m(0), m(6, 59), m(7), m(12)].map((x) => inQuietHours(x, q)))
      .toEqual([false, true, true, true, true, false, false]);
  });

  it('works within one day, and the same start and end means none', () => {
    const q = { on: true, from: '13:00', to: '14:30' };
    expect([m(12, 59), m(13), m(14, 29), m(14, 30)].map((x) => inQuietHours(x, q))).toEqual([false, true, true, false]);
    expect(inQuietHours(m(13), { on: true, from: '13:00', to: '13:00' })).toBe(false);
  });
});
