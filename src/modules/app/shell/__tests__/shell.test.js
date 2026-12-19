import { createElement } from 'lwc';
import Shell from 'app/shell';
import { getStore } from 'data/store';
import { SEED } from 'data/seed';
import { ensureBlockIds } from 'data/model';
import { editedVersion, upsertBlock } from 'data/model';
import { signOut, watchUser } from 'data/auth';

// Firebase stays out of unit tests: data/auth is faked, and the store stays local.
jest.mock('data/firebase', () => ({ firebaseApp: jest.fn() }));
jest.mock('firebase/ai', () => ({ getAI: jest.fn(), getGenerativeModel: jest.fn(), GoogleAIBackend: jest.fn() }));
jest.mock('data/auth', () => ({ watchUser: jest.fn(), signOut: jest.fn(), signIn: jest.fn(), canSignIn: () => true }));
const ME = { uid: 'u1', name: 'Me', email: 'me@example.com' };
// Android's Back button (RT-76): the test presses it through mockBack.
let mockBack;
jest.mock('data/device', () => ({
  onBackButton: (cb) => { mockBack = cb; return () => {}; },
  leaveApp: jest.fn()
}));
/** The callback the shell gave watchUser: call it to sign in or out. */
let setUser;

// Store calls and LWC re-renders all settle as microtasks.
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
// The block running now, inside app-today.
const nowTitle = (el) => $(el, 'app-today').shadowRoot.querySelector('.now .title').textContent;

beforeEach(() => {
  localStorage.clear();
  // Past the one-time profile step (RT-93), unless a test asks for it.
  getStore().saveSettings({ id: 'asked', updatedAt: 0, deleted: false, profileAsked: true });
  // An account that already has a timetable; new ones start empty (RT-47).
  getStore().saveSchedule(ensureBlockIds({ ...SEED }));
  watchUser.mockReset().mockImplementation((cb) => {
    setUser = cb;
    cb(ME);
    return () => {};
  });
  signOut.mockReset().mockResolvedValue();
  // Monday 14 Dec 2026, 9:00 AM: the gym block is on.
  jest.useFakeTimers({ now: new Date(2026, 11, 14, 9, 0) });
});

