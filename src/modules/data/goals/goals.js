import { blockLogId, blocksForDate, categoryInfo, dateKey, monthKey, newRecord, toMin } from 'data/model';
import { MAX_STREAK_DAYS, loadMarks } from 'data/streaks';

/**
 * Goals (RT-17, RT-18): daily, monthly and long-term targets with progress set
 * by hand. A daily goal starts again each day and a monthly goal each month:
 * the record keeps the period its progress belongs to, so a stored value from
 * an earlier period reads as 0, and the next change saves the new period.
 */

/** @typedef {import('data/model').Goal} Goal */
/** @typedef {Goal['horizon']} Horizon */

/** In the order the Goals screen shows them. */
export const HORIZONS = /** @type {const} */ ([
  { value: 'daily', label: 'Today', option: 'Daily: starts again each day' },
  { value: 'monthly', label: 'This month', option: 'Monthly: starts again each month' },
  { value: 'long', label: 'Long-term', option: 'Long-term: keeps going' }
]);

/** The period progress counts for on date d: a day, a month, or none. */
export function periodFor(/** @type {Horizon} */ horizon, /** @type {Date} */ d) {
  if (horizon === 'daily') return dateKey(d);
  if (horizon === 'monthly') return monthKey(d);
  return null;
}

/** Progress for the period that holds d: 0 when the stored value is from an earlier one. */
export function currentProgress(/** @type {Goal} */ goal, /** @type {Date} */ d) {
  return goal.period === periodFor(goal.horizon, d) ? goal.progress || 0 : 0;
}

/** Two decimals at most, so 0.1 + 0.2 shows as 0.3. */
const tidy = (/** @type {number} */ n) => Math.round(n * 100) / 100;

/** The goal with progress set for d's period, never below 0. */
export function withProgress(/** @type {Goal} */ goal, /** @type {number} */ value, /** @type {Date} */ d) {
  return { ...goal, progress: Math.max(0, tidy(Number(value) || 0)), period: periodFor(goal.horizon, d) };
}

/** + or −: one step from the current period's value. */
export const stepProgress = (/** @type {Goal} */ goal, /** @type {number} */ step, /** @type {Date} */ d) =>
  withProgress(goal, currentProgress(goal, d) + step, d);

/** A yes/no goal: target 1 with no unit shows a checkbox instead of counters. */
export const isCheckGoal = (/** @type {Goal} */ goal) => goal.target === 1 && !goal.unit;

/** Share of the target reached, 0 to 100: the bar stops at full. */
export function percentDone(/** @type {Goal} */ goal, /** @type {Date} */ d) {
  if (!(goal.target > 0)) return 0;
  return Math.min(100, Math.round((currentProgress(goal, d) / goal.target) * 100));
}

/** "3 / 8 glasses", or "Done" / "Not done yet" for a yes/no goal. */
export function progressText(/** @type {Goal} */ goal, /** @type {Date} */ d) {
  const value = currentProgress(goal, d);
  if (isCheckGoal(goal)) return value >= 1 ? 'Done' : 'Not done yet';
  return `${value} / ${goal.target}${goal.unit ? ` ${goal.unit}` : ''}`;
}

/** What is wrong with the form's values, or '' when they can be saved. */
export function validateGoal(/** @type {{ title?: string, target?: number, progress?: number }} */ g) {
  if (!g.title || !g.title.trim()) return 'Give the goal a name.';
  if (!(Number(g.target) > 0)) return 'The target must be more than 0.';
  if (!(Number(g.progress) >= 0)) return 'Progress can’t be below 0.';
  return '';
}

/** A new goal record, with its progress counted for d's period. */
export function newGoal(
  /** @type {{ horizon: Horizon, title: string, unit?: string, target: number, progress?: number }} */ fields,
  /** @type {Date} */ d
) {
  const goal = /** @type {Goal} */ (
    newRecord({
      horizon: fields.horizon,
      title: fields.title.trim(),
      unit: (fields.unit || '').trim(),
      target: tidy(Number(fields.target)),
      progress: 0,
      period: null,
      auto: null
    })
  );
  return withProgress(goal, fields.progress || 0, d);
}

// ---- Progress from blocks (RT-19) ----

/** What an auto goal counts: hours of done blocks, or how many. */
export const MEASURES = /** @type {const} */ ([
  { value: 'hours', label: 'Hours' },
  { value: 'count', label: 'Times done' }
]);

/** "From Learning blocks" for a goal filled in from blocks, else ''. */
export const autoText = (/** @type {Goal} */ goal) =>
  goal.auto ? `From ${categoryInfo(goal.auto.category).label} blocks` : '';

const noon = (/** @type {string} */ key) => {
  const [y, m, day] = key.split('-').map(Number);
  return new Date(y, m - 1, day, 12);
};

/** First day an auto goal counts on d: today, the 1st of the month, or since it was linked (a year at most). */
export function autoFrom(/** @type {Goal} */ goal, /** @type {Date} */ d) {
  if (goal.horizon === 'daily') return dateKey(d);
  if (goal.horizon === 'monthly') return `${monthKey(d)}-01`;
  const oldest = dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (MAX_STREAK_DAYS - 1), 12));
  const since = (goal.auto && goal.auto.since) || dateKey(d);
  return since > oldest ? since : oldest;
}

/**
 * An auto goal's progress on d, worked out from the marks every time, so
 * undoing a block takes back what it added: its planned hours, or 1 per block.
 * @param {Goal} goal
 * @param {import('data/model').ScheduleVersion[]} versions
 * @param {Map<string, string>} marks  blockLog id -> status
 * @param {Date} d
 */
export function autoProgress(goal, versions, marks, d) {
  if (!goal.auto) return 0;
  const { category, measure } = goal.auto;
  const sorted = [...versions].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  const today = dateKey(d);
  let total = 0;
  for (let day = noon(autoFrom(goal, d)); dateKey(day) <= today; day.setDate(day.getDate() + 1)) {
    const date = dateKey(day);
    const version = sorted.filter((v) => v.effectiveFrom <= date).pop();
    if (!version) continue;
    for (const b of blocksForDate(version, day)) {
      if (b.category !== category || marks.get(blockLogId(date, b.key)) !== 'done') continue;
      total += measure === 'count' ? 1 : b.end ? (toMin(b.end) - toMin(b.start)) / 60 : 0;
    }
  }
  return tidy(total);
}

/**
 * Progress of every auto goal, by goal id, reading marks once for all of them.
 * @param {import('data/store').Store} store
 * @param {Goal[]} goals
 * @param {Date} d
 * @returns {Promise<Map<string, number>>}
 */
export async function loadAutoProgress(store, goals, d) {
  const autos = goals.filter((g) => g.auto);
  if (!autos.length) return new Map();
  const from = autos.map((g) => autoFrom(g, d)).sort()[0];
  const { versions, marks } = await loadMarks(store, d, from);
  return new Map(autos.map((g) => [g.id, autoProgress(g, versions, marks, d)]));
}
