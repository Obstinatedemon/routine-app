// @ts-check
// Streaks (FR-09): how many times in a row each block was done, and how many
// days in a row were complete (a set share of the day's blocks done, 80% by
// default). Worked out from the marks and the timetable versions, so planned
// changes and repeat dates count; nothing extra is stored.
import { blockLogId, blocksForDate, dateKey, dayOf } from 'data/model';

export const DEFAULT_STREAK_THRESHOLD = 80;
/** Choices offered in Settings, in percent. */
export const STREAK_THRESHOLDS = [50, 60, 70, 80, 90, 100];
/** The furthest back a streak is counted. */
export const MAX_STREAK_DAYS = 366;

/**
 * A day's count for streaks and the history: its required blocks (optional
 * ones never count, RT-14) and how many of them are done.
 * @param {{ key: string, optional?: boolean }[]} list  the day's blocks
 * @param {string} date
 * @param {Map<string, 'done' | 'skipped'>} statusById
 */
export function dayScore(list, date, statusById) {
  const required = list.filter((b) => !b.optional);
  const done = required.filter((b) => statusById.get(blockLogId(date, b.key)) === 'done').length;
  return { required: required.length, done };
}

/** At least `threshold` percent done. @param {number} required @param {number} done @param {number} threshold */
export const isComplete = (required, done, threshold) => required > 0 && done * 100 >= threshold * required;

/** Noon on the day `back` days before `now`: safe from clock changes. */
const dayBefore = (/** @type {Date} */ now, /** @type {number} */ back) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, 12);

/**
 * @typedef {{ day: number, blocks: Record<string, number>, reachedFrom: string | null }} Streaks
 *   day: complete days in a row; blocks: block key -> times done in a row;
 *   reachedFrom: the earliest date a streak still ran back to (null when every
 *   streak ended inside the marks given), so the caller knows to load more.
 */

/**
 * Today is still going: its blocks and the day only count once done (or, for
 * the day, once the threshold is met), and never break a streak. Every earlier
 * occurrence that isn't done breaks the block's streak, and every earlier day
 * below the threshold breaks the day streak. Days with no blocks are skipped.
 *
 * Optional blocks (RT-14) never break a streak: skipping one leaves its own
 * streak as it was (left unmarked, it still ends it), and they don't count
 * towards a complete day, so a day with only optional blocks is skipped.
 * @param {import('data/model').ScheduleVersion[]} versions
 * @param {Map<string, 'done' | 'skipped'>} statusById  blockLogId(date, key) -> status
 * @param {Date} now
 * @param {{ threshold?: number, from?: string }} [options]
 *   from: the earliest date the marks cover; counting stops there.
 * @returns {Streaks}
 */
export function computeStreaks(versions, statusById, now, { threshold = DEFAULT_STREAK_THRESHOLD, from = '' } = {}) {
  const sorted = [...versions].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  /** @type {Record<string, number>} */
  const blocks = {};
  /** Keys whose streak has ended. */
  const ended = new Set();
  let day = 0;
  let dayEnded = false;
  let reachedFrom = /** @type {string | null} */ (null);

  for (let back = 0; back < MAX_STREAK_DAYS; back++) {
    const d = dayBefore(now, back);
    const date = dateKey(d);
    if (from && date < from) {
      // The marks stop here, but some streak may run on: say where.
      reachedFrom = dayEnded && Object.keys(blocks).every((k) => ended.has(k)) ? null : date;
      break;
    }
    const version = sorted.filter((v) => v.effectiveFrom <= date).pop();
    if (!version) break; // before the first timetable
    const today = back === 0;
    const list = blocksForDate(version, d);
    const { required, done } = dayScore(list, date, statusById);
    for (const b of list) {
      const status = statusById.get(blockLogId(date, b.key));
      if (ended.has(b.key)) continue;
      if (status === 'done') blocks[b.key] = (blocks[b.key] || 0) + 1;
      else if (status === 'skipped' && b.optional) continue;
      else if (!(today && !status)) {
        ended.add(b.key);
        blocks[b.key] = blocks[b.key] || 0;
      }
    }
    if (!dayEnded && required) {
      const complete = isComplete(required, done, threshold);
      if (complete) day++;
      else if (!today) dayEnded = true;
    }
  }
  return { day, blocks, reachedFrom };
}

/**
 * Past days' marks hardly ever change (only the running block can be marked),
 * so they are read once per store and session, and only as far back as a
 * streak reaches; after that only today's marks are read again. A past day
 * marked on another device shows after the app restarts, or after
 * forgetStreakCache(); signing in or out switches store, which starts afresh.
 * @type {WeakMap<object, { from: string, upTo: string, past: Map<string, 'done' | 'skipped'> }>}
 */
const cache = new WeakMap();

/**
 * Streaks as of `now`, reading marks through the store.
 * @param {import('data/store').Store} store
 * @param {Date} now
 * @param {number} [threshold]
 * @returns {Promise<Streaks>}
 */
export async function loadStreaks(store, at, threshold = DEFAULT_STREAK_THRESHOLD) {
  const now = dayOf(at); // the owner's day, which may start after midnight (RT-75)
  const today = dateKey(now);
  const [versions, todayLogs] = await Promise.all([store.listSchedules(), store.listBlockLogs(today, today)]);
  const c = await pastMarks(store, now);

  for (;;) {
    const marks = new Map(c.past);
    for (const l of todayLogs) marks.set(l.id, l.status);
    const result = computeStreaks(versions, marks, now, { threshold, from: c.from });
    const oldest = dateKey(dayBefore(now, MAX_STREAK_DAYS - 1));
    if (!result.reachedFrom || c.from <= oldest) return result;
    // A streak runs past what was read: read twice as far back.
    const span = Math.round((now.getTime() - new Date(c.from + 'T12:00:00').getTime()) / 86400000);
    await readBack(store, c, dateKey(dayBefore(now, Math.min(span * 2, MAX_STREAK_DAYS - 1))));
  }
}