afterEach(() => {
  jest.useRealTimers();
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

/** Opens a bottom tab (RT-105). */
async function tab(el, id) {
  $(el, `.tabs [data-id="${id}"]`).click();
  await flush();
}
/** Opens the You tab, then one of its rows. */
async function fromYou(el, id) {
  await tab(el, 'you');
  $(el, 'app-you').shadowRoot.querySelector(`[data-id="${id}"]`).click();
  await flush();
}

async function mount() {
  const el = createElement('app-shell', { is: Shell });
  document.body.appendChild(el);
  await flush();
  return el;
}

describe('app-shell', () => {
  it('shows the stored timetable in Today', async () => {
    const el = await mount();
    expect(nowTitle(el)).toBe('Gym');
  });

  it('starts a new account with an empty timetable and a way to add blocks (RT-47)', async () => {
    localStorage.clear();
    getStore().saveSettings({ id: 'asked', updatedAt: 0, deleted: false, profileAsked: true });
    const el = await mount();
    const v = await getStore().getSchedule('2026-12-14');
    expect(v.blocks).toEqual([]);
    expect(v.effectiveFrom).toBe('2026-12-14');
    const today = $(el, 'app-today');
    today.shadowRoot.querySelector('.add-first').click();
    await flush();
    expect($(el, 'app-timetable')).not.toBeNull();
  });

  it('shows a saved timetable change in Today straight away', async () => {
    const el = await mount();
    const store = getStore();
    const v = await store.getSchedule('2026-12-14');
    const gym = v.blocks.find((b) => b.key === 'gym');
    await store.saveSchedule(editedVersion(v, upsertBlock(v.blocks, { ...gym, title: 'Weights' }), '2026-12-14'));
    await flush();
    expect(nowTitle(el)).toBe('Weights');
  });

  it('has bottom tabs instead of a side menu (RT-105)', async () => {
    const el = await mount();
    expect($(el, '.menu')).toBeNull();
    const tabs = [...el.shadowRoot.querySelectorAll('.tabs .tab')];
    expect(tabs.map((t) => t.textContent.trim())).toEqual(['Today', 'Calendar', 'Tasks', 'Assistant', 'You']);
    expect(tabs[0].getAttribute('aria-current')).toBe('page');
    expect($(el, '.back')).toBeNull();
  });

  it('shows the signed-in account on You, with its tab highlighted', async () => {
    const el = await mount();
    await tab(el, 'you');
    expect($(el, 'h1').textContent).toBe('You');
    expect($(el, 'app-you').user).toEqual(ME);
    expect($(el, '.tabs [data-id="you"]').getAttribute('aria-current')).toBe('page');
    expect($(el, '.tabs [data-id="today"]').getAttribute('aria-current')).toBeNull();
  });

  it('goes to the calendar from its tab, and back to Today', async () => {
    const el = await mount();
    await tab(el, 'timetable');
    expect($(el, 'h1').textContent).toBe('Calendar');
    expect($(el, 'app-timetable')).not.toBeNull();
    expect($(el, '[aria-label="Full day"]')).toBeNull();
    await tab(el, 'today');
    expect($(el, 'h1').textContent).toBe('Today');

    // The timetable's own "‹ Today" link also goes back.
    await tab(el, 'timetable');
    $(el, 'app-timetable').dispatchEvent(new CustomEvent('close'));
    await flush();
    expect($(el, 'app-today')).not.toBeNull();
  });

  it('opens Tasks from its tab, with today’s timetable, and goes back', async () => {
    const el = await mount();
    await tab(el, 'tasks');
    expect($(el, 'h1').textContent).toBe('Tasks');
    const tasks = $(el, 'app-task-lists');
    expect(tasks.schedule).toEqual(await getStore().getSchedule('2026-12-14'));
    tasks.dispatchEvent(new CustomEvent('close'));
    await flush();
    expect($(el, 'h1').textContent).toBe('Today');
  });

  it('opens Search from the top bar of any tab, hides the tabs, and goes back to that tab (RT-89)', async () => {
    const el = await mount();
    await tab(el, 'tasks');
    $(el, '.top .search').click();
    await flush();
    expect($(el, 'h1').textContent).toBe('Search');
    expect($(el, '.top .search')).toBeNull();
    expect($(el, '.tabs')).toBeNull();
    const search = $(el, 'app-search');
    expect(search.schedule).toEqual(await getStore().getSchedule('2026-12-14'));
    search.dispatchEvent(new CustomEvent('close'));
    await flush();
    expect($(el, 'h1').textContent).toBe('Tasks');
  });

  it('goes back with the back arrow to the tab a screen was opened from', async () => {
    const el = await mount();
    await fromYou(el, 'notifications');
    expect($(el, 'h1').textContent).toBe('Notifications');
    $(el, '.back').click();
    await flush();
    expect($(el, 'h1').textContent).toBe('You');
    expect($(el, '.tabs')).not.toBeNull();
  });

  it('opens Insights from You', async () => {
    const el = await mount();
    await fromYou(el, 'insights');
    expect($(el, 'h1').textContent).toBe('Insights');
    expect($(el, 'app-insights')).not.toBeNull();
  });

  it('names the screen in the browser tab (RT-29)', async () => {
    const el = await mount();
    expect(document.title).toBe('Today · Routine');
    await tab(el, 'tasks');
    expect(document.title).toBe('Tasks · Routine');
    setUser(null);
    await flush();
    expect(document.title).toBe('Routine');
  });

  it('asks for the profile once after signing in, then opens it from Settings (RT-93)', async () => {
    localStorage.clear(); // a new account: never asked
    const el = await mount();
    expect($(el, 'h1').textContent).toBe('Profile');
    const first = $(el, 'app-profile');
    expect(first.first).toBe(true);
    expect(first.user).toEqual(ME);
    first.dispatchEvent(new CustomEvent('close'));
    await flush();
    expect($(el, 'h1').textContent).toBe('Today');

    await fromYou(el, 'settings');
    $(el, 'app-settings').dispatchEvent(new CustomEvent('profile'));
    await flush();
    expect($(el, 'app-profile').first).toBe(false);
    $(el, 'app-profile').dispatchEvent(new CustomEvent('close'));
    await flush();
    expect($(el, 'h1').textContent).toBe('Settings');
  });

  it('opens Meetings from You (RT-103)', async () => {
    const el = await mount();
    await fromYou(el, 'meetings');
    expect($(el, 'h1').textContent).toBe('Meetings');
    expect($(el, 'app-meetings')).not.toBeNull();
  });

  it('opens the Assistant from its tab (RT-40)', async () => {
    const el = await mount();
    await tab(el, 'assistant');
    expect($(el, 'h1').textContent).toBe('Assistant');
    expect($(el, 'app-assistant')).not.toBeNull();
  });

  it('uses the owner’s categories from Settings, and their changes (RT-90)', async () => {
    const { CATEGORIES, categoryInfo, setCategories } = require('data/model');
    await getStore().saveSettings({ id: 'asked', updatedAt: 1, deleted: false, profileAsked: true, categories: [{ key: 'reading', label: 'Reading', color: '#dc2626' }] });
    await mount();
    expect(CATEGORIES).toEqual(['reading']);
    await getStore().saveSettings({ id: 'asked', updatedAt: 2, deleted: false, profileAsked: true, categories: [{ key: 'work', label: 'Office', color: '#0f766e' }] });
    await flush();
    expect(CATEGORIES).toEqual(['work']);
    expect(categoryInfo('work').label).toBe('Office');
    setCategories(undefined);
  });

  it('starts the day at midnight, whatever an old setting says: at 1 AM it is already the new day (RT-88)', async () => {
    const { getDayStart } = require('data/model');
    jest.setSystemTime(new Date(2026, 11, 15, 1, 0));
    await getStore().saveSettings({ id: 'asked', updatedAt: 1, deleted: false, profileAsked: true, dayStart: '04:00' });
    const el = await mount();
    expect(getDayStart()).toBe(0);
    await tab(el, 'tasks');
    expect($(el, 'app-task-lists').now.getDate()).toBe(15);
  });

  it('shows nothing until it knows who is signed in', async () => {
    watchUser.mockImplementation((cb) => { setUser = cb; return () => {}; });
    const el = await mount();
    expect($(el, 'app-sign-in')).toBeNull();
    expect($(el, '.app')).toBeNull();
  });

  it('shows the sign-in screen when nobody is signed in, and the app once someone is', async () => {
    watchUser.mockImplementation((cb) => { setUser = cb; cb(null); return () => {}; });
    localStorage.clear();
    const el = await mount();
    expect($(el, 'app-sign-in')).not.toBeNull();
    expect($(el, 'app-today')).toBeNull();
    expect(localStorage.length).toBe(0); // no data loaded or seeded while signed out

    getStore().saveSettings({ id: 'asked', updatedAt: 0, deleted: false, profileAsked: true });
    setUser(ME);
    await flush();
    expect($(el, 'app-sign-in')).toBeNull();
    expect($(el, 'app-today').shadowRoot.querySelector('.first-block')).not.toBeNull(); // a new account starts empty (RT-47)
  });

  it('signs out from You and goes back to the sign-in screen', async () => {
    const el = await mount();
    await tab(el, 'you');
    $(el, 'app-you').shadowRoot.querySelector('.signout').click();
    await flush();
    expect(signOut).toHaveBeenCalledTimes(1);

    setUser(null); // what Firebase reports after signing out
    await flush();
    expect($(el, 'app-sign-in')).not.toBeNull();
    expect($(el, '.app')).toBeNull();
  });

  it('stops listening to the old account’s timetable after signing out', async () => {
    const store = getStore();
    const realSubscribe = store.subscribe;
    const unsubscribe = jest.fn();
    const subscribe = jest.spyOn(store, 'subscribe').mockImplementation((c, cb) => {
      const stop = realSubscribe(c, cb);
      return () => { unsubscribe(c); stop(); };
    });
    await mount();
    expect(subscribe).toHaveBeenCalledWith('scheduleVersions', expect.any(Function));
    expect(unsubscribe).not.toHaveBeenCalledWith('scheduleVersions');

    setUser(null);
    await flush();
    expect(unsubscribe).toHaveBeenCalledWith('scheduleVersions');
    subscribe.mockRestore();
  });

  it('opens the full day from Today, titled by the date, and goes back', async () => {
    const el = await mount();
    $(el, '[aria-label="Full day"]').click();
    await flush();
    expect($(el, 'app-day-list')).not.toBeNull();
    expect($(el, 'h1').textContent).toContain('14 December');
    expect($(el, 'app-today')).toBeNull();

    $(el, 'app-day-list').dispatchEvent(new CustomEvent('close'));
    await flush();
    expect($(el, 'h1').textContent).toBe('Today');
    expect($(el, 'app-today')).not.toBeNull();
  });
});

describe('Android Back button (RT-76)', () => {
  const { leaveApp } = require('data/device');
  const back = async () => { mockBack(); await flush(); };
  const go = async (el, id) => {
    if ($(el, `.tabs [data-id="${id}"]`)) await tab(el, id);
    else await fromYou(el, id);
  };
  beforeEach(() => leaveApp.mockClear());

  it('leaves the app on Today', async () => {
    await mount();
    await back();
    expect(leaveApp).toHaveBeenCalledTimes(1);
  });

  it('goes from the profile back to Settings, or to Today the first time (RT-93)', async () => {
    const el = await mount();
    await go(el, 'settings');
    $(el, 'app-settings').dispatchEvent(new CustomEvent('profile'));
    await flush();
    await back();
    expect($(el, 'h1').textContent).toBe('Settings');
    document.body.replaceChildren();
    localStorage.clear();
    const fresh = await mount();
    expect($(fresh, 'h1').textContent).toBe('Profile');
    await back();
    expect($(fresh, 'h1').textContent).toBe('Today');
    expect(leaveApp).not.toHaveBeenCalled();
  });

  it('goes from another tab to Today first, and stays in the app', async () => {
    const el = await mount();
    await tab(el, 'assistant');
    await back();
    expect($(el, 'h1').textContent).toBe('Today');
    expect(leaveApp).not.toHaveBeenCalled();
  });

  it('closes the block editor, then goes back to Today', async () => {
    const el = await mount();
    await go(el, 'timetable');
    const tt = $(el, 'app-timetable');
    tt.addBlock();
    await flush();
    expect(tt.shadowRoot.querySelector('app-block-form')).not.toBeNull();
    await back();
    expect(tt.shadowRoot.querySelector('app-block-form')).toBeNull();
    expect($(el, 'h1').textContent).toBe('Calendar');
    await back();
    expect($(el, 'h1').textContent).toBe('Today');
    expect(leaveApp).not.toHaveBeenCalled();
  });

  it('closes the task editor, then goes back to Today', async () => {
    const el = await mount();
    await go(el, 'tasks');
    const tasks = $(el, 'app-task-lists');
    tasks.shadowRoot.querySelector('.more-options').click();
    await flush();
    expect(tasks.shadowRoot.querySelector('app-task-editor')).not.toBeNull();
    await back();
    expect(tasks.shadowRoot.querySelector('app-task-editor')).toBeNull();
    expect($(el, 'h1').textContent).toBe('Tasks');
    await back();
    expect($(el, 'h1').textContent).toBe('Today');
  });

  it('goes from a History day back to History, then to You, then to Today', async () => {
    const el = await mount();
    await go(el, 'history');
    $(el, 'app-history').dispatchEvent(new CustomEvent('openday', { detail: { date: '2026-12-10' } }));
    await flush();
    expect($(el, 'app-day-list')).not.toBeNull();
    await back();
    expect($(el, 'h1').textContent).toBe('History');
    await back();
    expect($(el, 'h1').textContent).toBe('You');
    await back();
    expect($(el, 'h1').textContent).toBe('Today');
  });
});

describe('the + button (RT-112)', () => {
  const sheet = (el) => $(el, '.sheet');

  it('on Today asks Task or Time block, and a block opens the Calendar block form', async () => {
    const el = await mount();
    expect($(el, '.date').textContent).toBe('Monday, 14 December'); // the date sits above Today now
    const fab = $(el, '.fab');
    expect(fab.getAttribute('aria-label')).toBe('Create a task or time block');
    expect(fab.getAttribute('aria-expanded')).toBe('false');
    fab.click();
    await flush();
    expect(sheet(el).getAttribute('role')).toBe('dialog');
    expect($(el, '.sheet-title').textContent).toBe('Create');
    expect(el.shadowRoot.activeElement).toBe($(el, '.new-task'));
    expect($(el, '.fab')).toBeNull();
    $(el, '.new-block').click();
    await flush();
    expect($(el, 'h1').textContent).toBe('Calendar');
    expect(sheet(el)).toBeNull();
    expect($(el, 'app-timetable').shadowRoot.querySelector('app-block-form')).not.toBeNull();
    expect($(el, '.fab')).toBeNull(); // hidden while the form is open
  });

  it('a task opens the Tasks editor for a new task', async () => {
    const el = await mount();
    $(el, '.fab').click();
    await flush();
    $(el, '.new-task').click();
    await flush();
    expect($(el, 'h1').textContent).toBe('Tasks');
    const tasks = $(el, 'app-task-lists');
    expect(tasks.shadowRoot.querySelector('app-task-editor')).not.toBeNull();
    expect($(el, '.fab')).toBeNull();
    await mockBack();
    await flush();
    expect(tasks.shadowRoot.querySelector('app-task-editor')).toBeNull();
    expect($(el, '.fab')).not.toBeNull(); // back once the editor closes
  });

  it('on Tasks opens a new task straight away', async () => {
    const el = await mount();
    await tab(el, 'tasks');
    const fab = $(el, '.fab');
    expect(fab.getAttribute('aria-label')).toBe('New task');
    expect(fab.getAttribute('aria-haspopup')).toBeNull();
    fab.click();
    await flush();
    expect(sheet(el)).toBeNull();
    expect($(el, 'app-task-lists').shadowRoot.querySelector('app-task-editor')).not.toBeNull();
  });

  it('closes the sheet with the scrim or Escape, and shows only on Today, Calendar and Tasks', async () => {
    const el = await mount();
    $(el, '.fab').click();
    await flush();
    $(el, '.scrim').click();
    await flush();
    expect(sheet(el)).toBeNull();
    $(el, '.fab').click();
    await flush();
    sheet(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flush();
    expect(sheet(el)).toBeNull();
    await tab(el, 'timetable');
    expect($(el, '.fab')).not.toBeNull();
    await tab(el, 'assistant');
    expect($(el, '.fab')).toBeNull();
    await tab(el, 'you');
    expect($(el, '.fab')).toBeNull();
  });
});
