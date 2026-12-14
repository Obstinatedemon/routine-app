// @ts-check
// Data model + pure helpers. No LWC, no Firebase: plain functions you can unit-test.
//
// Salesforce mapping:
//   ScheduleVersion ~ a versioned Custom Metadata record (effective-dated)
//   Block.key       ~ an External ID: stays the same when you edit times/titles,
//                     so streaks and logs keep pointing at the same block
//   BlockLog        ~ one child record per (date, block); id = `${date}_${key}`
//   Item.scopeKey   ~ a polymorphic lookup: '2026-12-13|gym', '2026-12-13', '2026-12', '2026', 'global'

/**
 * Every stored record carries these three fields (Id, LastModifiedDate, IsDeleted).
 * @typedef {{ id: string, updatedAt: number, deleted: boolean }} Base
 */

/**
 * One time block in the timetable.
 * `days` uses JS getDay(): 0 = Sun ... 6 = Sat.
 * `id` identifies this row for editing. `key` is the streak identity: it never
 * changes once created, and the same key may appear on two rows with different
 * days (e.g. temple at 10:55 Mon–Sat, 9:00 Sun).
 * @typedef {{
 *   id: string, key: string, title: string, detail?: string,
 *   start: string, end?: string | null,
 *   days: number[], optional?: boolean, category: string,
 *   objectives?: Objective[],
 *   before?: ListItem[], after?: ListItem[],
 *   askRemark?: boolean
 * }} Block
 */

/**
 * Something to do every time a block repeats. Ids are stable, so a day's
 * ticks (BlockChecks) still match after the text is edited.
 * @typedef {{ id: string, text: string, subs?: { id: string, text: string }[] }} Objective
 */

/**
 * One line of a block's "Before you start" or "After you finish" list.
 * After-steps are ticked per day in the same BlockChecks record as objectives.
 * @typedef {{ id: string, text: string }} ListItem
 */

/**
 * What was ticked in one block on one day. id = blockLogId(date, blockKey).
 * A new day has no record, so its list starts unticked.
 * @typedef {Base & { date: string, blockKey: string, checked: string[] }} BlockChecks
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

/**
 * A block marked done or skipped on a date, with an optional remark (FR-34).
 * @typedef {Base & { date: string, blockKey: string, status: 'done' | 'skipped', at: number, remark?: string }} BlockLog
 */

/** @typedef {'block' | 'day' | 'month' | 'year' | 'global'} ItemScope */

/**
 * A task (or later a note) at one of five levels. scopeKey says which block,
 * day, month or year it belongs to (see itemScopeKey). Block items also carry
 * their `date`, so one query finds a day's block tasks.
 * @typedef {Base & {
 *   kind: 'task' | 'note',
 *   scope: ItemScope,
 *   scopeKey: string, text: string, done: boolean,
 *   category: string, date?: string, blockKey?: string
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

/** @param {Date} d */
export const yearKey = (d) => String(d.getFullYear());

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

/** minutes -> '45 min', '2 h' or '1 h 5 min', as the Today design writes it */
export const fmtMinutes = (/** @type {number} */ min) => {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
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
  return blocksForDay(version.blocks, d.getDay());
}

/**
 * The blocks on a weekday (0 = Sun ... 6 = Sat), sorted, with computed minute ranges.
 * Same rules as Today, so the editor and overlap checks agree with what Today shows.
 * @param {Block[]} blocks
 * @param {number} day
 */
