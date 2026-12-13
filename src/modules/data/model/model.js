// @ts-check
// Data model + pure helpers. No LWC, no Firebase: plain functions you can unit-test.
//
// Salesforce mapping:
//   ScheduleVersion ~ a versioned Custom Metadata record (effective-dated)
//   Block.key       ~ an External ID: stays the same when you edit times/titles,
//                     so streaks and logs keep pointing at the same block
//   BlockLog        ~ one child record per (date, block); id = `${date}_${key}`
//   Item.scopeKey   ~ a polymorphic lookup: '2026-12-13|gym', '2026-12-13', '2026-12', 'global'

/**
 * Every stored record carries these three fields (Id, LastModifiedDate, IsDeleted).
 * @typedef {{ id: string, updatedAt: number, deleted: boolean }} Base
 */

/**
 * One time block in the timetable.
 * `days` uses JS getDay(): 0 = Sun ... 6 = Sat.
 * The same `key` may appear twice with different days (e.g. temple at 10:55 Mon–Sat, 9:00 Sun).
 * @typedef {{
 *   key: string, title: string, detail?: string,
 *   start: string, end?: string | null,
 *   days: number[], optional?: boolean, category: string
 * }} Block
 */

/**
 * What changes per weekday (the "Week at a glance" table).
 * @typedef {{ gym?: string, slot5pm?: string, nightActive?: string, hairWash?: string, food?: string }} DayDetail
 */

/**
 * @typedef {Base & {
 *   effectiveFrom: string,
 *   blocks: Block[],
 *   dayDetails: Record<number, DayDetail>
 * }} ScheduleVersion
 */

/** @typedef {Base & { date: string, blockKey: string, status: 'done' | 'skipped', at: number }} BlockLog */

/**
 * @typedef {Base & {
 *   kind: 'task' | 'note',
 *   scope: 'block' | 'day' | 'month' | 'global',
 *   scopeKey: string, text: string, done: boolean
 * }} Item
 */

/**
 * @typedef {Base & {
 *   horizon: 'daily' | 'monthly' | 'long',
 *   title: string, unit: string, target: number, progress: number,
 *   period: string | null,
 *   auto?: { category: string, measure: 'hours' | 'count' } | null
 * }} Goal
 */

const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');

/**
 * Local calendar date as 'YYYY-MM-DD'.
 * Never use toISOString() for this: it converts to UTC, and in IST
 * anything before 5:30 AM would land on the previous day.
 * @param {Date} d
 */
export const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** @param {Date} d */
export const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

/** 'HH:MM' -> minutes since midnight. '24:00' is allowed and means end of day. */
export const toMin = (/** @type {string} */ hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** minutes -> '8:30 AM' */
export const fmtClock = (/** @type {number} */ min) => {
  const h24 = Math.floor(min / 60) % 24;
  const m = min % 60;
  const h12 = h24 % 12 || 12;
  return `${h12}:${pad(m)} ${h24 < 12 ? 'AM' : 'PM'}`;
};

/** seconds -> '1h 05m' or '04:30' */
export const fmtDuration = (/** @type {number} */ sec) => {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${pad(m)}m` : `${pad(m)}:${pad(s % 60)}`;
};

/** New record with the three base fields filled in. */
export const newRecord = (/** @type {Record<string, any>} */ fields) => ({
  id: crypto.randomUUID(),
  updatedAt: Date.now(),
  deleted: false,
  ...fields
});

/** Deterministic id: marking the same block twice overwrites instead of duplicating. */
export const blockLogId = (/** @type {string} */ date, /** @type {string} */ key) => `${date}_${key}`;

/**
 * The blocks that apply on a date, sorted, with computed minute ranges.
 * A block without `end` runs until the next block starts.
 * @param {ScheduleVersion} version
 * @param {Date} d
 */
export function blocksForDate(version, d) {
  const day = d.getDay();
  const list = version.blocks
    .filter((b) => b.days.includes(day))
    .map((b) => ({ ...b, startMin: toMin(b.start), endMin: b.end ? toMin(b.end) : -1 }))
    .sort((a, b) => a.startMin - b.startMin);
  list.forEach((b, i) => {
    if (b.endMin < 0) b.endMin = i + 1 < list.length ? list[i + 1].startMin : 24 * 60;
    b.range = `${fmtClock(b.startMin)}–${fmtClock(b.endMin)}`;
  });
  return list;
}

/**
 * Which block is running now, and which is next.
 * Before the first block of the day (after midnight) we treat it as sleep.
 * @param {ReturnType<typeof blocksForDate>} blocks
 * @param {Date} d
 */
export function currentAndNext(blocks, d) {
  const sec = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
  const min = sec / 60;
  let current = blocks.find((b) => b.startMin <= min && min < b.endMin) || null;
  const next = blocks.find((b) => b.startMin > min) || null;
  if (!current && next && blocks.length && min < blocks[0].startMin) {
    current = { key: 'sleep', title: 'Sleep', category: 'sleep', days: [], start: '00:00',
      startMin: 0, endMin: blocks[0].startMin, range: `12:00 AM–${fmtClock(blocks[0].startMin)}` };
  }
  return {
    current,
    next,
    secondsLeft: current ? current.endMin * 60 - sec : 0,
    secondsToNext: next ? next.startMin * 60 - sec : 0,
    progress: current ? (min - current.startMin) / (current.endMin - current.startMin) : 0
  };
}

const DETAIL_LABELS = /** @type {const} */ ([
  ['gym', 'Gym'], ['slot5pm', '5–6 PM'], ['nightActive', 'Night active'],
  ['hairWash', 'Hair wash'], ['food', 'Food note']
]);

/**
 * Today's details as label/value pairs, skipping empty ones.
 * @param {ScheduleVersion} version
 * @param {Date} d
 */
export function dayDetails(version, d) {
  const row = version.dayDetails[d.getDay()] || {};
  return DETAIL_LABELS
    .filter(([k]) => row[k])
    .map(([k, label]) => ({ key: k, label, value: row[k] }));
}
