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
 *   askRemark?: boolean,
 *   takesMeetings?: boolean,
 *   startDate?: string, endDate?: string | null, repeatCount?: number,
 *   remindBefore?: number, remind?: boolean, alarm?: boolean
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
 * A done block may carry a remark and references to photos and documents kept on the phone (RT-82, data/files).
 * @typedef {{ id: string, name: string, type: string, size: number, addedAt: number }} AttachmentRef
 * @typedef {Base & { date: string, blockKey: string, status: 'done' | 'skipped', at: number, remark?: string, attachments?: AttachmentRef[] }} BlockLog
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
 * } & TaskDetails} Item
 */

/**
 * What the task editor adds (RT-55). A task with a start date carries it as
 * `date` too, so Today and reminders find it with one query. allDay, or no
 * startTime, means no times.
 * @typedef {{
 *   allDay?: boolean, startDate?: string, startTime?: string, endDate?: string, endTime?: string,
 *   remind?: 'both' | 'start' | 'none', before?: string[], after?: string[], askRemark?: boolean, remark?: string
 * }} TaskDetails
 */

/**
 * @typedef {Base & {
 *   horizon: 'daily' | 'monthly' | 'long',
 *   title: string, unit: string, target: number, progress: number,
 *   period: string | null,
 *   auto?: { category: string, measure: 'hours' | 'count', since: string } | null
 * }} Goal
 * auto (RT-19): progress comes from done blocks of that category instead of
 * by hand: their planned hours, or how many. A long-term goal counts from
 * `since` (the dateKey the link was made).
 */

/**
 * Quiet hours: no reminders from `from` up to `to` (HH:MM, local time). When
 * from is later than to, they run across midnight.
 * @typedef {{ on: boolean, from: string, to: string }} QuietHours
 */

/**
 * The owner's settings: one record per account; if two devices each made one
 * before syncing, the newest wins.
 * streakThreshold: percent of a day's blocks done for the day to count as
 * complete (FR-09); 80 when not set.
 * clocks: extra clocks on Today, as IANA time zones (RT-57).
 * weekStart: the first day of the week, 0 = Sunday ... 6 = Saturday; Monday when not set.
 * @typedef {Base & { quietHours?: QuietHours, streakThreshold?: number, clocks?: string[], weekStart?: number, dayStart?: string, categories?: Category[], profile?: Profile, profileAsked?: boolean, phoneCalendars?: string[], meetingTitles?: boolean, webCalendars?: import('data/webCalendars').WebCalendarAccount[], ai?: import('data/ai').AiSettings }} Settings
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

// ---------------------------------------------------------------------------
// When a day starts (RT-75). Someone up past midnight can say their day runs
// to, say, 4 AM: until then it is still yesterday, and a 1 AM block belongs at
// the end of yesterday. The shell sets this from Settings; it is midnight
// until then, which leaves everything as it was.

/** The day starts at midnight unless the owner picks a later time. */
export const DEFAULT_DAY_START = '00:00';
/** Times the day may start: midnight to 6 AM. */
export const DAY_STARTS = ['00:00', '01:00', '02:00', '03:00', '04:00', '05:00', '06:00'];

let dayStartMin = 0;

/** Sets when each day starts. @param {string | null | undefined} hhmm */
export function setDayStart(hhmm) {
  dayStartMin = hhmm && DAY_STARTS.includes(hhmm) ? toMin(hhmm) : 0;
}

/** Minutes after midnight that each day starts. */
export const getDayStart = () => dayStartMin;

/** Minutes since midnight, counting on past 24:00 for times before the day starts. @param {number} min */
export const dayMin = (min) => (min < dayStartMin ? min + 24 * 60 : min);

/**
 * Noon on the day a moment belongs to: the day before, between midnight and
 * the day start. Noon in, the same noon out.
 * @param {Date} d
 */
export function dayOf(d) {
  const back = d.getHours() * 60 + d.getMinutes() < dayStartMin ? 1 : 0;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, 12);
}

/** The dateKey() of the day a moment belongs to. @param {Date} d */
export const todayKey = (d) => dateKey(dayOf(d));

/** Seconds into the day a moment belongs to, from its midnight. @param {Date} d */
export const daySeconds = (d) => dayMin(d.getHours() * 60 + d.getMinutes()) * 60 + d.getSeconds();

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
 * One day's changes to the timetable (RT-54): blocks swapped on that date get
 * each other's times. The weekly timetable and other days are untouched.
 * id is dayPlanId(date), so a day has one record.
 * RT-79 adds blocks for that day only (added) and changes to a block's title or
 * category for that day only (edits). The weekly timetable never changes.
 * @typedef {Base & { date: string, times: Record<string, { start: string, end?: string }>,
 *   added?: Block[], edits?: Record<string, { title?: string, category?: string }> }} DayPlan
 */

