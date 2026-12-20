import { createElement } from 'lwc';
import Shell from 'app/shell';
import { getStore } from 'data/store';
import { SEED } from 'data/seed';
import { ensureBlockIds } from 'data/model';
import { applyChange } from 'data/model';
import { watchUser } from 'data/auth';
import { checkLaptopReminders, onReminderTap, syncReminders } from 'data/reminders';
import { syncPhoneMeetings } from 'data/meetings';
import { syncLinkMeetings } from 'data/calendarLinks';
import { LINK_REFRESH_MS } from 'app/shell';

jest.mock('data/calendarLinks', () => ({ ...jest.requireActual('data/calendarLinks'), syncLinkMeetings: jest.fn(() => Promise.resolve(0)) }));

jest.mock('data/meetings', () => ({
  syncPhoneMeetings: jest.fn(() => Promise.resolve(0)),
  meetingRows: jest.fn(() => []),
  setPlacement: jest.fn(() => Promise.resolve()),
  upcomingMeetingDays: jest.fn(() => []),
  UPCOMING_DAYS: 7
}));

jest.mock('data/firebase', () => ({ firebaseApp: jest.fn() }));
jest.mock('firebase/ai', () => ({ getAI: jest.fn(), getGenerativeModel: jest.fn(), GoogleAIBackend: jest.fn() }));
jest.mock('data/auth', () => ({ watchUser: jest.fn(), signOut: jest.fn(), signIn: jest.fn(), canSignIn: () => true }));
jest.mock('data/reminders', () => ({
  syncReminders: jest.fn(() => Promise.resolve(0)),
  checkLaptopReminders: jest.fn(() => Promise.resolve(0)),
  laptopPermission: jest.fn(() => 'unsupported'),
  allowLaptopReminders: jest.fn(),
  remindersSupported: jest.fn(() => false),
  onReminderTap: jest.fn(() => () => {}),
  reminderState: jest.fn(() => Promise.resolve('unsupported')),
  enableReminders: jest.fn(),
  allowExactReminders: jest.fn(),
  REMIND_OPTIONS: [],
  DEFAULT_REMIND_BEFORE: 5
}));

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
/** Opens the You tab, then one of its rows (RT-105). */
async function fromYou(el, id) {
  $(el, '.tabs [data-id="you"]').click();
  await flush();
  $(el, 'app-you').shadowRoot.querySelector(`[data-id="${id}"]`).click();
  await flush();
}

beforeEach(() => {
  localStorage.clear();
  // Past the one-time profile step (RT-93), unless a test asks for it.
  getStore().saveSettings({ id: 'asked', updatedAt: 0, deleted: false, profileAsked: true });
  // An account that already has a timetable; new ones start empty (RT-47).
  getStore().saveSchedule(ensureBlockIds({ ...SEED }));
  jest.clearAllMocks();
  watchUser.mockImplementation((cb) => {
    cb({ uid: 'u1', name: 'Me', email: 'me@example.com' });
    return () => {};
  });
  jest.useFakeTimers({ now: new Date(2026, 11, 14, 9, 0) });
});

afterEach(() => {
  jest.useRealTimers();
  document.body.replaceChildren();
});

async function mount() {
  const el = createElement('app-shell', { is: Shell });
  document.body.appendChild(el);
  await flush();
  return el;
}

