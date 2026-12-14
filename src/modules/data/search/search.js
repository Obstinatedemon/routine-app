import { WEEK, fmtDayDate } from 'data/model';

/**
 * Search across what the owner wrote (RT-22, FR-16): tasks with their remarks
 * and steps, the timetable's block notes and day details, and remarks left when
 * marking a block done or skipped. Pure: the screen loads the records once and
 * calls this on every keystroke.
 */

/** Text shorter than this is too broad to search. */
export const MIN_QUERY = 2;
/** At most this many results. */
export const MAX_RESULTS = 50;

const DETAIL_NAMES = /** @type {Record<string, string>} */ ({
  gym: 'Gym', slot5pm: '5–6 PM', nightActive: 'Night active', hairWash: 'Hair wash', food: 'Food note'
});

/** "December 2026" for a monthKey(). @param {string} key */
const fmtMonth = (key) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1, 12).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
};

/**
 * Where a task lives, in words: "Gym · Mon 14 Dec", "Mon 14 Dec", "December 2026", "2026", "Anytime".
 * @param {import('data/model').Item} item
 * @param {Map<string, string>} blockTitles
 */
export function itemPlace(item, blockTitles) {
  switch (item.scope) {
    case 'block': {
      const title = blockTitles.get(item.blockKey || '') || 'Block';
      return item.date ? `${title} · ${fmtDayDate(item.date)}` : title;
    }
    case 'day': return fmtDayDate(item.scopeKey);
    case 'month': return fmtMonth(item.scopeKey);
    case 'year': return item.scopeKey;
    default: return 'Anytime';
  }
}

/**
 * Splits text around the first match so the screen can bold it.
 * @param {string} text
 * @param {string} q lower case
 * @returns {{ before: string, match: string, after: string }}
 */
export function highlight(text, q) {
  const i = text.toLowerCase().indexOf(q);
  if (i < 0) return { before: text, match: '', after: '' };
  return { before: text.slice(0, i), match: text.slice(i, i + q.length), after: text.slice(i + q.length) };
}

/**
 * @typedef {{ id: string, kind: 'task' | 'block' | 'remark', title: string, place: string,
 *   text: string, parts: { before: string, match: string, after: string }, sort: string }} SearchResult
 */

/**
 * Everything that matches, newest dated first, then timetable notes.
 * @param {string} query
 * @param {{ items?: import('data/model').Item[], schedule?: import('data/model').ScheduleVersion | null,
 *   logs?: import('data/model').BlockLog[] }} data
 * @returns {SearchResult[]}
 */
export function searchNotes(query, { items = [], schedule = null, logs = [] }) {
  const q = query.trim().toLowerCase();
  if (q.length < MIN_QUERY) return [];
  const blocks = (schedule && schedule.blocks) || [];
  const blockTitles = new Map(blocks.map((b) => [b.key, b.title]));
  /** @type {SearchResult[]} */
  const out = [];
  const hit = (/** @type {string | undefined} */ s) => !!s && s.toLowerCase().includes(q);
  const add = (/** @type {Omit<SearchResult, 'parts'>} */ r) => out.push({ ...r, parts: highlight(r.text, q) });

  for (const item of items) {
    if (item.deleted) continue;
    const fields = [item.text, item.remark, ...(item.before || []), ...(item.after || [])];
    const text = fields.find(hit);
    if (!text) continue;
    add({
      id: `item_${item.id}`, kind: 'task', title: item.text, place: itemPlace(item, blockTitles),
      text, sort: item.date || item.scopeKey || ''
    });
  }

  for (const log of logs) {
    if (log.deleted || !hit(log.remark)) continue;
    const title = blockTitles.get(log.blockKey) || 'Block';
    add({
      id: `log_${log.id}`, kind: 'remark', title, place: `${log.status === 'skipped' ? 'Skipped' : 'Done'} · ${fmtDayDate(log.date)}`,
      text: /** @type {string} */ (log.remark), sort: log.date
    });
  }

  for (const b of blocks) {
    if (hit(b.detail) || hit(b.title)) {
      add({ id: `block_${b.key}`, kind: 'block', title: b.title, place: 'Week timetable', text: hit(b.detail) ? b.detail : b.title, sort: '' });
    }
  }
  const details = (schedule && schedule.dayDetails) || {};
  for (const w of WEEK) {
    const row = /** @type {Record<string, string>} */ (details[w.day] || {});
    for (const [key, value] of Object.entries(row)) {
      if (!hit(value)) continue;
      add({ id: `detail_${w.day}_${key}`, kind: 'block', title: DETAIL_NAMES[key] || key, place: `${w.long}s`, text: value, sort: '' });
    }
  }

  return out.sort((a, b) => (a.sort === b.sort ? 0 : a.sort < b.sort ? 1 : -1)).slice(0, MAX_RESULTS);
}