/**
 * A notification that fired (RT-71), for the history by day. id is the
 * reminder's id with its time, so every device records it once.
 * @typedef {Base & { date: string, at: number, kind: 'reminder' | 'alarm' | 'task', title: string, body: string, read: boolean }} AppNotification
 */

/** Deterministic id: one plan per date. */
export const dayPlanId = (/** @type {string} */ date) => `day_${date}`;

/**
 * The blocks that apply on a date, sorted, with computed minute ranges.
 * A block without `end` runs until the next block starts.
 * @param {ScheduleVersion} version
 * @param {Date} d
 * @param {DayPlan | null} [plan]  that date's swaps, if any
 */
export function blocksForDate(version, d, plan) {
  const key = dateKey(d);
  const live = plan && !plan.deleted && plan.date === key ? plan : null;
  const times = (live && live.times) || {};
  const edits = (live && live.edits) || {};
  const blocks = version.blocks
    .filter((b) => inDateRange(b, key))
    // Blocks added for this day only (RT-79) run whatever the weekday.
    .concat(((live && live.added) || []).map((b) => ({ ...b, days: [d.getDay()] })))
    .map((b) => ({ ...b, ...(edits[b.key] || {}), ...(times[b.key] || {}) }));
  return blocksForDay(blocks, d.getDay());
}

// Past midnight (a late block, RT-75) wraps round: 25:00 is stored as 01:00.
const hhmm = (/** @type {number} */ min) => `${pad(Math.floor((min % 1440) / 60))}:${pad(min % 60)}`;

/**
 * The day's plan with blocks a and b trading times (as shown that day, so a
 * second swap builds on the first). Swapping back returns them to their own.
 * @param {DayPlan | null} plan
 * @param {ReturnType<typeof blocksForDay>} dayBlocks  the date's blocks, plan applied
 * @param {string} date
 * @param {string} a  block key
 * @param {string} b  block key
 * @returns {DayPlan}
 */
export function swapInPlan(plan, dayBlocks, date, a, b) {
  const A = dayBlocks.find((x) => x.key === a);
  const B = dayBlocks.find((x) => x.key === b);
  const base = plan && !plan.deleted ? plan : /** @type {DayPlan} */ ({ id: dayPlanId(date), updatedAt: Date.now(), deleted: false, date, times: {} });
  if (!A || !B) return base;
  const times = { ...base.times, [a]: { start: hhmm(B.startMin), end: hhmm(B.endMin) }, [b]: { start: hhmm(A.startMin), end: hhmm(A.endMin) } };
  return { ...base, deleted: false, times };
}

/** The date's plan to change: the stored one, or a new empty one. @param {DayPlan | null} plan @param {string} date */
function planFor(plan, date) {
  return plan && !plan.deleted
    ? plan
    : /** @type {DayPlan} */ ({ id: dayPlanId(date), updatedAt: Date.now(), deleted: false, date, times: {} });
}

/**
 * The plan with a block at a new time for that day only (RT-79). Minutes may
 * run past 24:00 for a block after midnight; they are stored as clock times.
 * @param {DayPlan | null} plan
 * @param {string} date
 * @param {string} key
 * @param {number} startMin
 * @param {number} endMin
 * @returns {DayPlan}
 */
export function moveInPlan(plan, date, key, startMin, endMin) {
  const base = planFor(plan, date);
  return { ...base, deleted: false, updatedAt: Date.now(), times: { ...base.times, [key]: { start: hhmm(startMin), end: hhmm(endMin) } } };
}

/**
 * The plan with a block changed for that day only: title, category, start and end.
 * A block added for the day is changed in place.
 * @param {DayPlan | null} plan
 * @param {string} date
 * @param {string} key
 * @param {{ title: string, category: string, start: string, end: string }} change
 * @returns {DayPlan}
 */
export function editInPlan(plan, date, key, { title, category, start, end }) {
  const base = planFor(plan, date);
  const added = base.added || [];
  if (added.some((b) => b.key === key)) {
    return {
      ...base, deleted: false, updatedAt: Date.now(),
      added: added.map((b) => (b.key === key ? { ...b, title, category, start, end } : b))
    };
  }
  return {
    ...base, deleted: false, updatedAt: Date.now(),
    edits: { ...(base.edits || {}), [key]: { title, category } },
    times: { ...base.times, [key]: { start, end } }
  };
}

