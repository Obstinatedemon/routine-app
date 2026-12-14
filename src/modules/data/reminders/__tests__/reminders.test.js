import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import {
  planReminders, reminderId, syncReminders, reminderState, enableReminders, allowExactReminders, allowFullScreenAlarms,
  onReminderTap, PLAN_DAYS, recordFired, rememberScheduled
} from 'data/reminders';
import { createLocalStore } from 'data/store';

jest.mock('@capacitor/core', () => {
  const alarms = {
    schedule: jest.fn(() => Promise.resolve()),
    checkFullScreen: jest.fn(() => Promise.resolve({ fullScreen: 'granted' })),
    openFullScreenSettings: jest.fn(() => Promise.resolve())
  };
  return { Capacitor: { isNativePlatform: jest.fn(() => true) }, registerPlugin: jest.fn(() => alarms) };
});
jest.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    checkPermissions: jest.fn(),
    requestPermissions: jest.fn(),
    checkExactNotificationSetting: jest.fn(),
    changeExactNotificationSetting: jest.fn(),
    createChannel: jest.fn(() => Promise.resolve()),
    getPending: jest.fn(),
    cancel: jest.fn(() => Promise.resolve()),
    schedule: jest.fn(() => Promise.resolve()),
    addListener: jest.fn()
  }
}));

// The BlockAlarms plugin object data/reminders got when it loaded.
const mockAlarms = registerPlugin.mock.results[0].value;

const gym = { id: 'g', key: 'gym', title: 'Gym', start: '08:30', end: '10:30', days: [1, 2, 3, 4, 5, 6], category: 'gym' };
const run = { id: 'r', key: 'run', title: 'Run', start: '17:00', end: '18:00', days: [1], category: 'run', remindBefore: 60 };
const version = (id, effectiveFrom, blocks) => ({ id, updatedAt: 1, deleted: false, effectiveFrom, dayDetails: {}, blocks });
const at = (y, m, d, h, min) => new Date(y, m, d, h, min).getTime();
// Monday 14 Dec 2026, 8:00 AM
const now = new Date(2026, 11, 14, 8, 0);

