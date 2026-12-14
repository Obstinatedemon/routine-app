import {
  dateKey, monthKey, blocksForDay, ensureBlockIds, upsertBlock, removeBlock,
  editedVersion, findOverlaps, validateBlock, toTimeInput, fromTimeInput,
  CATEGORIES, categoryInfo, fmtMinutes, upcomingBlocks, blockNotes, blocksForDate,
  yearKey, itemScopeKey, newTask, shiftPeriod, periodTitle,
  newObjective, objectiveProgress, objectiveSummary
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