/**
 * The plan with a new block for that day only. Its key is new and never changes.
 * @param {DayPlan | null} plan
 * @param {string} date
 * @param {{ title: string, category: string, start: string, end: string }} block
 * @returns {{ plan: DayPlan, key: string }}
 */
export function addToPlan(plan, date, { title, category, start, end }) {
  const base = planFor(plan, date);
  const block = /** @type {Block} */ ({ id: crypto.randomUUID(), key: newBlockKey(), title, category, start, end, days: [] });
  return { plan: { ...base, deleted: false, updatedAt: Date.now(), added: [...(base.added || []), block] }, key: block.key };
}

/** The plan without a block added for that day. @param {DayPlan} plan @param {string} key @returns {DayPlan} */
export function removeFromPlan(plan, key) {
  const times = { ...plan.times };
  delete times[key];
  return { ...plan, updatedAt: Date.now(), times, added: (plan.added || []).filter((b) => b.key !== key) };
}

/** Whether a block was added for that day only. @param {DayPlan | null} plan @param {string} key */
export const isAddedInPlan = (plan, key) => Boolean(plan && !plan.deleted && (plan.added || []).some((b) => b.key === key));

/** Plans by date, for looking one up while walking days. @param {DayPlan[]} plans */
export const plansByDate = (plans) => new Map((plans || []).filter((p) => !p.deleted).map((p) => [p.date, p]));

/**
 * The blocks on a weekday (0 = Sun ... 6 = Sat), sorted, with computed minute ranges.
 * Same rules as Today, so the editor and overlap checks agree with what Today shows.
 * @param {Block[]} blocks
 * @param {number} day
 */