describe('app-shell: reminders', () => {
  it('plans reminders once the timetable loads, after a short pause', async () => {
    await mount();
    expect(syncReminders).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1500);
    expect(syncReminders).toHaveBeenCalledTimes(1);
    expect(syncReminders.mock.calls[0][0]).toBe(getStore());
  });

  it('plans again after a timetable change and after a block is marked, once per burst', async () => {
    await mount();
    jest.advanceTimersByTime(1500);
    const store = getStore();
    const [v] = await store.listSchedules();
    for (const x of applyChange([v], '2026-12-14', { type: 'remove', id: v.blocks[0].id })) await store.saveSchedule(x);
    await store.setBlockStatus('2026-12-14', 'gym', 'done');
    await flush();
    jest.advanceTimersByTime(1500);
    expect(syncReminders).toHaveBeenCalledTimes(2);
  });

  it('shows the reminder card on Today, and plans at once when reminders are turned on', async () => {
    const el = await mount();
    jest.advanceTimersByTime(1500);
    const card = $(el, 'app-reminder-card');
    expect(card).not.toBeNull();
    card.dispatchEvent(new CustomEvent('change', { detail: { state: 'on' } }));
    jest.advanceTimersByTime(0);
    expect(syncReminders).toHaveBeenCalledTimes(2);
  });

  it('opens Today when a reminder is tapped', async () => {
    const el = await mount();
    $(el, '.tabs [data-id="tasks"]').click();
    await flush();
    expect($(el, 'app-task-lists')).not.toBeNull();
    onReminderTap.mock.calls[0][0]();
    await flush();
    expect($(el, 'app-today')).not.toBeNull();
  });

  it('plans again when the app comes back to the front', async () => {
    await mount();
    jest.advanceTimersByTime(1500);
    document.dispatchEvent(new Event('visibilitychange'));
    jest.advanceTimersByTime(1500);
    expect(syncReminders).toHaveBeenCalledTimes(2);
  });

  it('opens Settings from You, and plans again when quiet hours change', async () => {
    const el = await mount();
    jest.advanceTimersByTime(1500);
    await fromYou(el, 'settings');
    expect($(el, 'h1').textContent).toBe('Settings');
    expect($(el, 'app-settings')).not.toBeNull();
    await getStore().saveSettings({ id: 's', deleted: false, updatedAt: 0, quietHours: { on: true, from: '22:00', to: '07:00' } });
    jest.advanceTimersByTime(1500);
    expect(syncReminders).toHaveBeenCalledTimes(2);
  });

  it('shows a bell with the unread count on Today, which opens Notifications (RT-71)', async () => {
    const el = await mount();
    expect($(el, '.bell').getAttribute('aria-label')).toBe('Notifications');
    expect($(el, '.badge')).toBeNull();
    await getStore().saveNotification({ id: 'n0', updatedAt: 1, deleted: false, date: '2026-12-14', at: 1, kind: 'reminder', title: 'Seen', body: '', read: true });
    await flush();
    expect($(el, '.badge')).toBeNull(); // read ones don't count
    await getStore().saveNotification({ id: 'n1', updatedAt: 1, deleted: false, date: '2026-12-14', at: 1, kind: 'reminder', title: 'Gym', body: '', read: false });
    await flush();
    expect($(el, '.badge').textContent).toBe('1');
    expect($(el, '.bell').getAttribute('aria-label')).toBe('Notifications, 1 unread');
    $(el, '.bell').click();
    await flush();
    expect($(el, 'h1').textContent).toBe('Notifications');
    expect($(el, 'app-notifications')).not.toBeNull();
    expect($(el, '.bell')).toBeNull();
  });

  it('has no Goals screen any more (RT-105)', async () => {
    const el = await mount();
    $(el, '.tabs [data-id="you"]').click();
    await flush();
    expect($(el, 'app-you').shadowRoot.querySelector('[data-id="goals"]')).toBeNull();
    expect($(el, '.tabs [data-id="goals"]')).toBeNull();
  });

  it('opens History from You, a tapped day with its date as title, and goes back (RT-16)', async () => {
    const el = await mount();
    await fromYou(el, 'history');
    expect($(el, 'h1').textContent).toBe('History');
    $(el, 'app-history').dispatchEvent(new CustomEvent('openday', { detail: { date: '2026-12-11' } }));
    await flush();
    expect($(el, 'h1').textContent).toBe('Friday, 11 December'); // same style as the date line on other screens
    expect($(el, 'app-day-list').date).toBe('2026-12-11');
    $(el, 'app-day-list').dispatchEvent(new CustomEvent('close'));
    await flush();
    expect($(el, 'h1').textContent).toBe('History');
  });
});

describe('laptop reminders (RT-31)', () => {
  it('checks every half minute while signed in', async () => {
    await mount();
    checkLaptopReminders.mockClear();
    jest.advanceTimersByTime(29000);
    expect(checkLaptopReminders).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1000); // 9:00:30
    expect(checkLaptopReminders).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(30000);
    expect(checkLaptopReminders).toHaveBeenCalledTimes(2);
  });
});

describe('meetings from the phone calendars (RT-35)', () => {
  it('reads them on start and again when settings change', async () => {
    await mount();
    jest.advanceTimersByTime(0);
    expect(syncPhoneMeetings).toHaveBeenCalledTimes(1);
    await getStore().saveSettings({ id: 'asked', updatedAt: 5, deleted: false, profileAsked: true, phoneCalendars: ['1'] });
    jest.advanceTimersByTime(2000);
    expect(syncPhoneMeetings).toHaveBeenCalledTimes(2);
  });
});

describe('meetings from calendar links (RT-117)', () => {
  it('reads them on start, every 15 minutes while the app is in front, and stops when it closes', async () => {
    const el = await mount();
    jest.advanceTimersByTime(0);
    expect(LINK_REFRESH_MS).toBe(15 * 60 * 1000);
    expect(syncLinkMeetings).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(LINK_REFRESH_MS + 1); // the sync it queues runs a moment later
    expect(syncLinkMeetings).toHaveBeenCalledTimes(2);
    const visible = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    jest.advanceTimersByTime(LINK_REFRESH_MS + 1);
    expect(syncLinkMeetings).toHaveBeenCalledTimes(2);
    visible.mockRestore();
    el.remove();
    jest.advanceTimersByTime(LINK_REFRESH_MS * 2);
    expect(syncLinkMeetings).toHaveBeenCalledTimes(2);
  });
});
