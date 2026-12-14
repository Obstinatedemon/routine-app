// @ts-check
// Calendars on the phone (RT-33). Android lets an app read the calendars of
// every account added on the phone (Google, Outlook, Exchange), so meetings
// come in with no extra sign-in and no Google review. Read-only: Routine never
// creates, edits or deletes events. Components use these through data/calendars.
import { Capacitor, registerPlugin } from '@capacitor/core';

const PhoneCalendar = registerPlugin('PhoneCalendar');

/** @typedef {{ id: string, name: string, account: string, accountType: string, color: string }} PhoneCalendarInfo */
/** @typedef {{ account: string, kind: string, calendars: PhoneCalendarInfo[] }} CalendarAccountGroup */

/** Phone calendars exist only in the Android app. */
export function phoneCalendarsSupported() {
  return Capacitor.getPlatform() === 'android';
}

/**
 * Whether Routine may read the phone's calendars.
 * @returns {Promise<'granted' | 'denied' | 'prompt' | 'unsupported'>}
 */
export async function phoneCalendarAccess() {
  if (!phoneCalendarsSupported()) return 'unsupported';
  const r = await PhoneCalendar.checkPermissions();
  return r.calendar === 'granted' || r.calendar === 'denied' ? r.calendar : 'prompt';
}

/** Ask Android for calendar access; returns the new state. */
export async function allowPhoneCalendars() {
  if (!phoneCalendarsSupported()) return 'unsupported';
  const r = await PhoneCalendar.requestPermissions({ permissions: ['calendar'] });
  return r.calendar === 'granted' || r.calendar === 'denied' ? r.calendar : 'prompt';
}

/**
 * A friendly name for an Android account type.
 * @param {string} type
 */
export function accountKind(type) {
  const t = (type || '').toLowerCase();
  if (t === 'com.google') return 'Google';
  if (t.includes('microsoft') || t.includes('exchange') || t.includes('outlook')) return 'Microsoft';
  if (t === 'local' || t.includes('local')) return 'On this phone';
  return 'Other';
}

/**
 * The phone's calendars grouped by account, Google and Microsoft first.
 * @returns {Promise<CalendarAccountGroup[]>}
 */
export async function listPhoneCalendars() {
  const { calendars } = await PhoneCalendar.listCalendars();
  /** @type {Map<string, CalendarAccountGroup>} */
  const groups = new Map();
  for (const c of calendars || []) {
    const key = `${c.accountType}|${c.account}`;
    if (!groups.has(key)) groups.set(key, { account: c.account, kind: accountKind(c.accountType), calendars: [] });
    groups.get(key).calendars.push(c);
  }
  const order = ['Google', 'Microsoft', 'Other', 'On this phone'];
  return [...groups.values()]
    .map((g) => ({ ...g, calendars: [...g.calendars].sort((a, b) => a.name.localeCompare(b.name)) }))
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.account.localeCompare(b.account));
}

/**
 * Raw events from the chosen phone calendars, between two times.
 * @param {string[]} calendarIds
 * @param {Date} from
 * @param {Date} to
 */
export async function readPhoneEvents(calendarIds, from, to) {
  if (!phoneCalendarsSupported() || !calendarIds.length) return [];
  const { events } = await PhoneCalendar.listEvents({ calendarIds, from: from.getTime(), to: to.getTime() });
  return events || [];
}
