// @ts-check
// Meetings (RT-35): read from the chosen calendars, kept in the store so every
// device sees them, and shown in that day's plan. Meetings never change the
// weekly timetable and never count towards streaks. Read-only: Routine never
// writes to a calendar.
import { dateKey, fmtClock, newTask, toMin } from 'data/model';
import { listPhoneCalendars, phoneCalendarAccess, phoneCalendarsSupported, readPhoneEvents } from 'data/calendars';

/** Days ahead that are read, today included. */
/** Meetings are read this many days ahead, and MEETING_DAYS_BACK days back (RT-103). */
export const MEETING_DAYS = 56;
export const MEETING_DAYS_BACK = 28;

/**
 * @typedef {{ id: string, updatedAt: number, deleted: boolean, source: 'phone' | 'google' | 'microsoft' | 'ical',
 *   account?: string, calendarId: string, eventId: string, date: string, start: string, end: string,
 *   allDay: boolean, title: string, joinUrl: string, placement?: string }} Meeting
 */

const JOIN = /https:\/\/(?:teams\.microsoft\.com\/(?:l\/meetup-join|meet)\/|teams\.live\.com\/meet|meet\.google\.com|[\w.-]*zoom\.us\/[jw]|[\w.-]*webex\.com\/(?:meet|join))[^\s"'<>)\]]*/i;

/**
 * The first Teams, Meet, Zoom or Webex link in any of the texts.
 * @param {...(string | null | undefined)} texts
 */
export function joinLinkOf(...texts) {
  for (const t of texts) {
    const m = JOIN.exec(t || '');
    if (m) return m[0];
  }
  return '';
}

/** 32-bit FNV-1a with a seed. */
function fnv(text, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * The same UUID-shaped id for the same text, so a meeting read again updates
 * its record instead of adding a copy.
 * @param {string} text
 */
export function stableId(text) {
  const hex = fnv(text, 2166136261) + fnv(text, 0x9e3779b9) + fnv(text, 0x85ebca6b) + fnv(text, 0xc2b2ae35);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const pad = (n) => String(n).padStart(2, '0');
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/**
 * Calendar events as meetings. All-day events are stored at UTC midnight by
 * Android, so their date is read in UTC. A meeting that runs past midnight
 * ends at 24:00 on its first day.
 * @param {Array<{ eventId: string, calendarId: string, title?: string, start: number, end: number,
 *   allDay?: boolean, location?: string, description?: string }>} events
 * @param {Meeting['source']} source
 * @param {{ titles?: boolean, account?: string }} [options]  titles false keeps only "Busy" (RT-37)
 * @returns {Meeting[]}
 */
export function meetingsFromEvents(events, source, { titles = true, account } = {}) {
  return events.map((e) => {
    const start = new Date(e.start);
    const end = new Date(e.end);
    let date;
    let from;
    let to;
    if (e.allDay) {
      date = `${start.getUTCFullYear()}-${pad(start.getUTCMonth() + 1)}-${pad(start.getUTCDate())}`;
      from = '00:00';
      to = '24:00';
    } else {
      date = dateKey(start);
      from = hm(start);
      to = dateKey(end) !== date ? '24:00' : hm(end);
    }
    /** @type {Meeting} */
    const m = {
      id: stableId(`${source}|${e.calendarId}|${e.eventId}|${e.start}`),
      updatedAt: Date.now(),
      deleted: false,
      source,
      calendarId: e.calendarId,
      eventId: e.eventId,
      date,
      start: from,
      end: to,
      allDay: !!e.allDay,
      title: titles ? (e.title || '').trim() || 'Untitled meeting' : 'Busy',
      joinUrl: joinLinkOf(e.location, e.description)
    };
    if (account) m.account = account;
    return m;
  });
}

const SAME = ['date', 'start', 'end', 'allDay', 'title', 'joinUrl', 'calendarId', 'eventId', 'account'];

/**
 * Save what changed in a window and soft-delete what is gone, for one source.
 * @param {import('data/store').Store} store
 * @param {Meeting['source']} source
 * @param {Meeting[]} fresh
 * @param {string} from  dateKey
 * @param {string} to    dateKey
 * @param {(m: Meeting) => boolean} [mine]  which stored meetings this read covers
 */
export async function replaceMeetings(store, source, fresh, from, to, mine = () => true) {
  const old = (await store.listMeetings(from, to)).filter((m) => m.source === source && mine(m));
  const byId = new Map(old.map((m) => [m.id, m]));
  let changed = 0;
  for (const m of fresh) {
    const was = byId.get(m.id);
    byId.delete(m.id);
    if (was && SAME.every((f) => was[f] === m[f])) continue;
    // Where the owner put it (RT-58) survives reading the calendar again.
    await store.saveMeeting(was && was.placement ? { ...m, placement: was.placement } : m);
    changed++;
  }
  for (const id of byId.keys()) {
    await store.remove('meetings', id);
    changed++;
  }
  return changed;
}

/**
 * Read the chosen phone calendars for the next MEETING_DAYS days and store the
 * meetings. Only the phone does this; elsewhere nothing changes.
 * @param {import('data/store').Store} store
 * @param {Date} [now]
 */
export async function syncPhoneMeetings(store, now = new Date()) {
  if (!phoneCalendarsSupported() || (await phoneCalendarAccess()) !== 'granted') return 0;
  const settings = await store.getSettings();
  const ids = (settings && settings.phoneCalendars) || [];
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - MEETING_DAYS_BACK);
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + MEETING_DAYS);
  const events = await readPhoneEvents(ids, from, to);
  const titles = !(settings && settings.meetingTitles === false);
  // Which account each calendar belongs to, to show on the Meetings screen.
  const accountOf = new Map();
  try {
    for (const g of await listPhoneCalendars()) for (const c of g.calendars) accountOf.set(c.id, g.account);
  } catch { /* the names are only a label */ }
  const fresh = meetingsFromEvents(events, 'phone', { titles })
    .map((m) => (accountOf.get(m.calendarId) ? { ...m, account: accountOf.get(m.calendarId) } : m));
  let changed = await replaceMeetings(store, 'phone', fresh, dateKey(from), dateKey(new Date(to.getTime() - 1)));
  // A calendar switched off, or an account disconnected (RT-36): its meetings go everywhere.
  const chosen = new Set(ids);
  for (const m of await store.listMeetings('0000-01-01', '9999-12-31')) {
    if (m.source === 'phone' && !chosen.has(m.calendarId)) {
      await store.remove('meetings', m.id);
      changed++;
    }
  }
  return changed;
}

/**
 * Turn a meeting into a task on its day, at its time, linked to it (RT-103).
 * A meeting that already has a task gets no second one.
 * @param {import('data/store').Store} store
 * @param {Meeting} m
 * @returns {Promise<import('data/model').Item | null>} the new task, or null if it had one
 */
export async function addMeetingTask(store, m) {
  const existing = (await store.listItems('day', m.date)).find((i) => !i.deleted && i.meetingId === m.id);
  if (existing) return null;
  const [y, mo, d] = m.date.split('-').map(Number);
  const task = /** @type {any} */ ({
    ...newTask({ scope: 'day', d: new Date(y, mo - 1, d, 12), text: m.title, category: 'work' }),
    date: m.date,
    meetingId: m.id,
    ...(m.allDay ? { allDay: true } : { startDate: m.date, startTime: m.start, endDate: m.date, endTime: m.end === '24:00' ? '23:59' : m.end }),
    ...(m.joinUrl ? { joinUrl: m.joinUrl } : {})
  });
  await store.saveItem(task);
  return task;
}

/**
 * The ids of meetings that already have a task, between two dates.
 * @param {import('data/store').Store} store
 * @param {string} from
 * @param {string} to
 */
export async function meetingTaskIds(store, from, to) {
  return new Set((await store.listDatedItems(from, to)).filter((i) => !i.deleted && i.meetingId).map((i) => i.meetingId));
}

/** Where a meeting can go (RT-58). */
export const PLACEMENTS = { AUTO: 'auto', OWN: 'own', HIDDEN: 'hidden' };

/**
 * Where each of a day's meetings shows: under a block that takes meetings
 * (automatic, by time), under a block the owner chose, as its own item, or
 * hidden. A chosen block that isn't on that day falls back to its own item.
 * @param {Meeting} m
 * @param {Array<{ key: string, title: string, startMin: number, endMin: number, takesMeetings?: boolean }>} blocks
 * @returns {{ where: 'block' | 'own' | 'hidden', block?: { key: string, title: string } }}
 */
export function placeMeeting(m, blocks) {
  const p = m.placement || PLACEMENTS.AUTO;
  if (p === PLACEMENTS.HIDDEN) return { where: 'hidden' };
  if (p.startsWith('block:')) {
    const b = blocks.find((x) => x.key === p.slice(6));
    return b ? { where: 'block', block: b } : { where: 'own' };
  }
  if (p === PLACEMENTS.AUTO && !m.allDay) {
    const s = toMin(m.start);
    const b = blocks.find((x) => x.takesMeetings && x.startMin <= s && s < x.endMin);
    if (b) return { where: 'block', block: b };
  }
  return { where: 'own' };
}

/**
 * Save where the owner put one meeting; the others keep theirs.
 * @param {import('data/store').Store} store
 * @param {Meeting} m
 * @param {string} placement  'auto', 'own', 'hidden' or 'block:<key>'
 */
export function setPlacement(store, m, placement) {
  return store.saveMeeting({ ...m, placement, updatedAt: Date.now() });
}

/**
 * A day's meetings for Today: sorted, with a time label, the routine blocks
 * they overlap (clashes are flagged, never moved), where each one shows, and
 * the places it can be moved to.
 * @param {Meeting[]} meetings
 * @param {Array<{ key: string, title: string, startMin: number, endMin: number, optional?: boolean, takesMeetings?: boolean }>} blocks  that day's blocks
 */
export const UPCOMING_DAYS = 7;

/**
 * Meetings after today, for the next UPCOMING_DAYS days, grouped by day (RT-102).
 * Hidden ones are left out.
 * @param {Meeting[]} meetings
 * @param {string} today  dateKey() of today
 * @returns {{ date: string, label: string, items: { id: string, time: string, title: string, joinUrl: string }[] }[]}
 */
export function upcomingMeetingDays(meetings, today) {
  const fmt = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  /** @type {Map<string, Meeting[]>} */
  const byDate = new Map();
  for (const m of meetings) {
    if (m.deleted || m.date <= today || m.placement === PLACEMENTS.HIDDEN) continue;
    byDate.set(m.date, [...(byDate.get(m.date) || []), m]);
  }
  return [...byDate.keys()].sort().map((date) => {
    const [y, mo, d] = date.split('-').map(Number);
    const items = byDate.get(date)
      .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start) || a.title.localeCompare(b.title))
      .map((m) => ({
        id: m.id,
        title: m.title,
        time: m.allDay ? 'All day' : `${fmtClock(toMin(m.start))}–${fmtClock(toMin(m.end))}`,
        joinUrl: m.joinUrl || ''
      }));
    return { date, label: fmt.format(new Date(y, mo - 1, d, 12)), items };
  });
}