/**
 * The cached past marks for this store, brought up to yesterday.
 * @param {import('data/store').Store} store
 * @param {Date} now
 */
async function pastMarks(store, now) {
  const yesterday = dateKey(dayBefore(now, 1));
  let c = cache.get(store);
  if (!c || c.upTo > yesterday) {
    // First read, or the clock went back: start with the last 30 days.
    c = { from: dateKey(dayBefore(now, 30)), upTo: yesterday, past: new Map() };
    await addLogs(store, c.past, c.from, yesterday);
    cache.set(store, c);
  } else if (c.upTo < yesterday) {
    // A new day (or more) since: read the days in between.
    await addLogs(store, c.past, dateKey(dayBefore(new Date(c.upTo + 'T12:00:00'), -1)), yesterday);
    c.upTo = yesterday;
  }
  return c;
}

/**
 * Make the cached marks reach back to `from`.
 * @param {import('data/store').Store} store
 * @param {{ from: string, past: Map<string, 'done' | 'skipped'> }} c
 * @param {string} from
 */
async function readBack(store, c, from) {
  if (from >= c.from) return;
  await addLogs(store, c.past, from, dateKey(dayBefore(new Date(c.from + 'T12:00:00'), 1)));
  c.from = from;
}

/**
 * Read past marks again next time, for a screen that changes an earlier day.
 * @param {import('data/store').Store} store
 */
export function forgetStreakCache(store) {
  cache.delete(store);
}

/** @param {import('data/store').Store} store @param {Map<string, string>} into @param {string} from @param {string} to */
async function addLogs(store, into, from, to) {
  if (from > to) return;
  for (const l of await store.listBlockLogs(from, to)) into.set(l.id, l.status);
}


/**
 * Streaks with the owner's threshold from settings.
 * @param {import('data/store').Store} store
 * @param {Date} now
 */
export async function loadOwnStreaks(store, now) {
  const settings = await store.getSettings();
  return loadStreaks(store, now, (settings && settings.streakThreshold) || DEFAULT_STREAK_THRESHOLD);
}

/** "4 in a row" from two times on; once isn't a streak yet. @param {number | undefined} n */
export const inARowText = (n) => (n && n >= 2 ? `${n} in a row` : '');

/**
 * Every timetable version, and the marks from `from` up to today, read through
 * the streak cache: past days once per session, today's every time.
 * @param {import('data/store').Store} store
 * @param {Date} now
 * @param {string} from  a dateKey
 */
export async function loadMarks(store, at, from) {
  const now = dayOf(at);
  const today = dateKey(now);
  const [versions, todayLogs] = await Promise.all([store.listSchedules(), store.listBlockLogs(today, today)]);
  const c = await pastMarks(store, now);
  await readBack(store, c, from);
  const marks = new Map(c.past);
  for (const l of todayLogs) marks.set(l.id, l.status);
  return { versions, marks };
}

/** Weeks shown in the history heatmap (FR-10). */
export const HISTORY_WEEKS = 5;

/**
 * @typedef {{ date: string, day: number, future: boolean, required: number, done: number, complete: boolean }} DayScore
 */

/**
 * Every day of the history grid, Monday to Sunday, ending with this week. Read
 * through the same cache as streaks, so it costs next to nothing after Today.
 * @param {import('data/store').Store} store
 * @param {Date} now
 * @param {number} [threshold]
 * @param {number} [weekStart]  0 = Sunday ... 6 = Saturday
 * @returns {Promise<DayScore[]>}
 */
export async function loadDayScores(store, at, threshold = DEFAULT_STREAK_THRESHOLD, weekStart = 1) {
  const now = dayOf(at);
  const today = dateKey(now);
  // Rows run from the owner's first day of the week (RT-57).
  const sinceStart = (now.getDay() - weekStart + 7) % 7;
  const first = dayBefore(now, sinceStart + 7 * (HISTORY_WEEKS - 1));
  const { versions, marks } = await loadMarks(store, now, dateKey(first));
  const sorted = [...versions].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));

  /** @type {DayScore[]} */
  const out = [];
  for (let i = 0; i < 7 * HISTORY_WEEKS; i++) {
    const d = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i, 12);
    const date = dateKey(d);
    const version = sorted.filter((v) => v.effectiveFrom <= date).pop();
    const future = date > today;
    const { required, done } = version && !future ? dayScore(blocksForDate(version, d), date, marks) : { required: 0, done: 0 };
    out.push({ date, day: d.getDate(), future, required, done, complete: isComplete(required, done, threshold) });
  }
  return out;
}

/**
 * History scores with the owner's threshold from settings.
 * @param {import('data/store').Store} store
 * @param {Date} now
 */
export async function loadOwnDayScores(store, now) {
  const settings = await store.getSettings();
  return loadDayScores(store, now, (settings && settings.streakThreshold) || DEFAULT_STREAK_THRESHOLD,
    settings && typeof settings.weekStart === 'number' ? settings.weekStart : 1);
}
