import { computeStreaks, forgetStreakCache, loadStreaks, MAX_STREAK_DAYS } from 'data/streaks';
import { blockLogId, dateKey } from 'data/model';
import { createLocalStore } from 'data/store';

// Mon 14 Dec 2026, 9:00 AM. Gym runs 8:00–9:00 Mon–Sat; Read 21:00–22:00 every day.
const now = new Date(2026, 11, 14, 9, 0);
const gym = { id: 'g', key: 'gym', title: 'Gym', start: '08:00', end: '09:00', days: [1, 2, 3, 4, 5, 6], category: 'gym' };
const read = { id: 'r', key: 'read', title: 'Read', start: '21:00', end: '22:00', days: [0, 1, 2, 3, 4, 5, 6], category: 'learning' };
const version = (id, effectiveFrom, blocks) => ({ id, updatedAt: 1, deleted: false, effectiveFrom, dayDetails: {}, blocks });
const v1 = version('v1', '2026-01-01', [gym, read]);
const day = (back) => dateKey(new Date(2026, 11, 14 - back, 12));
/** Marks: [daysBack, key, status]. */
const marks = (list) => new Map(list.map(([back, key, status]) => [blockLogId(day(back), key), status]));
const doneEvery = (key, fromBack, toBack) => {
  const out = [];
  for (let b = fromBack; b <= toBack; b++) out.push([b, key, 'done']);
  return out;
};

describe('computeStreaks', () => {
  it('counts a block done in a row, skipping days it isn’t on', () => {
    // Gym done Sat 12, Fri 11, Thu 10 (Sun 13 has no gym); skipped Wed 9.
    const s = computeStreaks([v1], marks([[2, 'gym', 'done'], [3, 'gym', 'done'], [4, 'gym', 'done'], [5, 'gym', 'skipped'], [6, 'gym', 'done']]), now);
    expect(s.blocks.gym).toBe(3);
  });

  it('lets today’s unmarked blocks wait, but counts them once done', () => {
    const past = [[1, 'read', 'done'], [2, 'read', 'done']];
    expect(computeStreaks([v1], marks(past), now).blocks.read).toBe(2);
    expect(computeStreaks([v1], marks([...past, [0, 'read', 'done']]), now).blocks.read).toBe(3);
    expect(computeStreaks([v1], marks([...past, [0, 'read', 'skipped']]), now).blocks.read).toBe(0);
  });

  it('breaks on an earlier day left unmarked', () => {
    expect(computeStreaks([v1], marks([[1, 'read', 'done'], [3, 'read', 'done']]), now).blocks.read).toBe(1);
  });

  it('counts complete days at 80% by default, and the threshold can change', () => {
    // Sat 12: 2 of 2 done; Fri 11: 1 of 2 (50%); Sun 13: only Read, done.
    const m = marks([[1, 'read', 'done'], [2, 'gym', 'done'], [2, 'read', 'done'], [3, 'gym', 'done']]);
    expect(computeStreaks([v1], m, now).day).toBe(2);
    expect(computeStreaks([v1], m, now, { threshold: 50 }).day).toBe(3); // Fri 11 now counts; Thu 10 had nothing done
  });

  it('leaves the day streak alone while today is below the threshold, and adds today once met', () => {
    const m = [[1, 'read', 'done']];
    expect(computeStreaks([v1], marks(m), now).day).toBe(1);
    expect(computeStreaks([v1], marks([...m, [0, 'gym', 'done']]), now).day).toBe(1); // 1 of 2 today
    expect(computeStreaks([v1], marks([...m, [0, 'gym', 'done'], [0, 'read', 'done']]), now).day).toBe(2);
  });

  it('follows the timetable in effect each day, and stops before the first one', () => {
    // From Fri 11 Read moved to a new version without Gym; before that only v1.
    const v2 = version('v2', day(3), [read]);
    const m = marks([[1, 'read', 'done'], [2, 'read', 'done'], [3, 'read', 'done']]);
    // Mon 7 to Thu 10 use v1, where Gym was not done: the day streak stops at Thu 10.
    expect(computeStreaks([v1, v2], m, now).day).toBe(3);
    const fresh = version('v0', day(2), [read]);
    expect(computeStreaks([fresh], marks(doneEvery('read', 1, 10)), now)).toMatchObject({ day: 2, blocks: { read: 2 }, reachedFrom: null });
  });

  describe('optional blocks (RT-14)', () => {
    const temple = { id: 't', key: 'temple', title: 'Temple', start: '10:55', end: '11:15', days: [0, 1, 2, 3, 4, 5, 6], category: 'routine', optional: true };
    const v = version('vo', '2026-01-01', [read, temple]);

    it('skipping one leaves its own streak as it was; leaving it unmarked still ends it', () => {
      const m = marks([[1, 'temple', 'done'], [2, 'temple', 'skipped'], [3, 'temple', 'done'], [4, 'temple', 'skipped'], [5, 'temple', 'done']]);
      expect(computeStreaks([v], m, now).blocks.temple).toBe(3);
      const gap = marks([[1, 'temple', 'done'], [3, 'temple', 'done']]); // Sat 12 unmarked
      expect(computeStreaks([v], gap, now).blocks.temple).toBe(1);
    });

    it('never counts towards a complete day, skipped, unmarked or done', () => {
      // Read done Sun 13 to Wed 9; temple skipped, unmarked or done in between.
      const m = marks([...doneEvery('read', 1, 5), [1, 'temple', 'skipped'], [3, 'temple', 'done']]);
      expect(computeStreaks([v], m, now).day).toBe(5);
    });

    it('can’t make up for a required block that wasn’t done', () => {
      // Sun 13: Read skipped, temple done. Only Read counts: 0 of 1, not complete.
      expect(computeStreaks([v], marks([[1, 'read', 'skipped'], [1, 'temple', 'done'], [2, 'read', 'done']]), now).day).toBe(0);
    });

    it('skips a day that has only optional blocks', () => {
      const sundayTemple = { ...temple, days: [0] };
      const readWeekdays = { ...read, days: [1, 2, 3, 4, 5, 6] };
      const w = version('vw', '2026-01-01', [readWeekdays, sundayTemple]);
      // Sun 13 has only the temple, left unmarked: Sat 12 and Fri 11 still count.
      expect(computeStreaks([w], marks(doneEvery('read', 2, 3)), now).day).toBe(2);
    });
  });

  it('says how far back a streak still runs when the marks stop', () => {
    const s = computeStreaks([v1], marks(doneEvery('read', 1, 40)), now, { from: day(30) });
    expect(s.blocks.read).toBe(30);
    expect(s.reachedFrom).toBe(day(31));
    // Every streak already ended inside the marks: nothing more to read.
    expect(computeStreaks([v1], marks([[1, 'read', 'skipped']]), now, { from: day(30) }).reachedFrom).toBeNull();
  });
});