export function blocksForDay(blocks, day) {
  const list = blocks
    .filter((b) => b.days.includes(day))
    .map((b) => {
      // Times before the day starts come after midnight, at the end of the day (RT-75).
      const startMin = dayMin(toMin(b.start));
      let endMin = b.end ? dayMin(toMin(b.end)) : -1;
      if (b.end && endMin < startMin) endMin += 24 * 60; // runs past midnight
      return { ...b, startMin, endMin };
    })
    .sort((a, b) => a.startMin - b.startMin);
  list.forEach((b, i) => {
    if (b.endMin < 0) b.endMin = i + 1 < list.length ? list[i + 1].startMin : dayStartMin + 24 * 60;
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
  const sec = daySeconds(d);
  const min = sec / 60;
  let current = blocks.find((b) => b.startMin <= min && min < b.endMin) || null;
  const next = blocks.find((b) => b.startMin > min) || null;
  if (!current && next && blocks.length && min < blocks[0].startMin) {
    current = { key: 'sleep', title: 'Sleep', category: 'sleep', days: [], start: hhmm(dayStartMin),
      startMin: dayStartMin, endMin: blocks[0].startMin, range: `${fmtClock(dayStartMin)}–${fmtClock(blocks[0].startMin)}` };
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
 * @param {Map<string, DayPlan>} [plans]  day plans by date (RT-54)
 * @returns {Array<ReturnType<typeof blocksForDay>[number] & { tomorrow: boolean, secondsUntil: number }>}
 */
export function upcomingBlocks(version, now, count = 2, plans = new Map()) {
  const sec = daySeconds(now);
  const d = dayOf(now);
  const today = blocksForDate(version, d, plans.get(dateKey(d)))
    .filter((b) => b.startMin * 60 > sec)
    .map((b) => ({ ...b, tomorrow: false, secondsUntil: b.startMin * 60 - sec }));
  if (today.length >= count) return today.slice(0, count);
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12);
  const tomorrow = blocksForDate(version, next, plans.get(dateKey(next)))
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
  'id', 'key', 'title', 'detail', 'start', 'end', 'days', 'optional', 'category', 'objectives', 'before', 'after', 'askRemark', 'startDate', 'endDate', 'repeatCount', 'remindBefore', 'remind', 'alarm', 'takesMeetings'
]);

/** The categories a new account starts with. */
const DEFAULT_CATEGORIES = ['routine', 'gym', 'run', 'care', 'meal', 'learning', 'work', 'personal', 'sleep'];

/**
 * Categories offered in the editors, in order. The owner adds, edits and
 * removes them in Settings (RT-90); setCategories() updates this list in place,
 * so every screen reads the current one. Existing blocks may use others.
 * @type {string[]}
 */
export const CATEGORIES = [...DEFAULT_CATEGORIES];

/** Display label, dot colour and row tint per category, from the UI design. */
const DEFAULT_INFO = {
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
  const known = categoryMap[category];
  if (known) return known;
  const name = String(category || '');
  return { label: name ? name[0].toUpperCase() + name.slice(1) : 'Other', color: '#80868b', tint: '#ececea' };
}

/**
 * A category the owner keeps in Settings (RT-90). The description says what
 * the category covers, so a later analysis knows what it is about.
 * @typedef {{ key: string, label: string, color: string, description?: string, deleted?: boolean }} Category
 */

/** Colours offered for a category. */
export const CATEGORY_COLORS = [
  '#80868b', '#2563eb', '#0891b2', '#db2777', '#ca8a04', '#7c3aed',
  '#0f766e', '#4d7c0f', '#475569', '#dc2626', '#ea580c', '#9333ea'
];

export const MAX_CATEGORY_LABEL = 24;
export const MAX_CATEGORY_DESCRIPTION = 200;

/** A light background from a colour: 15% of it over white. @param {string} hex */
export function tintOf(hex) {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c) => Math.round(255 - (255 - c) * 0.15).toString(16).padStart(2, '0');
  return `#${mix(n >> 16)}${mix((n >> 8) & 255)}${mix(n & 255)}`;
}

/** @type {Record<string, { label: string, color: string, tint: string, description: string }>} */
let categoryMap = {};

/**
 * The owner's categories: the stored list, or the starting ones when none is stored.
 * @param {Category[] | undefined} stored
 * @returns {Category[]}
 */
export function categoriesOf(stored) {
  if (Array.isArray(stored) && stored.length) return stored;
  return DEFAULT_CATEGORIES.map((key) => ({ key, label: DEFAULT_INFO[key].label, color: DEFAULT_INFO[key].color, description: '' }));
}

/**
 * Uses the owner's categories from Settings everywhere. A removed one leaves
 * the editors, but blocks and tasks that use it keep its name and colour.
 * @param {Category[] | undefined} stored
 */
export function setCategories(stored) {
  const list = categoriesOf(stored);
  categoryMap = {};
  list.forEach((c) => {
    const design = DEFAULT_INFO[c.key];
    const tint = design && design.color === c.color ? design.tint : tintOf(c.color);
    categoryMap[c.key] = { label: c.label, color: c.color, tint, description: c.description || '' };
  });
  CATEGORIES.splice(0, CATEGORIES.length, ...list.filter((c) => !c.deleted).map((c) => c.key));
}

/** A new category's key: from its name, never reused. @param {string} label @param {string[]} taken */
export function categoryKey(label, taken) {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'category';
  let key = base;
  for (let i = 2; taken.includes(key); i += 1) key = `${base}-${i}`;
  return key;
}

setCategories(undefined);

/** Weekdays in the order the editor shows them: Monday first. */
export const WEEK = /** @type {const} */ ([
  { day: 1, short: 'Mon', long: 'Monday' }, { day: 2, short: 'Tue', long: 'Tuesday' },
  { day: 3, short: 'Wed', long: 'Wednesday' }, { day: 4, short: 'Thu', long: 'Thursday' },
  { day: 5, short: 'Fri', long: 'Friday' }, { day: 6, short: 'Sat', long: 'Saturday' },
  { day: 0, short: 'Sun', long: 'Sunday' }
]);

/** Monday, unless the owner picks another first day of the week (RT-57). */
export const DEFAULT_WEEK_START = 1;

/** The week in order from its first day. @param {number} [start] */
export function weekOrder(start = DEFAULT_WEEK_START) {
  const i = WEEK.findIndex((w) => w.day === start);
  return i < 0 ? [...WEEK] : [...WEEK.slice(i), ...WEEK.slice(0, i)];
}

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
  // Blocks whose dates never meet can't clash, whatever their times.
  const others = blocks.filter((b) => b.id !== self && rangesMeet(b, candidate));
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
  return `${list.filter((o) => set.has(o.id)).length} of ${list.length} tasks`;
}

// ---------------------------------------------------------------------------
// Repeat dates (FR-35). startDate and endDate are dateKey() strings; a block
// without them repeats from any date and never ends. "After N times" is saved
// as repeatCount with the endDate it gives, so every screen checks one range.

