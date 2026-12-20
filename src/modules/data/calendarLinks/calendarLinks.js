// @ts-check
// Calendar links (RT-117): a calendar's private iCal address, such as Google
// Calendar's "Secret address in iCal format". The phone app reads it with
// native HTTP (Google sends no CORS headers, so a browser can't), so meetings
// come in without signing in to that account on the phone. The link stays on
// this device only: never in the database and never sent to an AI, because
// anyone who has it can see the calendar. The meetings it gives are stored like
// any others, so every device sees them. Components use this through
// data/calendarLinks; meetings are saved through data/store.
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import ICAL from 'ical.js';
import { dateKey } from 'data/model';
import { meetingsFromEvents, replaceMeetings, stableId, MEETING_DAYS, MEETING_DAYS_BACK } from 'data/meetings';

const LINKS_KEY = 'routine:calendarLinks';
/** A runaway repeat rule stops here. */
const MAX_REPEATS = 2000;

/** @typedef {{ id: string, name: string, url: string }} CalendarLink */
/** @typedef {{ eventId: string, calendarId: string, title: string, start: number, end: number,
 *   allDay: boolean, location: string, description: string }} LinkEvent */

/** Only the Android app can read a link: browsers are blocked by the calendar's server. */
export function calendarLinksSupported() {
  return Capacitor.getPlatform() === 'android';
}

/** @returns {CalendarLink[]} */
export function listCalendarLinks() {
  try {
    const list = JSON.parse(localStorage.getItem(LINKS_KEY) || '[]');
    return Array.isArray(list) ? list.filter((l) => l && l.id && l.url) : [];
  } catch {
    return [];
  }
}

/** @param {CalendarLink[]} list */
function saveLinks(list) {
  localStorage.setItem(LINKS_KEY, JSON.stringify(list));
}

/**
 * The link as Routine reads it: webcal:// becomes https://. '' when it isn't a calendar link.
 * @param {string} raw
 */
