// @ts-check
// Block reminders (FR-17): a notification before each block and one when it
// starts, scheduled on the phone so they arrive with the app closed. Android
// keeps them across restarts; the app plans 7 days ahead and plans again
// whenever it opens, the timetable changes, a block is marked, or the day turns.
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { blocksForDate, blockLogId, categoryInfo, dateKey, inQuietHours } from 'data/model';

/** How long before a block its first reminder comes, in minutes. 0 = only when it starts. */
export const REMIND_OPTIONS = /** @type {const} */ ([
  { value: 5, label: '5 minutes before' },
  { value: 10, label: '10 minutes before' },
  { value: 60, label: '1 hour before' },
  { value: 0, label: 'Only when it starts' }
]);
export const DEFAULT_REMIND_BEFORE = 5;

/** Days ahead to schedule. About 300 reminders; Android allows about 500 per app. */
export const PLAN_DAYS = 7;

const CHANNEL = 'blocks';

/**
 * A stable 31-bit id for one reminder, so planning again replaces it instead of
 * adding a second one.
 * @param {string} text
 */
export function reminderId(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return (h % 2147483646) + 1;
}

const leadText = (/** @type {number} */ min) =>
  min >= 60 && min % 60 === 0 ? `${min / 60} hour${min === 60 ? '' : 's'}` : `${min} minutes`;

/**
 * @typedef {{ id: number, at: number, title: string, body: string, date: string, blockKey: string }} Reminder
 */

/**
 * Every reminder from `now` for the next `days` days, oldest first. Each day
 * uses the timetable version in effect on it, so planned changes and repeat
 * dates are followed. Blocks switched off, or already done or skipped that day,
 * get none, and none fall inside quiet hours.
 * @param {import('data/model').ScheduleVersion[]} versions
 * @param {Date} now
 * @param {{ days?: number, marked?: Set<string>, quiet?: import('data/model').QuietHours | null }} [options]
 *   marked: blockLogId()s with a status; quiet: no reminder falls inside these hours
 * @returns {Reminder[]}
 */
export function planReminders(versions, now, { days = PLAN_DAYS, marked = new Set(), quiet = null } = {}) {
  const sorted = [...versions].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  /** @type {Reminder[]} */
  const out = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, 12);
    const date = dateKey(day);
    const version = sorted.filter((v) => v.effectiveFrom <= date).pop();
    if (!version) continue;
    for (const b of blocksForDate(version, day)) {
      if (b.remind === false || marked.has(blockLogId(date, b.key))) continue;
      const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, b.startMin).getTime();
      const body = `${b.range} · ${categoryInfo(b.category).label}`;
      const lead = typeof b.remindBefore === 'number' ? b.remindBefore : DEFAULT_REMIND_BEFORE;
      const add = (/** @type {string} */ kind, /** @type {number} */ at, /** @type {string} */ title) => {
        const t = new Date(at);
        if (inQuietHours(t.getHours() * 60 + t.getMinutes(), quiet)) return;
        if (at > now.getTime()) out.push({ id: reminderId(`${date}|${b.key}|${b.id}|${kind}`), at, title, body, date, blockKey: b.key });
      };
      if (lead > 0) add('before', start - lead * 60000, `${b.title} in ${leadText(lead)}`);
      add('start', start, `${b.title} starts now`);
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Reminders need the phone app; the web app gets them later (FR-25). */
export const remindersSupported = () => Capacitor.isNativePlatform();

/**
 * Where reminders stand on this device.
 * @returns {Promise<'unsupported' | 'prompt' | 'denied' | 'inexact' | 'on'>}
 *   inexact: allowed, but Android may deliver them a few minutes late.
 */
export async function reminderState() {
  if (!remindersSupported()) return 'unsupported';
  const { display } = await LocalNotifications.checkPermissions();
  if (display === 'denied') return 'denied';
  if (display !== 'granted') return 'prompt';
  const { exact_alarm: exact } = await LocalNotifications.checkExactNotificationSetting();
  return exact === 'granted' ? 'on' : 'inexact';
}

/** Ask for notification permission. Only call this from a tap. */
export async function enableReminders() {
  await LocalNotifications.requestPermissions();
  return reminderState();
}

/** Open Android's "Alarms & reminders" setting, so reminders arrive on the minute. */
export async function allowExactReminders() {
  await LocalNotifications.changeExactNotificationSetting();
  return reminderState();
}

let channelReady = false;

/**
 * Replace every scheduled reminder with a fresh plan. Does nothing on the web or
 * before the user turned reminders on, so it never prompts by itself.
 * @param {import('data/store').Store} store
 * @param {Date} [now]
 * @returns {Promise<number>} how many reminders are scheduled
 */
export async function syncReminders(store, now = new Date()) {
  if (!remindersSupported()) return 0;
  const { display } = await LocalNotifications.checkPermissions();
  if (display !== 'granted') return 0;
  if (!channelReady) {
    await LocalNotifications.createChannel({ id: CHANNEL, name: 'Block reminders', importance: 4, visibility: 1 });
    channelReady = true;
  }
  const today = dateKey(now);
  const last = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + PLAN_DAYS - 1, 12));
  const [versions, logs, settings] = await Promise.all([
    store.listSchedules(), store.listBlockLogs(today, last), store.getSettings()
  ]);
  const plan = planReminders(versions, now, {
    marked: new Set(logs.map((l) => l.id)),
    quiet: settings && settings.quietHours
  });

  const { notifications: pending } = await LocalNotifications.getPending();
  if (pending.length) await LocalNotifications.cancel({ notifications: pending.map((n) => ({ id: n.id })) });
  if (plan.length) {
    await LocalNotifications.schedule({
      notifications: plan.map((r) => ({
        id: r.id,
        title: r.title,
        body: r.body,
        channelId: CHANNEL,
        schedule: { at: new Date(r.at), allowWhileIdle: true },
        extra: { date: r.date, blockKey: r.blockKey }
      }))
    });
  }
  return plan.length;
}

/**
 * Call back when the user taps a reminder.
 * @param {() => void} cb
 * @returns {() => void} stop listening
 */
export function onReminderTap(cb) {
  if (!remindersSupported()) return () => {};
  const handle = LocalNotifications.addListener('localNotificationActionPerformed', () => cb());
  return () => { handle.then((h) => h.remove()); };
}