/** Whether a block runs on the date with this dateKey(). Both ends are included. */
export const inDateRange = (/** @type {Partial<Block>} */ b, /** @type {string} */ key) =>
  (!b.startDate || key >= b.startDate) && (!b.endDate || key <= b.endDate);

/** Whether two blocks' date ranges share at least one day. */
export const rangesMeet = (/** @type {Partial<Block>} */ a, /** @type {Partial<Block>} */ b) =>
  (!a.endDate || !b.startDate || b.startDate <= a.endDate) && (!b.endDate || !a.startDate || a.startDate <= b.endDate);

/** A dateKey() as a local date at noon, so stepping by days never trips over DST. */
const fromKey = (/** @type {string} */ key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};
const nextDay = (/** @type {Date} */ d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12);

/** Mon–Sun order for reading days aloud. */
const MON_FIRST = [1, 2, 3, 4, 5, 6, 0];

/**
 * Picked weekdays as people say them: "Every day", "Weekdays", "Weekends",
 * "Mon–Thu" for a run of three or more, otherwise "Mon, Wed, Fri".
 * @param {number[]} days  0 = Sun ... 6 = Sat
 */
export function daysSummary(days) {
  const pos = MON_FIRST.map((d, i) => (days.includes(d) ? i : -1)).filter((i) => i >= 0);
  const name = (/** @type {number} */ i) => WEEK[i].short;
  if (pos.length === 7) return 'Every day';
  if (pos.join() === '0,1,2,3,4') return 'Weekdays';
  if (pos.join() === '5,6') return 'Weekends';
  if (pos.length > 2 && pos[pos.length - 1] - pos[0] === pos.length - 1) return `${name(pos[0])}–${name(pos[pos.length - 1])}`;
  return pos.map(name).join(', ');
}

/**
 * The date of the n-th day on or after startDate that falls on a picked weekday.
 * @param {string} startDate
 * @param {number[]} days
 * @param {number} n
 * @returns {string | null}
 */
export function nthOccurrence(startDate, days, n) {
  if (!days.length || !(n >= 1)) return null;
  let d = fromKey(startDate);
  for (let seen = 0; ; d = nextDay(d)) {
    if (days.includes(d.getDay()) && ++seen === n) return dateKey(d);
  }
}

/** How many picked weekdays fall between two dates, both included. */
export function countOccurrences(startDate, endDate, days) {
  let n = 0;
  for (let d = fromKey(startDate); dateKey(d) <= endDate; d = nextDay(d)) if (days.includes(d.getDay())) n++;
  return n;
}

/** "14 Dec 2026" */
export const fmtDate = (/** @type {string} */ key) =>
  fromKey(key).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** "14 Dec" */
const fmtShortDate = (/** @type {string} */ key) =>
  fromKey(key).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/**
 * The editor's repeat choice as block fields, with the summary to show.
 * mode: 'date' ends on endDate, 'count' after repeatCount times, 'never' runs on.
 * @param {{ days: number[], startDate?: string, mode: 'date' | 'count' | 'never', endDate?: string | null, repeatCount?: number | string }} r
 * @returns {{ invalid: boolean, line1: string, line2: string, fields: { startDate?: string, endDate?: string, repeatCount?: number } }}
 */
export function resolveRepeat(r) {
  const days = r.days || [];
  const start = r.startDate || '';
  const fail = (line1, line2) => ({ invalid: true, line1, line2, fields: {} });
  if (!days.length) return fail('Pick at least one day', 'The block repeats on the days you pick.');
  const what = daysSummary(days);
  const base = start ? { startDate: start } : {};
  const times = (/** @type {number} */ n) => `${n} ${n === 1 ? 'time' : 'times'}`;

  if (r.mode === 'count') {
    if (!start) return fail('Pick a start date', 'Counting starts from this day.');
    const n = Number(r.repeatCount);
    if (!Number.isInteger(n) || n < 1 || n > 999) return fail('Enter how many times', 'A whole number from 1 to 999.');
    const end = /** @type {string} */ (nthOccurrence(start, days, n));
    return {
      invalid: false,
      line1: `${what} · ${fmtDate(start)} → ${fmtDate(end)}`,
      line2: `${times(n)}. The last one is on ${fmtDate(end)}.`,
      fields: { ...base, endDate: end, repeatCount: n }
    };
  }
  if (r.mode === 'date') {
    const end = r.endDate || '';
    if (!end) return fail('Pick an end date', 'Or choose “After … times” or “Never”.');
    if (!start) {
      return { invalid: false, line1: `${what}, until ${fmtDate(end)}`, line2: 'It stops after this day.', fields: { endDate: end } };
    }
    if (end < start) return fail('The end date is before the start', `Pick an end on or after ${fmtDate(start)}.`);
    const n = countOccurrences(start, end, days);
    if (!n) return fail('None of the picked days fall in this range', 'Pick other days or other dates.');
    return {
      invalid: false,
      line1: `${what} · ${fmtDate(start)} → ${fmtDate(end)}`,
      line2: `${times(n)} in this range, both dates included.`,
      fields: { ...base, endDate: end }
    };
  }
  return {
    invalid: false,
    line1: start ? `${what}, from ${fmtDate(start)}` : what,
    line2: 'No end date. It keeps repeating until you stop it.',
    fields: base
  };
}

