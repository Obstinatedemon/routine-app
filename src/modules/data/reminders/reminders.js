// @ts-check
// Block reminders (FR-17): a notification before each block and one when it
// starts, scheduled on the phone so they arrive with the app closed. Android
// keeps them across restarts; the app plans 7 days ahead and plans again
// whenever it opens, the timetable changes, a block is marked, or the day turns.
// A block can instead ring as an alarm when it starts (RT-73), through the
// app's own BlockAlarms plugin (android/.../alarms).
import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { blocksForDate, blockLogId, categoryInfo, dateKey, dayOf, inQuietHours, isTimedTask, plansByDate, taskWhen } from 'data/model';

/**
 * How long before a block its first reminder comes, in minutes. 0 = only when it
 * starts. 'alarm' = no notification; it rings as an alarm when it starts.
 */
export const REMIND_OPTIONS = /** @type {const} */ ([
  { value: 5, label: '5 minutes before' },
  { value: 10, label: '10 minutes before' },
  { value: 60, label: '1 hour before' },
  { value: 0, label: 'Only when it starts' },
  { value: 'alarm', label: 'Alarm when it starts' }
]);

/**
 * @type {{
 *   schedule(o: { alarms: { id: number, at: number, title: string, body: string }[] }): Promise<void>,
 *   checkFullScreen(): Promise<{ fullScreen: 'granted' | 'denied' }>,
 *   openFullScreenSettings(): Promise<void>
 * }}
 */
const BlockAlarms = registerPlugin('BlockAlarms');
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
 * alarm: rings until dismissed instead of a notification.
 * @typedef {{ id: number, at: number, title: string, body: string, date: string, blockKey: string, alarm?: boolean }} Reminder
 */

/**
 * Every reminder from `now` for the next `days` days, oldest first. Each day
 * uses the timetable version in effect on it, so planned changes and repeat
 * dates are followed. Blocks switched off, or already done or skipped that day,
 * get none, and none fall inside quiet hours.
 * @param {import('data/model').ScheduleVersion[]} versions
 * @param {Date} now
 * @param {{ days?: number, marked?: Set<string>, quiet?: import('data/model').QuietHours | null, plans?: Map<string, import('data/model').DayPlan> }} [options]
 *   marked: blockLogId()s with a status; quiet: no reminder falls inside these hours;
 *   plans: one-day swaps by date (RT-54), so a swapped block reminds at its new time
 * @returns {Reminder[]}
 */