export function normaliseLink(raw) {
  const text = String(raw || '').trim().replace(/^webcals?:\/\//i, 'https://');
  let url;
  try {
    url = new URL(text);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:') return '';
  const ical = /\/ical\//i.test(url.pathname) || /\.ics$/i.test(url.pathname);
  return ical ? url.href : '';
}

/**
 * Keep a link on this device. Throws with a message to show when it isn't one.
 * @param {string} name
 * @param {string} raw
 * @returns {CalendarLink}
 */
export function addCalendarLink(name, raw) {
  const url = normaliseLink(raw);
  if (!url) throw new Error('That isn’t a calendar link. In Google Calendar, copy the “Secret address in iCal format”; it starts with https:// and ends with .ics.');
  const list = listCalendarLinks();
  const id = stableId(`ical|${url}`);
  if (list.some((l) => l.id === id)) throw new Error('That calendar is already added.');
  const link = { id, name: String(name || '').trim() || 'Google Calendar', url };
  saveLinks([...list, link]);
  return link;
}

/**
 * Forget a link and take its meetings away on every device.
 * @param {import('data/store').Store} store
 * @param {string} id
 */
export async function removeCalendarLink(store, id) {
  saveLinks(listCalendarLinks().filter((l) => l.id !== id));
  for (const m of await store.listMeetings('0000-01-01', '9999-12-31')) {
    if (m.source === 'ical' && m.calendarId === id) await store.remove('meetings', m.id);
  }
}

/** @param {any} t  an ICAL.Time */
function msOf(t) {
  // An all-day date is kept at UTC midnight, as Android does, so its day never shifts.
  return t.isDate ? Date.UTC(t.year, t.month - 1, t.day) : t.toJSDate().getTime();
}

/**
 * The events of an iCal file that touch [from, to), repeats expanded with their
 * exceptions, cancelled ones left out.
 * @param {string} text
 * @param {string} calendarId
 * @param {Date} from
 * @param {Date} to
 * @returns {LinkEvent[]}
 */
export function parseCalendar(text, calendarId, from, to) {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents('vtimezone')) {
    const zone = new ICAL.Timezone(tz);
    if (zone.tzid && !ICAL.TimezoneService.has(zone.tzid)) ICAL.TimezoneService.register(zone.tzid, zone);
  }
  const fromMs = from.getTime();
  const toMs = to.getTime();
  const vevents = root.getAllSubcomponents('vevent');
  // Changed single repeats (RECURRENCE-ID) belong to their series.
  const exceptions = new Map();
  for (const v of vevents) {
    if (!v.hasProperty('recurrence-id')) continue;
    const uid = v.getFirstPropertyValue('uid');
    if (!exceptions.has(uid)) exceptions.set(uid, []);
    exceptions.get(uid).push(new ICAL.Event(v));
  }
  /** @type {LinkEvent[]} */
  const out = [];
  /** @param {any} item  an ICAL.Event @param {any} start @param {any} end */
  const add = (item, start, end) => {
    if (String(item.component.getFirstPropertyValue('status') || '').toUpperCase() === 'CANCELLED') return;
    const s = msOf(start);
    const e = end ? msOf(end) : s + (start.isDate ? 86400000 : 0);
    // Outside the window: ended before it starts, or starts after it ends.
    if (Math.max(e, s + 1) <= fromMs || s >= toMs) return;
    out.push({
      eventId: String(item.uid || ''),
      calendarId,
      title: String(item.summary || ''),
      start: s,
      end: Math.max(e, s),
      allDay: !!start.isDate,
      location: String(item.location || ''),
      description: String(item.description || '')
    });
  };
  for (const v of vevents) {
    if (v.hasProperty('recurrence-id')) continue;
    const event = new ICAL.Event(v);
    for (const ex of exceptions.get(event.uid) || []) event.relateException(ex);
    if (!event.isRecurring()) {
      add(event, event.startDate, event.endDate);
      continue;
    }
    const it = event.iterator();
    for (let i = 0, next = it.next(); next && i < MAX_REPEATS; i++, next = it.next()) {
      if (msOf(next) >= toMs) break;
      const d = event.getOccurrenceDetails(next);
      add(d.item, d.startDate, d.endDate);
    }
  }
  return out;
}

/** @param {number} status */
function readError(status) {
  if (status === 404 || status === 410) return 'The calendar says this link doesn’t exist. If it was reset in Google Calendar, copy the secret address again.';
  if (status === 401 || status === 403) return 'The calendar refused this link. Copy the secret address again, or check the calendar still allows it.';
  return `The calendar couldn’t be read (error ${status}). Routine tries again next time.`;
}

/**
 * The iCal text behind a link.
 * @param {string} url
 */
export async function fetchCalendar(url) {
  let status;
  let text;
  if (calendarLinksSupported()) {
    const r = await CapacitorHttp.get({ url, responseType: 'text', headers: { Accept: 'text/calendar' } });
    status = r.status;
    text = typeof r.data === 'string' ? r.data : '';
  } else {
    const r = await fetch(url, { headers: { Accept: 'text/calendar' } });
    status = r.status;
    text = await r.text();
  }
  if (status < 200 || status >= 300) throw new Error(readError(status));
  if (!/BEGIN:VCALENDAR/.test(text)) throw new Error('That link didn’t give a calendar. Copy the “Secret address in iCal format”, not the public or embed link.');
  return text;
}

/** The last read of each link on this device: when, how many, or why it failed. */
const lastRead = new Map();

/** @param {string} id @returns {{ at: number, count: number, error: string } | undefined} */
export function lastReadOf(id) {
  return lastRead.get(id);
}

/**
 * Read every link on this device and keep its meetings up to date. A link that
 * fails keeps its last meetings. Returns how many records changed.
 * @param {import('data/store').Store} store
 * @param {Date} [now]
 */
export async function syncLinkMeetings(store, now = new Date()) {
  const links = listCalendarLinks();
  if (!links.length || !calendarLinksSupported()) return 0;
  const settings = await store.getSettings();
  const titles = !(settings && settings.meetingTitles === false);
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - MEETING_DAYS_BACK);
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + MEETING_DAYS);
  let changed = 0;
  for (const link of links) {
    try {
      const events = parseCalendar(await fetchCalendar(link.url), link.id, from, to);
      const fresh = meetingsFromEvents(events, 'ical', { titles, account: link.name });
      changed += await replaceMeetings(store, 'ical', fresh, dateKey(from), dateKey(new Date(to.getTime() - 1)), (m) => m.calendarId === link.id);
      lastRead.set(link.id, { at: now.getTime(), count: fresh.length, error: '' });
    } catch (e) {
      lastRead.set(link.id, { at: now.getTime(), count: 0, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return changed;
}