export function meetingRows(meetings, blocks) {
  const real = blocks.filter((b) => b.endMin > b.startMin);
  return [...meetings]
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start) || a.title.localeCompare(b.title))
    .map((m) => {
      const s = toMin(m.start);
      const e = toMin(m.end);
      const place = placeMeeting(m, real);
      const clashes = m.allDay || place.where === 'block' ? []
        : real.filter((b) => b.startMin < e && s < b.endMin).map((b) => b.title);
      const current = m.placement || PLACEMENTS.AUTO;
      const options = [
        [PLACEMENTS.AUTO, 'Place automatically'],
        ...real.map((b) => [`block:${b.key}`, `Under ${b.title}`]),
        [PLACEMENTS.OWN, 'As its own item'],
        [PLACEMENTS.HIDDEN, 'Hide']
      ].map(([value, label]) => ({ value, label, selected: value === current }));
      return {
        id: m.id,
        title: m.title,
        time: m.allDay ? 'All day' : `${fmtClock(s)}–${fmtClock(e)}`,
        joinUrl: m.joinUrl,
        clash: clashes.length ? `Clashes with ${clashes.join(', ')}` : '',
        where: place.where,
        blockKey: place.block ? place.block.key : '',
        placeLabel: place.block ? `In ${place.block.title}` : '',
        hidden: place.where === 'hidden',
        options,
        placeAria: `Where “${m.title}” shows`
      };
    });
}
