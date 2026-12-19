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

/** The side menu's own shadow root, once open. */
const drawer = (el) => $(el, 'app-nav-drawer');
const inDrawer = (el, sel) => drawer(el).shadowRoot.querySelector(sel);
async function openMenu(el) {
  $(el, '.menu').click();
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

  it('has a menu button and no bottom tabs', async () => {
    const el = await mount();
    expect($(el, '.tabs')).toBeNull();
    expect($(el, '.menu').getAttribute('aria-label')).toBe('Open menu');
    expect($(el, '.menu').getAttribute('aria-expanded')).toBe('false');
    expect(drawer(el)).toBeNull();
  });

  it('opens the menu with Today highlighted and the signed-in account', async () => {
    const el = await mount();
    await openMenu(el);
    expect(drawer(el)).not.toBeNull();
    expect($(el, '.menu').getAttribute('aria-expanded')).toBe('true');
    expect(drawer(el).current).toBe('today');
    expect(drawer(el).user).toEqual(ME);
  });

  it('goes to the week timetable from the menu, and back to Today', async () => {
    const el = await mount();
    await openMenu(el);
    inDrawer(el, '[data-id="timetable"]').click();
    await flush();
    expect(drawer(el)).toBeNull();
    expect($(el, 'h1').textContent).toBe('Week timetable');
    expect($(el, 'app-timetable')).not.toBeNull();
    expect($(el, '[aria-label="Full day"]')).toBeNull();

    await openMenu(el);
    expect(drawer(el).current).toBe('timetable');
    inDrawer(el, '[data-id="today"]').click();
    await flush();
    expect($(el, 'h1').textContent).toBe('Today');

    // The timetable's own "‹ Today" link also goes back.
    await openMenu(el);
    inDrawer(el, '[data-id="timetable"]').click();
    await flush();
    $(el, 'app-timetable').dispatchEvent(new CustomEvent('close'));
    await flush();
    expect($(el, 'app-today')).not.toBeNull();
  });

  it('opens Tasks from the menu, with today’s timetable, and goes back', async () => {
    const el = await mount();
    await openMenu(el);
    inDrawer(el, '[data-id="tasks"]').click();
    await flush();
    expect($(el, 'h1').textContent).toBe('Tasks');
    const tasks = $(el, 'app-task-lists');
    expect(tasks).not.toBeNull();
    expect(tasks.schedule).toEqual(await getStore().getSchedule('2026-12-14'));

    await openMenu(el);
    expect(drawer(el).current).toBe('tasks');
    drawer(el).dispatchEvent(new CustomEvent('close'));
    await flush();
    tasks.dispatchEvent(new CustomEvent('close'));
    await flush();
    expect($(el, 'h1').textContent).toBe('Today');
  });

  it('opens Search from its icon on Today, not the menu, with today’s timetable, and goes back (RT-89)', async () => {
    const el = await mount();
    await openMenu(el);
    expect(inDrawer(el, '[data-id="search"]')).toBeNull();
    drawer(el).dispatchEvent(new CustomEvent('close'));
    await flush();
    $(el, '.top .search').click();
    await flush();
    expect($(el, '.top .search')).toBeNull(); // only on Today
    expect($(el, 'h1').textContent).toBe('Search');
    const search = $(el, 'app-search');
    expect(search.schedule).toEqual(await getStore().getSchedule('2026-12-14'));
    search.dispatchEvent(new CustomEvent('close'));
    await flush();
    expect($(el, 'h1').textContent).toBe('Today');
  });

  it('names the screen in the browser tab (RT-29)', async () => {
    const el = await mount();
    expect(document.title).toBe('Today · Routine');
    await openMenu(el);
    inDrawer(el, '[data-id="tasks"]').click();
    await flush();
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

    await openMenu(el);
    inDrawer(el, '[data-id="settings"]').click();
    await flush();
    $(el, 'app-settings').dispatchEvent(new CustomEvent('profile'));
    await flush();
    expect($(el, 'app-profile').first).toBe(false);
    $(el, 'app-profile').dispatchEvent(new CustomEvent('close'));
    await flush();
    expect($(el, 'h1').textContent).toBe('Settings');
  });

  it('opens Meetings from the menu (RT-103)', async () => {
    const el = await mount();
    await openMenu(el);
    inDrawer(el, '[data-id="meetings"]').click();
    await flush();
    expect($(el, 'h1').textContent).toBe('Meetings');
    expect($(el, 'app-meetings')).not.toBeNull();
  });

  it('opens the Assistant from the menu (RT-40)', async () => {
    const el = await mount();
    await openMenu(el);
    inDrawer(el, '[data-id="assistant"]').click();
    await flush();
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
    await openMenu(el);
    inDrawer(el, '[data-id="tasks"]').click();
    await flush();
    expect($(el, 'app-task-lists').now.getDate()).toBe(15);
  });

  it('closes the menu and puts focus back on the menu button', async () => {
    const el = await mount();
    await openMenu(el);
    drawer(el).dispatchEvent(new CustomEvent('close'));
    await flush();
    expect(drawer(el)).toBeNull();
    expect(el.shadowRoot.activeElement).toBe($(el, '.menu'));
    expect($(el, 'h1').textContent).toBe('Today');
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

  it('signs out from the menu and goes back to the sign-in screen', async () => {
    const el = await mount();
    await openMenu(el);
    inDrawer(el, '.signout').click();
    await flush();
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(drawer(el)).toBeNull();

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
    await openMenu(el);
    inDrawer(el, `[data-id="${id}"]`).click();
    await flush();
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

  it('closes the menu first, and stays in the app', async () => {
    const el = await mount();
    await openMenu(el);
    await back();
    expect(drawer(el)).toBeNull();
    expect($(el, 'h1').textContent).toBe('Today');
    expect(leaveApp).not.toHaveBeenCalled();
  });

  it('closes the block editor, then goes back to Today', async () => {
    const el = await mount();
    await go(el, 'timetable');
    const tt = $(el, 'app-timetable');
    tt.shadowRoot.querySelector('.add').click();
    await flush();
    expect(tt.shadowRoot.querySelector('app-block-form')).not.toBeNull();
    await back();
    expect(tt.shadowRoot.querySelector('app-block-form')).toBeNull();
    expect($(el, 'h1').textContent).toBe('Week timetable');
    await back();
    expect($(el, 'h1').textContent).toBe('Today');
    expect(leaveApp).not.toHaveBeenCalled();
  });

  it('closes the goal form, then goes back to Today', async () => {
    const el = await mount();
    await go(el, 'goals');
    const goals = $(el, 'app-goals');
    goals.shadowRoot.querySelector('.add').click();
    await flush();
    expect(goals.shadowRoot.querySelector('form')).not.toBeNull();
    await back();
    expect(goals.shadowRoot.querySelector('form')).toBeNull();
    await back();
    expect($(el, 'h1').textContent).toBe('Today');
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

  it('goes from a History day back to History, then to Today', async () => {
    const el = await mount();
    await go(el, 'history');
    $(el, 'app-history').dispatchEvent(new CustomEvent('openday', { detail: { date: '2026-12-10' } }));
    await flush();
    expect($(el, 'app-day-list')).not.toBeNull();
    await back();
    expect($(el, 'h1').textContent).toBe('History');
    await back();
    expect($(el, 'h1').textContent).toBe('Today');
  });
});

describe('swipe from the left edge (RT-77)', () => {
  const edge = async (el, type, x, y = 400) => {
    const e = new CustomEvent(type);
    e.clientX = x;
    e.clientY = y;
    $(el, '.app').dispatchEvent(e);
    await flush();
  };

  it('opens the menu after a swipe right that starts near the left edge', async () => {
    const el = await mount();
    await edge(el, 'pointerdown', 30);
    await edge(el, 'pointermove', 60);
    expect(drawer(el)).toBeNull();
    await edge(el, 'pointermove', 75);
    expect(drawer(el)).not.toBeNull();
  });

  it('leaves swipes that start further in, or while the menu is open, alone', async () => {
    const el = await mount();
    await edge(el, 'pointerdown', 90);
    await edge(el, 'pointermove', 200);
    expect(drawer(el)).toBeNull();
    await openMenu(el);
    const opened = drawer(el);
    await edge(el, 'pointerdown', 10);
    await edge(el, 'pointermove', 100);
    expect(drawer(el)).toBe(opened);
  });

  it('ignores a mostly vertical drag and a lift before the distance', async () => {
    const el = await mount();
    await edge(el, 'pointerdown', 4, 400);
    await edge(el, 'pointermove', 50, 520);
    expect(drawer(el)).toBeNull();
    await edge(el, 'pointerup', 50, 520);
    await edge(el, 'pointermove', 90, 400); // after the lift, a sideways move is not a swipe

    expect(drawer(el)).toBeNull();
  });
});