export function planReminders(versions, now, { days = PLAN_DAYS, marked = new Set(), quiet = null, plans = new Map() } = {}) {
  const sorted = [...versions].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  /** @type {Reminder[]} */
  const out = [];
  const first = dayOf(now);
  for (let i = 0; i < days; i++) {
    const day = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i, 12);
    const date = dateKey(day);
    const version = sorted.filter((v) => v.effectiveFrom <= date).pop();
    if (!version) continue;
    for (const b of blocksForDate(version, day, plans.get(date))) {
      if (b.remind === false || marked.has(blockLogId(date, b.key))) continue;
      const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, b.startMin).getTime();
      const body = `${b.range} · ${categoryInfo(b.category).label}`;
      const lead = typeof b.remindBefore === 'number' ? b.remindBefore : DEFAULT_REMIND_BEFORE;
      const add = (/** @type {string} */ kind, /** @type {number} */ at, /** @type {string} */ title) => {
        const t = new Date(at);
        // An alarm was asked for on purpose (a wake-up, say), so quiet hours don't silence it.
        if (kind !== 'alarm' && inQuietHours(t.getHours() * 60 + t.getMinutes(), quiet)) return;
        if (at <= now.getTime()) return;
        const r = { id: reminderId(`${date}|${b.key}|${b.id}|${kind}`), at, title, body, date, blockKey: b.key };
        out.push(kind === 'alarm' ? { ...r, alarm: true } : r);
      };
      if (b.alarm) {
        add('alarm', start, b.title);
        continue;
      }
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
 * @param {import('data/store').Store} [store]  given, also checks full-screen alarms when a block uses one
 * @returns {Promise<'unsupported' | 'prompt' | 'denied' | 'inexact' | 'fullscreen' | 'on'>}
 *   inexact: allowed, but Android may deliver them a few minutes late.
 *   fullscreen: a block rings as an alarm, but it can't fill the lock screen.
 */
export async function reminderState(store) {
  if (!remindersSupported()) return 'unsupported';
  const { display } = await LocalNotifications.checkPermissions();
  if (display === 'denied') return 'denied';
  if (display !== 'granted') return 'prompt';
  const { exact_alarm: exact } = await LocalNotifications.checkExactNotificationSetting();
  if (exact !== 'granted') return 'inexact';
  // Only asked about once a block rings as an alarm.
  if (store && (await hasAlarms(store))) {
    const { fullScreen } = await BlockAlarms.checkFullScreen();
    if (fullScreen !== 'granted') return 'fullscreen';
  }
  return 'on';
}

/** @param {import('data/store').Store} store */
async function hasAlarms(store) {
  return (await store.listSchedules()).some((v) => v.blocks.some((b) => b.alarm && b.remind !== false));
}

/**
 * Open Android's "Full screen notifications" setting, so alarms fill the lock
 * screen. They ring either way.
 * @param {import('data/store').Store} [store]
 */
export async function allowFullScreenAlarms(store) {
  await BlockAlarms.openFullScreenSettings();
  return reminderState(store);
}

/** Ask for notification permission. Only call this from a tap. @param {import('data/store').Store} [store] */
export async function enableReminders(store) {
  await LocalNotifications.requestPermissions();
  return reminderState(store);
}

/** Open Android's "Alarms & reminders" setting, so reminders arrive on the minute. @param {import('data/store').Store} [store] */
export async function allowExactReminders(store) {
  await LocalNotifications.changeExactNotificationSetting();
  return reminderState(store);
}

let channelReady = false;

/**
 * Replace every scheduled reminder with a fresh plan. Does nothing on the web or
 * before the user turned reminders on, so it never prompts by itself.
 * @param {import('data/store').Store} store
 * @param {Date} [now]
 * @returns {Promise<number>} how many reminders and alarms are scheduled
 */
export async function syncReminders(store, now = new Date()) {
  if (!remindersSupported()) return 0;
  // What was scheduled last time and is now past has fired: keep it for the history.
  await recordFired(store, now);
  const { display } = await LocalNotifications.checkPermissions();
  if (display !== 'granted') return 0;
  if (!channelReady) {
    await LocalNotifications.createChannel({ id: CHANNEL, name: 'Block reminders', importance: 4, visibility: 1 });
    channelReady = true;
  }
  const first = dayOf(now);
  const today = dateKey(first);
  const last = dateKey(new Date(first.getFullYear(), first.getMonth(), first.getDate() + PLAN_DAYS - 1, 12));
  const [versions, logs, settings, dayPlans, dated] = await Promise.all([
    store.listSchedules(), store.listBlockLogs(today, last), store.getSettings(), store.listDayPlans(today, last),
    store.listDatedItems(today, last)
  ]);
  // Laptop only (RT-32): the phone plans nothing, which also takes back what it had planned.
  const here = remindsOn(settings, true);
  const plan = here ? planReminders(versions, now, {
    marked: new Set(logs.map((l) => l.id)),
    quiet: settings && settings.quietHours,
    plans: plansByDate(dayPlans)
  }) : [];

  const notes = plan.filter((r) => !r.alarm)
    .concat(here ? planTaskReminders(dated, now, { quiet: settings && settings.quietHours }) : []);
  // Always sent, even empty: it also takes back alarms no longer planned.
  await BlockAlarms.schedule({
    alarms: plan.filter((r) => r.alarm).map((r) => ({ id: r.id, at: r.at, title: r.title, body: r.body }))
  });

  rememberScheduled(plan.filter((r) => r.alarm).concat(notes));
  const { notifications: pending } = await LocalNotifications.getPending();
  if (pending.length) await LocalNotifications.cancel({ notifications: pending.map((n) => ({ id: n.id })) });
  if (notes.length) {
    await LocalNotifications.schedule({
      notifications: notes.map((r) => ({
        id: r.id,
        title: r.title,
        body: r.body,
        channelId: CHANNEL,
        schedule: { at: new Date(r.at), allowWhileIdle: true },
        extra: { date: r.date, blockKey: r.blockKey }
      }))
    });
  }
  return plan.filter((r) => r.alarm).length + notes.length;
}

/**
 * Reminders for tasks with times (RT-55): 5 minutes before and at the start,
 * at the start only, or none. Done tasks and quiet hours get none.
 * @param {import('data/model').Item[]} tasks
 * @param {Date} now
 * @param {{ quiet?: import('data/model').QuietHours | null }} [options]
 * @returns {Reminder[]}
 */
export function planTaskReminders(tasks, now, { quiet = null } = {}) {
  /** @type {Reminder[]} */
  const out = [];
  for (const t of tasks) {
    if (t.kind !== 'task' || t.done || t.deleted || !isTimedTask(t) || t.remind === 'none') continue;
    const [y, m, d] = /** @type {string} */ (t.startDate).split('-').map(Number);
    const [h, mi] = /** @type {string} */ (t.startTime).split(':').map(Number);
    const start = new Date(y, m - 1, d, h, mi).getTime();
    const body = `${taskWhen(t)} · ${categoryInfo(t.category).label} · Task`;
    const add = (/** @type {string} */ kind, /** @type {number} */ at, /** @type {string} */ title) => {
      const when = new Date(at);
      if (at <= now.getTime() || inQuietHours(when.getHours() * 60 + when.getMinutes(), quiet)) return;
      out.push({ id: reminderId(`task|${t.id}|${kind}`), at, title, body, date: /** @type {string} */ (t.startDate), blockKey: '' });
    };
    if (t.remind !== 'start') add('before', start - DEFAULT_REMIND_BEFORE * 60000, `${t.text} in 5 minutes`);
    add('start', start, `${t.text} starts now`);
  }
  return out.sort((a, b) => a.at - b.at);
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

// ---- History of what fired (RT-71) ----

/** Where this device keeps what it scheduled last, to tell later what fired. */
export const SCHEDULED_KEY = 'routine:scheduledReminders';

/** Block reminder, alarm, or task reminder (tasks have no block). @param {Reminder} r */
const kindOf = (r) => (r.alarm ? 'alarm' : r.blockKey ? 'reminder' : 'task');

/** @param {Reminder[]} list */
export function rememberScheduled(list) {
  try {
    localStorage.setItem(SCHEDULED_KEY, JSON.stringify(list.map(({ id, at, title, body, date, blockKey, alarm }) =>
      ({ id, at, title, body, date, blockKey, alarm: Boolean(alarm) }))));
  } catch (e) {
    console.error('Reminders', e);
  }
}

/**
 * Save the reminders scheduled last time whose time has passed: they fired,
 * as nothing took them back before then. The rest stay remembered.
 * @param {import('data/store').Store} store
 * @param {Date} now
 * @returns {Promise<number>} how many were recorded
 */
export async function recordFired(store, now) {
  /** @type {Reminder[]} */
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem(SCHEDULED_KEY) || '[]');
  } catch {
    list = [];
  }
  const fired = list.filter((r) => r.at <= now.getTime());
  for (const r of fired) {
    const d = new Date(r.at);
    await store.saveNotification({
      id: `n_${r.id}_${r.at}`, updatedAt: Date.now(), deleted: false,
      date: dateKey(d), at: r.at, kind: kindOf(r), title: r.title, body: r.body, read: false
    });
  }
  if (fired.length) rememberScheduled(list.filter((r) => r.at > now.getTime()));
  return fired.length;
}