export function blocksForDay(blocks, day) {
  const list = blocks
    .filter((b) => b.days.includes(day))
    .map((b) => ({ ...b, startMin: toMin(b.start), endMin: b.end ? toMin(b.end) : -1 }))
    .sort((a, b) => a.startMin - b.startMin);
  list.forEach((b, i) => {
    if (b.endMin < 0) b.endMin = i + 1 < list.length ? list[i + 1].startMin : 24 * 60;
    // A block with no length (Sleep at 24:00) is a moment, not a range.
    b.range = b.endMin > b.startMin ? `${fmtClock(b.startMin)}–${fmtClock(b.endMin)}` : fmtClock(b.startMin);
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

/**
 * The next blocks after now, running into tomorrow when today has too few left.
 * @param {ScheduleVersion} version
 * @param {Date} d
 * @param {number} [count]
 * @returns {Array<ReturnType<typeof blocksForDay>[number] & { tomorrow: boolean, secondsUntil: number }>}
 */
export function upcomingBlocks(version, d, count = 2) {
  const sec = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
  const today = blocksForDate(version, d)
    .filter((b) => b.startMin * 60 > sec)
    .map((b) => ({ ...b, tomorrow: false, secondsUntil: b.startMin * 60 - sec }));
  if (today.length >= count) return today.slice(0, count);
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  const tomorrow = blocksForDate(version, next)
    .map((b) => ({ ...b, tomorrow: true, secondsUntil: 24 * 3600 - sec + b.startMin * 60 }));
  return today.concat(tomorrow).slice(0, count);
}

/** Which of today's details belong to which block, by the block's permanent key. */
const DETAILS_BY_BLOCK = /** @type {Record<string, string[]>} */ ({
  gym: ['gym'],
  shower: ['hairWash'],
  breakfast: ['food'],
  run: ['slot5pm'],
  learn2: ['slot5pm'],
  night: ['nightActive']
});

/**
 * The notes to show under a block on a date: its own detail, then the day's
 * details that belong to it (gym split, hair wash, food note...).
 * @param {ScheduleVersion} version
 * @param {Date} d
 * @param {{ key: string, detail?: string }} block
 * @returns {string[]}
 */
export function blockNotes(version, d, block) {
  const row = /** @type {Record<string, string>} */ ((version.dayDetails || {})[d.getDay()] || {});
  const own = block.detail ? [block.detail] : [];
  const PREFIX = /** @type {Record<string, string>} */ ({ hairWash: 'Hair wash: ', nightActive: 'Active: ', food: 'Food: ' });
  const fromDay = (DETAILS_BY_BLOCK[block.key] || [])
    .filter((k) => row[k])
    .map((k) => (PREFIX[k] || '') + row[k]);
  return own.concat(fromDay.filter((t) => !own.includes(t)));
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

// ---------------------------------------------------------------------------
// Editing the timetable (FR-01). All pure: they return new objects and never
// touch storage. The store saves the result.

/** The fields a block row stores. Anything else (startMin, range...) is derived. */
const BLOCK_FIELDS = /** @type {const} */ ([
  'id', 'key', 'title', 'detail', 'start', 'end', 'days', 'optional', 'category', 'objectives', 'before', 'after', 'askRemark'
]);

/** Categories offered in the editor. Existing blocks may use others. */
export const CATEGORIES = /** @type {const} */ ([
  'routine', 'gym', 'run', 'care', 'meal', 'learning', 'work', 'personal', 'sleep'
]);

/** Display label, dot colour and row tint per category, from the UI design. */
const CATEGORY_INFO = {
  routine: { label: 'Routine', color: '#80868b', tint: '#ececea' },
  gym: { label: 'Gym', color: '#2563eb', tint: '#dbe6fd' },
  run: { label: 'Running', color: '#0891b2', tint: '#d3f0f6' },
  care: { label: 'Skin care', color: '#db2777', tint: '#fbe0ee' },
  meal: { label: 'Meals', color: '#ca8a04', tint: '#f8edc9' },
  learning: { label: 'Learning', color: '#7c3aed', tint: '#ebe1fd' },
  work: { label: 'Work', color: '#0f766e', tint: '#d5efea' },
  personal: { label: 'Personal', color: '#4d7c0f', tint: '#e3efd5' },
  sleep: { label: 'Sleep', color: '#475569', tint: '#e2e5ea' }
};

/**
 * Label and colour for a category. An unknown category (from older data)
 * gets its own name, capitalised, and a neutral grey.
 * @param {string} category
 * @returns {{ label: string, color: string, tint: string }}
 */
export function categoryInfo(category) {
  const known = CATEGORY_INFO[/** @type {keyof typeof CATEGORY_INFO} */ (category)];
  if (known) return known;
  const name = String(category || '');
  return { label: name ? name[0].toUpperCase() + name.slice(1) : 'Other', color: '#80868b', tint: '#ececea' };
}

/** Weekdays in the order the editor shows them: Monday first. */
export const WEEK = /** @type {const} */ ([
  { day: 1, short: 'Mon', long: 'Monday' }, { day: 2, short: 'Tue', long: 'Tuesday' },
  { day: 3, short: 'Wed', long: 'Wednesday' }, { day: 4, short: 'Thu', long: 'Thursday' },
  { day: 5, short: 'Fri', long: 'Friday' }, { day: 6, short: 'Sat', long: 'Saturday' },
  { day: 0, short: 'Sun', long: 'Sunday' }
]);

/**
 * A new streak key. Random, never derived from the title: titles can be
 * edited, keys can't, and a key that reads like an old title would mislead.
 */
export const newBlockKey = () => crypto.randomUUID();

/**
 * Give every block row an id, keeping ids that exist. Older data (and the seed)
 * has no row ids; they are added once, when the version is saved.
 * @param {ScheduleVersion} version
 * @returns {ScheduleVersion}
 */
export function ensureBlockIds(version) {
  if (version.blocks.every((b) => b.id)) return version;
  return { ...version, blocks: version.blocks.map((b) => (b.id ? b : { ...b, id: crypto.randomUUID() })) };
}

/** @param {Record<string, any>} b */
const pickBlockFields = (b) => {
  /** @type {Record<string, any>} */
  const out = {};
  for (const f of BLOCK_FIELDS) if (b[f] !== undefined) out[f] = b[f];
  return /** @type {Block} */ (out);
};

/**
 * Add a block, or replace the row with the same id.
 * A new block gets a new id and key. An existing block always keeps its
 * stored key, whatever the edit says: logs and streaks depend on it.
 * @param {Block[]} blocks
 * @param {Partial<Block>} block
 * @returns {Block[]}
 */
export function upsertBlock(blocks, block) {
  const existing = block.id ? blocks.find((b) => b.id === block.id) : undefined;
  if (!existing) {
    return [...blocks, pickBlockFields({ ...block, id: crypto.randomUUID(), key: newBlockKey() })];
  }
  const updated = pickBlockFields({ ...block, id: existing.id, key: existing.key });
  return blocks.map((b) => (b.id === existing.id ? updated : b));
}

/**
 * Remove a block row. Earlier versions still hold it, so past days, logs and
 * streaks stay as they were.
 * @param {Block[]} blocks
 * @param {string} id
 */
export const removeBlock = (blocks, id) => blocks.filter((b) => b.id !== id);

/**
 * The version to save after an edit made on `today`.
 * Editing never rewrites the past: if the current version started before
 * today, the edit becomes a new version effective today. If it already
 * started today, it is updated in place (several edits in one day = one version).
 * @param {ScheduleVersion} current  the version in effect today
 * @param {Block[]} blocks           the edited block list
 * @param {string} today             dateKey() of today
 * @returns {ScheduleVersion}
 */
export function editedVersion(current, blocks, today) {
  if (current.effectiveFrom === today) return { ...current, blocks };
  return /** @type {ScheduleVersion} */ (newRecord({
    effectiveFrom: today,
    blocks,
    dayDetails: current.dayDetails
  }));
}

/**
 * Other blocks that overlap `candidate` on any of its days.
 * Ranges are worked out as Today shows them, with the candidate in place:
 * an open-ended block runs until the next one starts, so it never overlaps.
 * @param {Block[]} blocks      the timetable (may include the candidate's old row)
 * @param {Partial<Block>} candidate  the block being saved
 * @returns {{ id: string, title: string, range: string, days: number[] }[]}
 */
export function findOverlaps(blocks, candidate) {
  const self = candidate.id || '__candidate__';
  const others = blocks.filter((b) => b.id !== self);
  const withCandidate = [...others, /** @type {Block} */ ({ ...candidate, id: self })];
  /** @type {Map<string, { id: string, title: string, range: string, days: number[] }>} */
  const hits = new Map();
  for (const day of candidate.days || []) {
    const list = blocksForDay(withCandidate, day);
    const me = list.find((b) => b.id === self);
    if (!me) continue;
    for (const b of list) {
      if (b.id === self) continue;
      if (me.startMin < b.endMin && b.startMin < me.endMin) {
        const hit = hits.get(b.id) || { id: b.id, title: b.title, range: b.range, days: [] };
        hit.days.push(day);
        hits.set(b.id, hit);
      }
    }
  }
  return [...hits.values()];
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;

/**
 * Problems that stop a block from being saved, by field. Empty when valid.
 * Overlaps are not errors: they are a warning the user can override.
 * @param {Partial<Block>} b
 * @returns {Record<string, string>}
 */
export function validateBlock(b) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (!b.title || !b.title.trim()) errors.title = 'Enter a title.';
  if (!b.start || !HHMM.test(b.start)) errors.start = 'Enter a start time.';
  if (b.end && !HHMM.test(b.end)) errors.end = 'Enter a valid end time, or leave it empty.';
  else if (b.end && b.start && HHMM.test(b.start) && toMin(b.end) <= toMin(b.start)) {
    errors.end = 'End must be after the start.';
  }
  if (!b.days || b.days.length === 0) errors.days = 'Choose at least one day.';
  if (!b.category) errors.category = 'Choose a category.';
  return errors;
}

/**
 * The value for an <input type="time">, which can't show 24:00.
 * @param {string | null | undefined} hhmm
 */
export const toTimeInput = (hhmm) => (!hhmm ? '' : hhmm === '24:00' ? '00:00' : hhmm);

/**
 * A stored time from an <input type="time"> value.
 * An end of 00:00 means midnight at the end of the day (24:00). A start of
 * 00:00 stays 24:00 if it was 24:00 before (the nightly sleep block).
 * @param {string} value
 * @param {'start' | 'end'} field
 * @param {string | null | undefined} previous  the stored value before the edit
 * @returns {string | null}
 */
export function fromTimeInput(value, field, previous) {
  if (!value) return field === 'end' ? null : '';
  if (value === '00:00' && (field === 'end' || previous === '24:00')) return '24:00';
  return value;
}

/**
 * Which block, day, month or year an item belongs to.
 * @param {ItemScope} scope
 * @param {Date} d
 * @param {string} [blockKey]  for block items
 */
export function itemScopeKey(scope, d, blockKey) {
  switch (scope) {
    case 'block': return `${dateKey(d)}|${blockKey}`;
    case 'day': return dateKey(d);
    case 'month': return monthKey(d);
    case 'year': return yearKey(d);
    default: return 'global';
  }
}

/**
 * A new task. Block tasks also record their date and block.
 * @param {{ scope: ItemScope, d: Date, text: string, category: string, blockKey?: string }} fields
 * @returns {Item}
 */
export function newTask({ scope, d, text, category, blockKey }) {
  const item = { kind: 'task', scope, scopeKey: itemScopeKey(scope, d, blockKey), text: text.trim(), done: false, category };
  if (scope === 'block') Object.assign(item, { date: dateKey(d), blockKey });
  return /** @type {Item} */ (newRecord(item));
}

/**
 * The date `steps` days, months or years away, at noon so no clock change
 * can move it to another day. Day 31 never spills into the next month.
 * @param {'day' | 'month' | 'year'} scope
 * @param {Date} d
 * @param {number} steps
 */
export function shiftPeriod(scope, d, steps) {
  if (scope === 'day') return new Date(d.getFullYear(), d.getMonth(), d.getDate() + steps, 12);
  if (scope === 'month') return new Date(d.getFullYear(), d.getMonth() + steps, 1, 12);
  return new Date(d.getFullYear() + steps, 0, 1, 12);
}

/**
 * The title above a period's list, as on the design: 'Today, Sun 13 Dec',
 * 'Tomorrow, Mon 14 Dec', 'Fri 18 Dec', 'December 2026', '2027'.
 * @param {'day' | 'month' | 'year'} scope
 * @param {Date} d
 * @param {Date} today
 */
export function periodTitle(scope, d, today) {
  if (scope === 'year') return yearKey(d);
  if (scope === 'month') return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const label = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const near = { 0: 'Today', 1: 'Tomorrow', '-1': 'Yesterday' };
  const diff = Math.round((shiftPeriod('day', d, 0).getTime() - shiftPeriod('day', today, 0).getTime()) / 86400000);
  return near[diff] ? `${near[diff]}, ${label}` : label;
}

// ---------------------------------------------------------------------------
// Block objectives (FR-32)

/** @param {string} text @returns {Objective} */
export const newObjective = (text) => ({ id: crypto.randomUUID(), text: text.trim(), subs: [] });

/**
 * Ticks done out of everything tickable: each objective and each sub-step.
 * Ticks for ids no longer in the list (removed objectives) don't count.
 * @param {Objective[] | undefined} objectives
 * @param {string[]} checked
 */
export function objectiveProgress(objectives, checked) {
  const ids = (objectives || []).flatMap((o) => [o.id, ...(o.subs || []).map((s) => s.id)]);
  const set = new Set(checked);
  return { done: ids.filter((id) => set.has(id)).length, total: ids.length };
}

/**
 * Objectives only (not sub-steps), as "2 of 4 objectives"; '' when there are none.
 * @param {Objective[] | undefined} objectives
 * @param {string[]} checked
 */
export function objectiveSummary(objectives, checked) {
  const list = objectives || [];
  if (!list.length) return '';
  const set = new Set(checked);
  return `${list.filter((o) => set.has(o.id)).length} of ${list.length} objectives`;
}