describe('planReminders', () => {
  it('reminds 5 minutes before and at the start by default, with the time and category', () => {
    const plan = planReminders([version('v', '2026-12-01', [gym])], now, { days: 1 });
    expect(plan.map((r) => [r.at, r.title, r.body])).toEqual([
      [at(2026, 11, 14, 8, 25), 'Gym in 5 minutes', '8:30 AM–10:30 AM · Gym'],
      [at(2026, 11, 14, 8, 30), 'Gym starts now', '8:30 AM–10:30 AM · Gym']
    ]);
    expect(plan[0]).toMatchObject({ date: '2026-12-14', blockKey: 'gym' });
  });

  it('uses the block’s own lead time, or only the start', () => {
    const quiet = { ...gym, remindBefore: 0 };
    const titles = planReminders([version('v', '2026-12-01', [quiet, run])], now, { days: 1 }).map((r) => r.title);
    expect(titles).toEqual(['Gym starts now', 'Run in 1 hour', 'Run starts now']);
    // RT-54: a block swapped for one day reminds at its new time.
    const swapped = planReminders([version('v', '2026-12-01', [gym])], now, {
      days: 1, plans: new Map([['2026-12-14', { id: 'day_2026-12-14', deleted: false, updatedAt: 1, date: '2026-12-14', times: { gym: { start: '19:00', end: '20:00' } } }]])
    });
    expect(swapped.map((r) => r.at)).toEqual([at(2026, 11, 14, 18, 55), at(2026, 11, 14, 19, 0)]);
    const ten = planReminders([version('v', '2026-12-01', [{ ...gym, remindBefore: 10 }])], now, { days: 1 });
    expect(ten[0]).toMatchObject({ title: 'Gym in 10 minutes', at: at(2026, 11, 14, 8, 20) });
  });

  it('gives none for a block with reminders switched off', () => {
    const plan = planReminders([version('v', '2026-12-01', [{ ...gym, remind: false }, run])], now, { days: 1 });
    expect(plan.map((r) => r.title)).toEqual(['Run in 1 hour', 'Run starts now']);
  });

  it('drops every reminder inside quiet hours, across midnight too', () => {
    const late = { id: 'l', key: 'late', title: 'Wind down', start: '22:05', end: '22:30', days: [1], category: 'sleep' };
    const early = { id: 'e', key: 'early', title: 'Wake', start: '07:00', end: '07:30', days: [2], category: 'sleep' };
    const v = [version('v', '2026-12-01', [late, early])];
    const quiet = { on: true, from: '22:00', to: '07:00' };
    // 22:00 and 22:05 are quiet; 06:55 is quiet; 07:00 (the end) is not.
    expect(planReminders(v, now, { days: 2, quiet }).map((r) => r.title)).toEqual(['Wake starts now']);
    expect(planReminders(v, now, { days: 2, quiet: { ...quiet, on: false } })).toHaveLength(4);
  });

  it('rings an alarm at the start instead of notifications, even in quiet hours', () => {
    const wake = { id: 'w', key: 'wake', title: 'Wake up', start: '06:00', end: '06:15', days: [2], category: 'sleep', alarm: true, remindBefore: 10 };
    const quiet = { on: true, from: '22:00', to: '07:00' };
    const plan = planReminders([version('v', '2026-12-01', [wake])], now, { days: 2, quiet });
    expect(plan).toEqual([expect.objectContaining({ at: at(2026, 11, 15, 6, 0), title: 'Wake up', alarm: true, blockKey: 'wake' })]);
    expect(planReminders([version('v', '2026-12-01', [{ ...wake, remind: false }])], now, { days: 2 })).toEqual([]);
  });

  it('skips reminders already in the past', () => {
    const plan = planReminders([version('v', '2026-12-01', [gym])], new Date(2026, 11, 14, 8, 27), { days: 1 });
    expect(plan.map((r) => r.title)).toEqual(['Gym starts now']);
  });

  it('plans a week ahead by default, on the block’s days only', () => {
    const plan = planReminders([version('v', '2026-12-01', [gym])], now);
    expect(PLAN_DAYS).toBe(7);
    // Mon 14 to Sun 20: gym on Mon–Sat = 6 days, 2 reminders each.
    expect(plan).toHaveLength(12);
    expect(new Set(plan.map((r) => r.date))).toEqual(new Set(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']));
    expect(plan.map((r) => r.at)).toEqual([...plan.map((r) => r.at)].sort((a, b) => a - b));
  });

  it('follows planned changes and repeat dates', () => {
    const later = version('v2', '2026-12-16', [{ ...gym, start: '07:00', end: '08:00' }]);
    const ended = { ...run, endDate: '2026-12-13' };
    const plan = planReminders([version('v1', '2026-12-01', [gym, ended]), later], now, { days: 3 });
    expect(plan.filter((r) => r.title === 'Gym starts now').map((r) => new Date(r.at).getHours()))
      .toEqual([8, 8, 7]);
    expect(plan.some((r) => r.blockKey === 'run')).toBe(false);
  });

  it('gives no reminders for blocks already done or skipped that day', () => {
    const plan = planReminders([version('v', '2026-12-01', [gym])], now, { days: 2, marked: new Set(['2026-12-14_gym']) });
    expect(plan.map((r) => r.date)).toEqual(['2026-12-15', '2026-12-15']);
  });

  it('keeps ids stable between plans and different for each reminder', () => {
    const a = planReminders([version('v', '2026-12-01', [gym, run])], now);
    const b = planReminders([version('v', '2026-12-01', [gym, run])], new Date(2026, 11, 14, 7, 0));
    expect(a.map((r) => r.id)).toEqual(b.map((r) => r.id));
    expect(new Set(a.map((r) => r.id)).size).toBe(a.length);
    for (const r of a) expect(r.id).toBeGreaterThan(0);
    for (const r of a) expect(r.id).toBeLessThan(2 ** 31);
    expect(reminderId('x')).toBe(reminderId('x'));
  });

  it('gives nothing before the first timetable', () => {
    expect(planReminders([version('v', '2027-01-01', [gym])], now, { days: 3 })).toEqual([]);
  });
});

describe('syncReminders and permissions', () => {
  let store;
  beforeEach(async () => {
    jest.clearAllMocks();
    Capacitor.isNativePlatform.mockReturnValue(true);
    localStorage.clear();
    store = createLocalStore('test');
    await store.saveSchedule(version('v', '2026-12-01', [gym]));
    LocalNotifications.getPending.mockResolvedValue({ notifications: [{ id: 1 }, { id: 2 }] });
  });

  it('replaces every pending reminder with a fresh plan, exact even when idle', async () => {
    LocalNotifications.checkPermissions.mockResolvedValue({ display: 'granted' });
    expect(await syncReminders(store, now)).toBe(12);
    expect(LocalNotifications.cancel).toHaveBeenCalledWith({ notifications: [{ id: 1 }, { id: 2 }] });
    const sent = LocalNotifications.schedule.mock.calls[0][0].notifications;
    expect(sent).toHaveLength(12);
    expect(sent[0]).toMatchObject({ title: 'Gym in 5 minutes', channelId: 'blocks',
      schedule: { at: new Date(at(2026, 11, 14, 8, 25)), allowWhileIdle: true }, extra: { date: '2026-12-14', blockKey: 'gym' } });
    expect(LocalNotifications.createChannel).toHaveBeenCalledWith(expect.objectContaining({ id: 'blocks', importance: 4 }));
  });

  it('records what fired since the last sync, once, and only what was still scheduled (RT-71)', async () => {
    LocalNotifications.checkPermissions.mockResolvedValue({ display: 'granted' });
    await syncReminders(store, now); // 8:00: schedules Gym 8:25 and 8:30, and later days
    const later = new Date(2026, 11, 14, 8, 27);
    await syncReminders(store, later);
    let fired = await store.listNotifications('2026-12-14', '2026-12-14');
    expect(fired.map((n) => [n.title, n.kind, n.read, n.at])).toEqual([['Gym in 5 minutes', 'reminder', false, at(2026, 11, 14, 8, 25)]]);

    // Marked done at 8:28: the 8:30 reminder is taken back before it fires, so it never shows.
    await store.setBlockStatus('2026-12-14', 'gym', 'done');
    await syncReminders(store, new Date(2026, 11, 14, 8, 28));
    await syncReminders(store, new Date(2026, 11, 14, 9, 0));
    fired = await store.listNotifications('2026-12-14', '2026-12-14');
    expect(fired.map((n) => n.title)).toEqual(['Gym in 5 minutes']);
  });

  it('tells alarms and task reminders apart in the history (RT-71)', async () => {
    rememberScheduled([
      { id: 1, at: at(2026, 11, 14, 7, 0), title: 'Wake up', body: '', date: '2026-12-14', blockKey: 'wake', alarm: true },
      { id: 2, at: at(2026, 11, 14, 7, 30), title: 'Call starts now', body: '', date: '2026-12-14', blockKey: '' },
      { id: 3, at: at(2026, 11, 14, 9, 0), title: 'Later', body: '', date: '2026-12-14', blockKey: 'x' }
    ]);
    expect(await recordFired(store, now)).toBe(2);
    const kinds = (await store.listNotifications('2026-12-14', '2026-12-14')).map((n) => [n.title, n.kind]).sort();
    expect(kinds).toEqual([['Call starts now', 'task'], ['Wake up', 'alarm']]);
    expect(await recordFired(store, now)).toBe(0); // recorded once
    expect(await recordFired(store, new Date(2026, 11, 14, 9, 30))).toBe(1);
  });

  it('leaves out blocks already marked', async () => {
    LocalNotifications.checkPermissions.mockResolvedValue({ display: 'granted' });
    await store.setBlockStatus('2026-12-14', 'gym', 'done');
    expect(await syncReminders(store, now)).toBe(10);
  });

  it('follows the quiet hours saved in settings', async () => {
    LocalNotifications.checkPermissions.mockResolvedValue({ display: 'granted' });
    await store.saveSettings({ id: 's', deleted: false, updatedAt: 0, quietHours: { on: true, from: '08:28', to: '09:00' } });
    // Only the 8:25 "in 5 minutes" of each day is left; the 8:30 start is quiet.
    expect(await syncReminders(store, now)).toBe(6);
  });

  it('hands alarms to the alarm plugin and the rest to notifications', async () => {
    LocalNotifications.checkPermissions.mockResolvedValue({ display: 'granted' });
    await store.saveSchedule(version('v', '2026-12-01', [gym, { ...run, alarm: true }]));
    expect(await syncReminders(store, now)).toBe(13); // 12 gym notifications + 1 Run alarm (Mondays)
    expect(LocalNotifications.schedule.mock.calls[0][0].notifications).toHaveLength(12);
    expect(mockAlarms.schedule).toHaveBeenCalledWith({
      alarms: [{ id: expect.any(Number), at: at(2026, 11, 14, 17, 0), title: 'Run', body: '5:00 PM–6:00 PM · Running' }]
    });
  });

  it('still tells the alarm plugin when no alarms are left, so it takes old ones back', async () => {
    LocalNotifications.checkPermissions.mockResolvedValue({ display: 'granted' });
    await syncReminders(store, now);
    expect(mockAlarms.schedule).toHaveBeenCalledWith({ alarms: [] });
  });

  it('never schedules, and so never prompts, before the user turned reminders on', async () => {
    LocalNotifications.checkPermissions.mockResolvedValue({ display: 'prompt' });
    expect(await syncReminders(store, now)).toBe(0);
    expect(LocalNotifications.schedule).not.toHaveBeenCalled();
    expect(LocalNotifications.requestPermissions).not.toHaveBeenCalled();
  });

  it('does nothing on the web', async () => {
    Capacitor.isNativePlatform.mockReturnValue(false);
    expect(await syncReminders(store, now)).toBe(0);
    expect(await reminderState()).toBe('unsupported');
    expect(LocalNotifications.checkPermissions).not.toHaveBeenCalled();
    const stop = onReminderTap(() => {});
    stop();
    expect(LocalNotifications.addListener).not.toHaveBeenCalled();
  });

  it('asks about full-screen alarms only once a block rings as an alarm', async () => {
    LocalNotifications.checkPermissions.mockResolvedValue({ display: 'granted' });
    LocalNotifications.checkExactNotificationSetting.mockResolvedValue({ exact_alarm: 'granted' });
    mockAlarms.checkFullScreen.mockResolvedValue({ fullScreen: 'denied' });
    expect(await reminderState(store)).toBe('on');
    expect(mockAlarms.checkFullScreen).not.toHaveBeenCalled();
    await store.saveSchedule(version('v', '2026-12-01', [{ ...gym, alarm: true }]));
    expect(await reminderState(store)).toBe('fullscreen');
    expect(await allowFullScreenAlarms(store)).toBe('fullscreen');
    expect(mockAlarms.openFullScreenSettings).toHaveBeenCalledTimes(1);
    mockAlarms.checkFullScreen.mockResolvedValue({ fullScreen: 'granted' });
    expect(await reminderState(store)).toBe('on');
  });

  it('reports where permissions stand', async () => {
    const state = async (display, exact) => {
      LocalNotifications.checkPermissions.mockResolvedValue({ display });
      LocalNotifications.checkExactNotificationSetting.mockResolvedValue({ exact_alarm: exact });
      return reminderState();
    };
    expect(await state('prompt', 'denied')).toBe('prompt');
    expect(await state('prompt-with-rationale', 'denied')).toBe('prompt');
    expect(await state('denied', 'granted')).toBe('denied');
    expect(await state('granted', 'denied')).toBe('inexact');
    expect(await state('granted', 'granted')).toBe('on');
  });

  it('asks for permission or opens the exact-timing setting only when told to', async () => {
    LocalNotifications.checkPermissions.mockResolvedValue({ display: 'granted' });
    LocalNotifications.checkExactNotificationSetting.mockResolvedValue({ exact_alarm: 'granted' });
    expect(await enableReminders()).toBe('on');
    expect(LocalNotifications.requestPermissions).toHaveBeenCalledTimes(1);
    expect(await allowExactReminders()).toBe('on');
    expect(LocalNotifications.changeExactNotificationSetting).toHaveBeenCalledTimes(1);
  });

  it('calls back when a reminder is tapped, and stops listening', async () => {
    const remove = jest.fn();
    LocalNotifications.addListener.mockReturnValue(Promise.resolve({ remove }));
    const cb = jest.fn();
    const stop = onReminderTap(cb);
    expect(LocalNotifications.addListener.mock.calls[0][0]).toBe('localNotificationActionPerformed');
    LocalNotifications.addListener.mock.calls[0][1]({ actionId: 'tap' });
    expect(cb).toHaveBeenCalled();
    stop();
    await Promise.resolve();
    expect(remove).toHaveBeenCalled();
  });
});

describe('planReminders with a later day start (RT-75)', () => {
  const { setDayStart } = require('data/model');
  afterEach(() => setDayStart(null));
  const late = { id: 's', key: 'study', title: 'Late study', start: '01:00', end: '02:00', days: [1], category: 'learning' };

  it('reminds for yesterday’s 1 AM block after midnight, on yesterday’s date', () => {
    setDayStart('04:00');
    const now = new Date(2026, 11, 15, 0, 30); // Tuesday 12:30 AM, still Monday
    const plan = planReminders([version('v', '2026-12-01', [late])], now, { days: 1 });
    expect(plan.map((r) => [r.date, r.title, new Date(r.at).getHours(), new Date(r.at).getMinutes()])).toEqual([
      ['2026-12-14', 'Late study in 5 minutes', 0, 55],
      ['2026-12-14', 'Late study starts now', 1, 0]
    ]);
  });

  it('at midnight, the same moment has no Monday block left', () => {
    const now = new Date(2026, 11, 15, 0, 30);
    expect(planReminders([version('v', '2026-12-01', [late])], now, { days: 1 })).toEqual([]);
  });
});

describe('which devices remind (RT-32) and laptop reminders (RT-31)', () => {
  const { remindsOn, checkLaptopReminders, laptopPermission, allowLaptopReminders } = require('data/reminders');
  let store;
  let shown;
  beforeEach(async () => {
    jest.clearAllMocks();
    localStorage.clear();
    store = createLocalStore('laptop');
    await store.saveSchedule(version('v', '2026-12-01', [gym]));
    shown = [];
    global.Notification = Object.assign(jest.fn((title, o) => shown.push([title, o.body])), { permission: 'granted', requestPermission: jest.fn(async () => 'granted') });
    Capacitor.isNativePlatform.mockReturnValue(false);
  });
  afterEach(() => { delete global.Notification; });

  it('reminds on the devices chosen', () => {
    expect([remindsOn(null, true), remindsOn(null, false)]).toEqual([true, true]);
    expect([remindsOn({ remindOn: 'phone' }, true), remindsOn({ remindOn: 'phone' }, false)]).toEqual([true, false]);
    expect([remindsOn({ remindOn: 'laptop' }, true), remindsOn({ remindOn: 'laptop' }, false)]).toEqual([false, true]);
  });

  it('the phone plans nothing, and takes back what it had, when only the laptop reminds', async () => {
    Capacitor.isNativePlatform.mockReturnValue(true);
    LocalNotifications.checkPermissions.mockResolvedValue({ display: 'granted' });
    LocalNotifications.getPending.mockResolvedValue({ notifications: [{ id: 1 }] });
    await store.saveSettings({ id: 's', updatedAt: 1, deleted: false, remindOn: 'laptop' });
    expect(await syncReminders(store, now)).toBe(0);
    expect(LocalNotifications.cancel).toHaveBeenCalledWith({ notifications: [{ id: 1 }] });
    expect(LocalNotifications.schedule).not.toHaveBeenCalled();
  });

  it('shows a reminder that fell due on the laptop, once', async () => {
    const t = new Date(2026, 11, 14, 8, 25, 30); // Gym in 5 minutes was due at 8:25
    expect(await checkLaptopReminders(store, t)).toBe(1);
    expect(shown).toEqual([['Gym in 5 minutes', '8:30 AM–10:30 AM · Gym']]);
    expect(await checkLaptopReminders(store, new Date(2026, 11, 14, 8, 26))).toBe(0); // not twice
    expect(await checkLaptopReminders(store, new Date(2026, 11, 14, 8, 30, 10))).toBe(1);
    expect(shown[1][0]).toBe('Gym starts now');
  });

  it('shows nothing without permission, on the phone, or when only the phone reminds', async () => {
    const t = new Date(2026, 11, 14, 8, 25, 30);
    Notification.permission = 'denied';
    expect(await checkLaptopReminders(store, t)).toBe(0);
    Notification.permission = 'granted';
    Capacitor.isNativePlatform.mockReturnValue(true);
    expect(await checkLaptopReminders(store, t)).toBe(0);
    Capacitor.isNativePlatform.mockReturnValue(false);
    await store.saveSettings({ id: 's', updatedAt: 1, deleted: false, remindOn: 'phone' });
    expect(await checkLaptopReminders(store, t)).toBe(0);
    expect(shown).toEqual([]);
  });

  it('shows through the service worker when there is one, and asks the browser for permission', async () => {
    const showNotification = jest.fn();
    Object.defineProperty(navigator, 'serviceWorker', { value: { getRegistration: async () => ({ showNotification }) }, configurable: true });
    await checkLaptopReminders(store, new Date(2026, 11, 14, 8, 25, 30));
    expect(showNotification).toHaveBeenCalledWith('Gym in 5 minutes', expect.objectContaining({ icon: '/icon-192.png' }));
    delete navigator.serviceWorker;
    expect(laptopPermission()).toBe('granted');
    expect(await allowLaptopReminders()).toBe('granted');
    delete global.Notification;
    expect(laptopPermission()).toBe('unsupported');
    expect(await allowLaptopReminders()).toBe('unsupported');
  });
});