/** The editor's repeat mode for a saved block. */
export const repeatMode = (/** @type {Partial<Block>} */ b) => (b.repeatCount ? 'count' : b.endDate ? 'date' : 'never');

/**
 * A short label for the timetable: "Ended 31 Mar", "From 1 Jan", "Until 31 Mar", or ''.
 * @param {Partial<Block>} b
 * @param {string} today  dateKey()
 */
export function dateRangeLabel(b, today) {
  if (b.endDate && b.endDate < today) return `Ended ${fmtShortDate(b.endDate)}`;
  if (b.startDate && b.startDate > today) return `From ${fmtShortDate(b.startDate)}`;
  if (b.endDate) return `Until ${fmtShortDate(b.endDate)}`;
  return '';
}

// ---------------------------------------------------------------------------
// Timetable changes from a chosen date (FR-02)

/**
 * The versions to save for one block change that starts on `from`.
 * The version in effect on `from` is updated if it starts that day, or copied
 * into a new version that does. Later versions get the same change too, so an
 * edit from the 21st still holds after a change already planned for the 28th;
 * only the fields this edit changed are copied, so the 28th keeps its own edits.
 * A block a later version deleted stays deleted there. Days before `from`
 * never change.
 * @param {ScheduleVersion[]} versions  every live version
 * @param {string} from  dateKey() the change starts on
 * @param {{ type: 'upsert', block: Partial<Block> } | { type: 'remove', id: string }} change
 * @returns {ScheduleVersion[]}
 */
export function applyChange(versions, from, change) {
  const sorted = [...versions].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  const base = sorted.filter((v) => v.effectiveFrom <= from).pop();
  if (!base) throw new Error(`No timetable in effect on ${from}`);

  /** @type {(blocks: Block[]) => Block[]} */
  let later;
  let blocks;
  if (change.type === 'remove') {
    blocks = removeBlock(base.blocks, change.id);
    later = (list) => removeBlock(list, change.id);
  } else {
    const before = change.block.id ? base.blocks.find((b) => b.id === change.block.id) : undefined;
    blocks = upsertBlock(base.blocks, change.block);
    const saved = before ? /** @type {Block} */ (blocks.find((b) => b.id === before.id)) : blocks[blocks.length - 1];
    const changed = BLOCK_FIELDS.filter((f) => f !== 'id' && f !== 'key'
      && JSON.stringify(before ? before[f] : undefined) !== JSON.stringify(saved[f]));
    later = (list) => {
      const there = list.find((b) => b.id === saved.id);
      if (!there) return before ? list : [...list, saved];
      const next = /** @type {Record<string, any>} */ ({ ...there });
      for (const f of changed) {
        if (saved[f] === undefined) delete next[f];
        else next[f] = saved[f];
      }
      return list.map((b) => (b.id === saved.id ? /** @type {Block} */ (next) : b));
    };
  }
  const target = base.effectiveFrom === from
    ? { ...base, blocks }
    : /** @type {ScheduleVersion} */ (newRecord({ effectiveFrom: from, blocks, dayDetails: base.dayDetails }));
  return [target, ...sorted.filter((v) => v.effectiveFrom > from).map((v) => ({ ...v, blocks: later(v.blocks) }))];
}

/** "Mon 21 Dec" for a dateKey(). */
export const fmtDayDate = (/** @type {string} */ key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
};

/** Off until the owner sets them; 22:00 to 07:00 when first switched on. */
export const DEFAULT_QUIET_HOURS = Object.freeze({ on: false, from: '22:00', to: '07:00' });

