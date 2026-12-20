// @ts-check
// Insights by category (RT-67): what the ticked blocks, remarks and uploads of
// a week or month say, per category, with questions to ask the assistant.
// The counts are made on the phone; the AI only sees them when asked, and
// its answer goes through the usual safety rules (AI-09).
import { blocksForDate, categoryInfo, dateKey, plansByDate } from 'data/model';

/** @typedef {'week' | 'month'} InsightPeriod */
/** @typedef {{ category: string, label: string, color: string, planned: number, done: number, skipped: number, remarks: number, uploads: number }} CategoryStat */

export const PERIODS = [
  { id: 'week', label: 'Last 7 days' },
  { id: 'month', label: 'This month' }
];

const noon = (d, back = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, 12);

/**
 * The days of a period, oldest first, ending today.
 * @param {InsightPeriod} period
 * @param {Date} now
 */
export function periodDays(period, now) {
  const count = period === 'month' ? now.getDate() : 7;
  return Array.from({ length: count }, (_, i) => noon(now, count - 1 - i));
}

/**
 * Planned, done and skipped blocks per category, with remarks and uploads.
 * @param {import('data/store').Store} store
 * @param {InsightPeriod} period
 * @param {Date} now
 * @returns {Promise<CategoryStat[]>}
 */
export async function categoryStats(store, period, now) {
  const days = periodDays(period, now);
  const from = dateKey(days[0]);
  const to = dateKey(days[days.length - 1]);
  const versions = (await store.listSchedules()).filter((v) => !v.deleted);
  const plans = plansByDate(await store.listDayPlans(from, to));
  const logs = new Map((await store.listBlockLogs(from, to)).filter((l) => !l.deleted).map((l) => [`${l.date}_${l.blockKey}`, l]));
  /** @type {Map<string, CategoryStat>} */
  const stats = new Map();
  for (const d of days) {
    const key = dateKey(d);
    const version = versions.filter((v) => v.effectiveFrom <= key).pop();
    if (!version) continue;
    for (const b of blocksForDate(version, d, plans.get(key) || null)) {
      const cat = b.category || 'other';
      if (!stats.has(cat)) {
        const info = categoryInfo(cat);
        stats.set(cat, { category: cat, label: info.label, color: info.color, planned: 0, done: 0, skipped: 0, remarks: 0, uploads: 0 });
      }
      const s = /** @type {CategoryStat} */ (stats.get(cat));
      s.planned += 1;
      const log = logs.get(`${key}_${b.key}`);
      if (!log) continue;
      if (log.status === 'done') s.done += 1;
      if (log.status === 'skipped') s.skipped += 1;
      if (log.remark) s.remarks += 1;
      s.uploads += (log.attachments || []).length;
    }
  }
  return [...stats.values()].sort((a, b) => b.planned - a.planned || a.label.localeCompare(b.label));
}

const periodWords = (/** @type {InsightPeriod} */ period) => (period === 'month' ? 'this month' : 'in the last 7 days');

/**
 * The question behind "Ask about …", carrying the counts so the AI starts from them.
 * @param {CategoryStat} s
 * @param {InsightPeriod} period
 */
export function insightQuestion(s, period) {
  return `Give me insights on my ${s.label} blocks ${periodWords(period)}: ${s.done} of ${s.planned} done, ${s.skipped} skipped, `
    + `${s.remarks} remark${s.remarks === 1 ? '' : 's'}, ${s.uploads} upload${s.uploads === 1 ? '' : 's'}. What is working, and one thing to try?`;
}

/**
 * Suggested follow-up questions for a category.
 * @param {CategoryStat} s
 * @param {InsightPeriod} period
 */
export function suggestedQuestions(s, period) {
  return [
    `Which days did I miss ${s.label} ${periodWords(period)}, and why might that be?`,
    `Is my ${s.label} time in the right part of the day?`,
    `What small change would help me keep ${s.label} going?`
  ];
}

/**
 * The three tiles on the You screen (RT-115): day streak, share done in the last
 * 7 days, and gym sessions this month (all blocks done when there is no gym).
 * @param {CategoryStat[]} week
 * @param {CategoryStat[]} month
 * @param {number} streak
 * @param {Date} now
 */
export function youStats(week, month, streak, now) {
  const planned = week.reduce((n, s) => n + s.planned, 0);
  const done = week.reduce((n, s) => n + s.done, 0);
  const gym = month.find((s) => s.category === 'gym');
  const monthName = now.toLocaleDateString('en-GB', { month: 'short' });
  return [
    { id: 'streak', value: String(streak || 0), label: 'Day streak', accent: true },
    { id: 'week', value: planned ? `${Math.round((done * 100) / planned)}%` : '–', label: 'Last 7 days', accent: false },
    gym
      ? { id: 'gym', value: String(gym.done), label: `Gym in ${monthName}`, accent: false }
      : { id: 'month', value: String(month.reduce((n, s) => n + s.done, 0)), label: `Done in ${monthName}`, accent: false }
  ];
}
