// @ts-check
// Streaks (FR-09): how many times in a row each block was done, and how many
// days in a row were complete (a set share of the day's blocks done, 80% by
// default). Worked out from the marks and the timetable versions, so planned
// changes and repeat dates count; nothing extra is stored.
import { blockLogId, blocksForDate, dateKey } from 'data/model';

export const DEFAULT_STREAK_THRESHOLD = 80;
/** Choices offered in Settings, in percent. */
export const STREAK_THRESHOLDS = [50, 60, 70, 80, 90, 100];
/** The furthest back a streak is counted. */
export const MAX_STREAK_DAYS = 366;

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
    const required = list.filter((b) => !b.optional);
    let done = 0;
    for (const b of list) {
      const status = statusById.get(blockLogId(date, b.key));
      if (status === 'done' && !b.optional) done++;
      if (ended.has(b.key)) continue;
      if (status === 'done') blocks[b.key] = (blocks[b.key] || 0) + 1;
      else if (status === 'skipped' && b.optional) continue;
      else if (!(today && !status)) {
        ended.add(b.key);
        blocks[b.key] = blocks[b.key] || 0;
      }
    }
    if (!dayEnded && required.length) {
      const complete = done * 100 >= threshold * required.length;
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
export async function loadStreaks(store, now, threshold = DEFAULT_STREAK_THRESHOLD) {
  const today = dateKey(now);
  const yesterday = dateKey(dayBefore(now, 1));
  const [versions, todayLogs] = await Promise.all([store.listSchedules(), store.listBlockLogs(today, today)]);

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

  for (;;) {
    const marks = new Map(c.past);
    for (const l of todayLogs) marks.set(l.id, l.status);
    const result = computeStreaks(versions, marks, now, { threshold, from: c.from });
    const oldest = dateKey(dayBefore(now, MAX_STREAK_DAYS - 1));
    if (!result.reachedFrom || c.from <= oldest) return result;
    // A streak runs past what was read: read twice as far back.
    const span = Math.round((now.getTime() - new Date(c.from + 'T12:00:00').getTime()) / 86400000);
    const from = dateKey(dayBefore(now, Math.min(span * 2, MAX_STREAK_DAYS - 1)));
    await addLogs(store, c.past, from, dateKey(dayBefore(new Date(c.from + 'T12:00:00'), 1)));
    c.from = from;
  }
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
