import {
  currentProgress,
  isCheckGoal,
  newGoal,
  percentDone,
  periodFor,
  progressText,
  stepProgress,
  validateGoal,
  withProgress
} from 'data/goals';

const dec14 = new Date(2026, 11, 14, 9, 0);
const dec15 = new Date(2026, 11, 15, 9, 0);
const jan1 = new Date(2027, 0, 1, 9, 0);

const water = () => newGoal({ horizon: 'daily', title: ' Drink water ', unit: 'glasses', target: 8, progress: 3 }, dec14);

describe('data/goals: periods (RT-17)', () => {
  it('a daily goal counts per day, a monthly goal per month, a long-term goal never resets', () => {
    expect(periodFor('daily', dec14)).toBe('2026-12-14');
    expect(periodFor('monthly', dec14)).toBe('2026-12');
    expect(periodFor('long', dec14)).toBeNull();
  });

  it('new goal: record fields, trimmed text, progress for today', () => {
    const g = water();
    expect(g).toMatchObject({ horizon: 'daily', title: 'Drink water', unit: 'glasses', target: 8, progress: 3, period: '2026-12-14', deleted: false, auto: null });
    expect(typeof g.id).toBe('string');
    expect(typeof g.updatedAt).toBe('number');
  });

  it('a daily goal starts again at 0 the next day, and the first change saves the new day', () => {
    const g = water();
    expect(currentProgress(g, dec14)).toBe(3);
    expect(currentProgress(g, dec15)).toBe(0);
    const next = stepProgress(g, 1, dec15);
    expect(next).toMatchObject({ progress: 1, period: '2026-12-15' });
  });

  it('a monthly goal keeps its value all month and restarts in the next', () => {
    const g = newGoal({ horizon: 'monthly', title: 'Read', unit: 'books', target: 2, progress: 1 }, dec14);
    expect(currentProgress(g, new Date(2026, 11, 31, 23, 59))).toBe(1);
    expect(currentProgress(g, jan1)).toBe(0);
  });

  it('a long-term goal keeps its value whatever the date', () => {
    const g = newGoal({ horizon: 'long', title: 'Save', unit: 'k', target: 100, progress: 40 }, dec14);
    expect(currentProgress(g, jan1)).toBe(40);
    expect(stepProgress(g, 1, jan1)).toMatchObject({ progress: 41, period: null });
  });
});

describe('data/goals: progress (RT-17, RT-18)', () => {
  it('− never goes below 0', () => {
    const g = withProgress(water(), 0, dec14);
    expect(stepProgress(g, -1, dec14).progress).toBe(0);
    expect(withProgress(g, -5, dec14).progress).toBe(0);
  });

  it('the bar shows the share of the target and stops at full; going past the target is kept', () => {
    const g = water();
    expect(percentDone(g, dec14)).toBe(38); // 3 of 8
    const over = withProgress(g, 12, dec14);
    expect(percentDone(over, dec14)).toBe(100);
    expect(progressText(over, dec14)).toBe('12 / 8 glasses');
    expect(percentDone(withProgress(g, 8, dec14), dec14)).toBe(100);
    expect(percentDone(withProgress(g, 7.9, dec14), dec14)).toBe(99);
  });

  it('decimals stay tidy', () => {
    const g = newGoal({ horizon: 'long', title: 'Run', unit: 'km', target: 10, progress: 0.1 }, dec14);
    expect(withProgress(g, 0.1 + 0.2, dec14).progress).toBe(0.3);
    expect(progressText(withProgress(g, 0.1 + 0.2, dec14), dec14)).toBe('0.3 / 10 km');
  });

  it('target 1 with no unit is a yes/no goal; with a unit it is a counter', () => {
    const yes = newGoal({ horizon: 'daily', title: 'Meditate', unit: '', target: 1 }, dec14);
    expect(isCheckGoal(yes)).toBe(true);
    expect(progressText(yes, dec14)).toBe('Not done yet');
    expect(progressText(withProgress(yes, 1, dec14), dec14)).toBe('Done');
    expect(isCheckGoal({ ...yes, unit: 'book' })).toBe(false);
    expect(isCheckGoal({ ...yes, target: 2 })).toBe(false);
    expect(progressText({ ...yes, target: 3 }, dec14)).toBe('0 / 3');
  });

  it('validation', () => {
    expect(validateGoal({ title: ' ', target: 1, progress: 0 })).toBe('Give the goal a name.');
    expect(validateGoal({ title: 'A', target: 0, progress: 0 })).toBe('The target must be more than 0.');
    expect(validateGoal({ title: 'A', target: '', progress: 0 })).toBe('The target must be more than 0.');
    expect(validateGoal({ title: 'A', target: 1, progress: -1 })).toBe('Progress can’t be below 0.');
    expect(validateGoal({ title: 'A', target: 1, progress: 0 })).toBe('');
  });
});