/**
 * Is a minute of the day (0–1439) inside quiet hours? The start is inside, the
 * end is not. The same from and to means no quiet hours at all.
 * @param {number} min
 * @param {QuietHours | null | undefined} quiet
 */
export function inQuietHours(min, quiet) {
  if (!quiet || !quiet.on) return false;
  const from = toMin(quiet.from);
  const to = toMin(quiet.to);
  if (from === to) return false;
  return from < to ? min >= from && min < to : min >= from || min < to;
}

// ---- Task details (RT-55) ----

/** Reminder choices for a task with times. */
export const TASK_REMINDERS = /** @type {const} */ ([
  { value: 'both', label: '5 min before and at start' },
  { value: 'start', label: 'At start' },
  { value: 'none', label: 'None' }
]);

const DAY_FMT = { weekday: 'short', day: 'numeric', month: 'short' };
const at = (/** @type {string} */ date, /** @type {string} */ time) => {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time ? time.split(':').map(Number) : [0, 0];
  return new Date(y, m - 1, d, h, mi);
};
const isDate = (/** @type {string | undefined} */ s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const isTime = (/** @type {string | undefined} */ s) => /^\d{2}:\d{2}$/.test(s || '');

/**
 * Is the start and end usable, and how to say it: as on the TaskEditor design.
 * @param {TaskDetails} t
 * @returns {{ ok: boolean, line1: string, line2: string }}
 */
export function checkTaskTimes(t) {
  const allDay = Boolean(t.allDay);
  if (!isDate(t.startDate) || (!allDay && !isTime(t.startTime))) {
    return { ok: false, line1: 'Pick when it starts', line2: allDay ? 'A date is enough for an all-day task.' : 'Pick a date and a time.' };
  }
  if (!isDate(t.endDate) || (!allDay && !isTime(t.endTime))) {
    return { ok: false, line1: 'Pick when it ends', line2: 'The end can be the same day or later.' };
  }
  const s = at(t.startDate, allDay ? '' : t.startTime);
  const e = at(t.endDate, allDay ? '' : t.endTime);
  const day = (/** @type {Date} */ d) => d.toLocaleDateString('en-GB', DAY_FMT);
  const clock = (/** @type {Date} */ d) => fmtClock(d.getHours() * 60 + d.getMinutes());
  if (e < s || (!allDay && e.getTime() === s.getTime())) {
    return { ok: false, line1: 'The end is before the start', line2: `Move the end after ${allDay ? day(s) : `${day(s)}, ${clock(s)}`}.` };
  }
  if (allDay) {
    const days = Math.round((at(t.endDate, '12:00').getTime() - at(t.startDate, '12:00').getTime()) / 86400000) + 1;
    return { ok: true, line1: days === 1 ? `${day(s)}, all day` : `${day(s)} → ${day(e)}`, line2: days === 1 ? '1 day' : `${days} days` };
  }
  const mins = Math.round((e.getTime() - s.getTime()) / 60000);
  const dd = Math.floor(mins / 1440);
  const rest = mins % 1440;
  const length = [dd ? `${dd} ${dd === 1 ? 'day' : 'days'}` : '', rest ? fmtMinutes(rest) : ''].filter(Boolean).join(' ');
  const same = t.startDate === t.endDate;
  return { ok: true, line1: `${day(s)}, ${clock(s)} → ${same ? '' : `${day(e)}, `}${clock(e)}`, line2: length };
}

/** Has a start time: shows at that time on Today and can remind. @param {Item} t */
export const isTimedTask = (t) => !t.allDay && isTime(t.startTime) && isDate(t.startDate);

/** "8:30 PM–9:00 PM", "All day", or '' for a task with no date. @param {Item} t */
export function taskWhen(t) {
  if (isTimedTask(t)) {
    const end = t.endDate === t.startDate && isTime(t.endTime) ? `–${fmtClock(toMin(/** @type {string} */ (t.endTime)))}` : '';
    return `${fmtClock(toMin(/** @type {string} */ (t.startTime)))}${end}`;
  }
  return isDate(t.startDate) ? 'All day' : '';
}

/**
 * Where a task belongs once its level and start are chosen: the level's key
 * comes from the start date (or d when it has none).
 * @param {Item} task
 * @param {ItemScope} scope
 * @param {Date} d  the day the task is for when it has no start date
 * @param {string} [blockKey]
 * @returns {Item}
 */
export function placeTask(task, scope, d, blockKey) {
  const when = isDate(task.startDate) ? at(/** @type {string} */ (task.startDate), '12:00') : d;
  const placed = { ...task, scope, scopeKey: itemScopeKey(scope, when, blockKey) };
  delete placed.blockKey;
  delete placed.date;
  if (scope === 'block') Object.assign(placed, { date: dateKey(when), blockKey });
  else if (isDate(task.startDate)) placed.date = task.startDate;
  return placed;
}

/**
 * Today's tasks for the Today screen: all-day and untimed ones first, then by
 * start time. Each task once, though it may come from two queries.
 * @param {Item[]} items
 */
export function todaysTasks(items) {
  const seen = new Set();
  return items
    .filter((i) => i.kind === 'task' && !i.deleted && !seen.has(i.id) && seen.add(i.id))
    .sort((a, b) => {
      const ta = isTimedTask(a) ? toMin(/** @type {string} */ (a.startTime)) : -1;
      const tb = isTimedTask(b) ? toMin(/** @type {string} */ (b.startTime)) : -1;
      return ta - tb || (a.text || '').localeCompare(b.text || '');
    });
}

// ---- Carry over (RT-21) ----

/** dateKey days after a dateKey. @param {string} key @param {number} days */
export function addDays(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  return dateKey(new Date(y, m - 1, d + days, 12));
}

/**
 * A day task moved to another day: its list, its dates and its times move
 * with it, keeping the same length.
 * @param {Item} task  a task on a day's list
 * @param {string} to  the day it moves to (dateKey)
 * @returns {Item}
 */
export function carryTask(task, to) {
  const from = task.scopeKey;
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const shift = Math.round((new Date(ty, tm - 1, td, 12).getTime() - new Date(fy, fm - 1, fd, 12).getTime()) / 86400000);
  const moved = { ...task, scopeKey: to };
  if (task.date) moved.date = addDays(task.date, shift);
  if (task.startDate) moved.startDate = addDays(task.startDate, shift);
  if (task.endDate) moved.endDate = addDays(task.endDate, shift);
  return moved;
}

// ---- Profile (RT-93) ----

/**
 * What the owner tells about themselves, kept in Settings. Every field is
 * optional; the phone is saved as typed (not verified) until RT-92.
 * @typedef {{ name?: string, email?: string, phone?: string, birthDate?: string, gender?: string,
 *   city?: string, tz?: string, weightKg?: number, heightCm?: number, photo?: string }} Profile
 */

export const GENDERS = /** @type {const} */ (['Female', 'Male', 'Non-binary', 'Prefer not to say']);

/**
 * The profile as typed, cleaned up, with an error per field that is wrong.
 * A phone without a country code gets +91.
 * @param {Record<string, string>} draft  field values as typed
 * @param {string} today  dateKey() of today
 * @returns {{ profile: Profile, errors: Record<string, string> }}
 */
export function checkProfile(draft, today) {
  const t = (k) => String(draft[k] || '').trim();
  /** @type {Profile} */
  const profile = {};
  const errors = {};
  if (t('name')) profile.name = t('name').slice(0, 60);
  else errors.name = 'Enter your name.';
  if (t('email')) {
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t('email'))) profile.email = t('email');
    else errors.email = 'Enter an email like name@example.com.';
  }
  if (t('phone')) {
    const digits = t('phone').replace(/[\s-]/g, '');
    const phone = digits.startsWith('+') ? digits : `+91${digits.replace(/^0+/, '')}`;
    if (/^\+\d{8,15}$/.test(phone)) profile.phone = phone;
    else errors.phone = 'Enter a phone number with 10 digits, or with its country code.';
  }
  if (t('birthDate')) {
    if (t('birthDate') >= '1900-01-01' && t('birthDate') <= today) profile.birthDate = t('birthDate');
    else errors.birthDate = 'Pick a date of birth in the past.';
  }
  if (GENDERS.includes(/** @type {any} */ (t('gender')))) profile.gender = t('gender');
  if (t('city')) profile.city = t('city').slice(0, 60);
  if (t('tz')) profile.tz = t('tz');
  const num = (k, min, max, field, unit) => {
    if (!t(k)) return;
    const n = Number(t(k));
    if (Number.isFinite(n) && n >= min && n <= max) profile[field] = Math.round(n * 10) / 10;
    else errors[k] = `Enter a ${unit} between ${min} and ${max}.`;
  };
  num('weightKg', 20, 300, 'weightKg', 'weight in kg');
  num('heightCm', 50, 250, 'heightCm', 'height in cm');
  if (draft.photo) profile.photo = draft.photo;
  return { profile, errors };
}