// ---- Which devices remind (RT-32) ----

/** Where reminders come: phone and laptop, phone only, or laptop only. */
export const REMIND_ON = /** @type {const} */ (['both', 'phone', 'laptop']);

/**
 * Whether this device reminds.
 * @param {{ remindOn?: string } | null | undefined} settings
 * @param {boolean} phone  true on the phone app, false in a browser
 */
export function remindsOn(settings, phone) {
  const on = (settings && settings.remindOn) || 'both';
  return on === 'both' || on === (phone ? 'phone' : 'laptop');
}

// ---- Laptop reminders (RT-31) ----
// The web app shows reminders while it is open or installed and running; it
// checks every half minute. With the browser closed nothing comes: that would
// need a push server (Firebase Cloud Messaging and Cloud Functions, Blaze plan).

/** What the browser allows: 'granted', 'denied', 'default', or 'unsupported'. */
export function laptopPermission() {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

/** Asks the browser once; returns the answer. */
export async function allowLaptopReminders() {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.requestPermission();
}

const SHOWN_KEY = 'routine:shownReminders';

/**
 * Shows the reminders that fell due since the last check (at most two minutes
 * back), each once. Returns how many it showed.
 * @param {import('data/store').Store} store
 * @param {Date} now
 */
export async function checkLaptopReminders(store, now = new Date()) {
  if (Capacitor.isNativePlatform() || laptopPermission() !== 'granted') return 0;
  const today = dateKey(dayOf(now));
  const [versions, logs, settings, dayPlans, dated] = await Promise.all([
    store.listSchedules(), store.listBlockLogs(today, today), store.getSettings(), store.listDayPlans(today, today),
    store.listDatedItems(today, today)
  ]);
  if (!remindsOn(settings, false)) return 0;
  const quiet = settings && settings.quietHours;
  const from = now.getTime() - 2 * 60000;
  const since = new Date(from);
  const due = planReminders(versions, since, { days: 1, marked: new Set(logs.map((l) => l.id)), quiet, plans: plansByDate(dayPlans) })
    .concat(planTaskReminders(dated, since, { quiet }))
    .filter((r) => r.at > from && r.at <= now.getTime());
  let shown = [];
  try {
    shown = JSON.parse(localStorage.getItem(SHOWN_KEY) || '[]');
  } catch {
    shown = [];
  }
  const fresh = due.filter((r) => !shown.includes(`${r.id}@${r.at}`));
  for (const r of fresh) await showNotice(r.title, r.body);
  const keep = shown.concat(fresh.map((r) => `${r.id}@${r.at}`)).slice(-200);
  localStorage.setItem(SHOWN_KEY, JSON.stringify(keep));
  return fresh.length;
}

/** Through the service worker when there is one, so it works in the installed app. */
async function showNotice(title, body) {
  const reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
  if (reg) await reg.showNotification(title, { body, icon: '/icon-192.png', tag: `${title}|${body}` });
  else new Notification(title, { body, icon: '/icon-192.png' }); // eslint-disable-line no-new
}