describe('data/goals: progress from blocks (RT-19)', () => {
  // Mon 14 Dec 2026. Course 18:00–20:00 (learning) Mon; Read 21:00–22:00 (learning) daily; Gym 08:00–09:00.
  const { autoProgress, autoText, autoFrom, loadAutoProgress } = require('data/goals');
  const { blockLogId } = require('data/model');
  const { createLocalStore } = require('data/store');
  const course = { id: 'c', key: 'course', title: 'Course', start: '18:00', end: '20:00', days: [1], category: 'learning' };
  const read = { id: 'r', key: 'read', title: 'Read', start: '21:00', end: '22:00', days: [0, 1, 2, 3, 4, 5, 6], category: 'learning' };
  const gym = { id: 'g', key: 'gym', title: 'Gym', start: '08:00', end: '09:00', days: [1, 2, 3, 4, 5, 6], category: 'gym' };
  const v1 = { id: 'v1', updatedAt: 1, deleted: false, effectiveFrom: '2026-01-01', dayDetails: {}, blocks: [course, read, gym] };
  const auto = (horizon, measure = 'hours', since = '2026-12-01') =>
    ({ ...newGoal({ horizon, title: 'Learn', unit: 'hours', target: 10 }, dec14), auto: { category: 'learning', measure, since } });
  const marks = (list) => new Map(list.map(([date, key, status]) => [blockLogId(date, key), status]));

  it('marking a 2-hour learning block done adds 2 hours; undoing or skipping adds nothing', () => {
    const g = auto('daily');
    expect(autoProgress(g, [v1], marks([['2026-12-14', 'course', 'done']]), dec14)).toBe(2);
    expect(autoProgress(g, [v1], marks([]), dec14)).toBe(0);
    expect(autoProgress(g, [v1], marks([['2026-12-14', 'course', 'skipped']]), dec14)).toBe(0);
    expect(autoProgress(g, [v1], marks([['2026-12-14', 'gym', 'done']]), dec14)).toBe(0); // other category
    expect(autoProgress(g, [v1], marks([['2026-12-14', 'course', 'done'], ['2026-12-14', 'read', 'done']]), dec14)).toBe(3);
  });

  it('counts blocks instead of hours when asked', () => {
    const g = auto('daily', 'count');
    expect(autoProgress(g, [v1], marks([['2026-12-14', 'course', 'done'], ['2026-12-14', 'read', 'done']]), dec14)).toBe(2);
  });

  it('a daily goal counts today only; a monthly goal this month only', () => {
    const m = marks([['2026-11-30', 'read', 'done'], ['2026-12-01', 'read', 'done'], ['2026-12-13', 'read', 'done'], ['2026-12-14', 'read', 'done']]);
    expect(autoProgress(auto('daily'), [v1], m, dec14)).toBe(1);
    expect(autoProgress(auto('monthly'), [v1], m, dec14)).toBe(3);
    expect(autoFrom(auto('monthly'), dec14)).toBe('2026-12-01');
  });

  it('a long-term goal counts from the day it was linked, a year back at most', () => {
    const m = marks([['2026-12-12', 'read', 'done'], ['2026-12-13', 'read', 'done']]);
    expect(autoProgress(auto('long', 'hours', '2026-12-13'), [v1], m, dec14)).toBe(1);
    expect(autoFrom(auto('long', 'hours', '2020-01-01'), dec14)).toBe('2025-12-14');
  });

  it('uses the timetable in effect on each day', () => {
    const v2 = { ...v1, id: 'v2', effectiveFrom: '2026-12-14', blocks: [{ ...course, end: '19:00' }] };
    const m = marks([['2026-12-07', 'course', 'done'], ['2026-12-14', 'course', 'done']]);
    expect(autoProgress(auto('monthly'), [v2, v1], m, dec14)).toBe(3); // 2 h then 1 h
  });

  it('labels the source, and manual goals have none', () => {
    expect(autoText(auto('daily'))).toBe('From Learning blocks');
    expect(autoText(water())).toBe('');
  });

  it('loads through the store, and an undo takes the hours back', async () => {
    localStorage.clear();
    const store = createLocalStore('auto-goals');
    await store.saveSchedule(v1);
    const g = auto('daily');
    await store.setBlockStatus('2026-12-14', 'course', 'done');
    expect((await loadAutoProgress(store, [g, water()], dec14)).get(g.id)).toBe(2);
    await store.setBlockStatus('2026-12-14', 'course', null);
    expect((await loadAutoProgress(store, [g], dec14)).get(g.id)).toBe(0);
    expect((await loadAutoProgress(store, [water()], dec14)).size).toBe(0);
  });
});