describe('loadStreaks', () => {
  let store;
  let reads;
  beforeEach(async () => {
    localStorage.clear();
    store = createLocalStore('streaks');
    await store.saveSchedule(version('v', '2025-06-01', [read]));
    reads = [];
    const list = store.listBlockLogs.bind(store);
    store.listBlockLogs = (from, to) => {
      reads.push([from, to]);
      return list(from, to);
    };
  });

  it('reads further back only while a streak keeps going', async () => {
    for (let b = 1; b <= 45; b++) await store.setBlockStatus(day(b), 'read', 'done');
    const s = await loadStreaks(store, now);
    expect(s.blocks.read).toBe(45);
    expect(reads.length).toBe(3); // today, 30 days, then 60 days back
  });

  it('then reads only today again, and the days in between after a new day', async () => {
    await store.setBlockStatus(day(1), 'read', 'done');
    await loadStreaks(store, now);
    reads = [];
    await store.setBlockStatus(day(0), 'read', 'done');
    expect((await loadStreaks(store, now)).blocks.read).toBe(2);
    expect(reads).toEqual([[day(0), day(0)]]);
    reads = [];
    const tomorrow = new Date(2026, 11, 15, 9, 0);
    expect((await loadStreaks(store, tomorrow)).blocks.read).toBe(2);
    expect(reads).toEqual([['2026-12-15', '2026-12-15'], [day(0), day(0)]]);
  });

  it('reads past days again after forgetStreakCache', async () => {
    await loadStreaks(store, now);
    await store.setBlockStatus(day(1), 'read', 'done'); // as if synced from another device
    expect((await loadStreaks(store, now)).blocks.read).toBe(0);
    forgetStreakCache(store);
    expect((await loadStreaks(store, now)).blocks.read).toBe(1);
  });

  it('never reads more than a year back', async () => {
    for (let b = 1; b <= MAX_STREAK_DAYS + 5; b++) await store.setBlockStatus(dateKey(new Date(2026, 11, 14 - b, 12)), 'read', 'done');
    const s = await loadStreaks(store, now);
    expect(s.blocks.read).toBe(MAX_STREAK_DAYS - 1);
    expect(reads.every(([from]) => from >= dateKey(new Date(2026, 11, 14 - (MAX_STREAK_DAYS - 1), 12)))).toBe(true);
  });
});
