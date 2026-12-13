import { createElement } from 'lwc';
import Shell from 'app/shell';
import { getStore } from 'data/store';
import { editedVersion, upsertBlock } from 'data/model';
import { signOut, watchUser } from 'data/auth';

// Firebase stays out of unit tests: data/auth is faked, and the store stays local.
jest.mock('data/auth', () => ({ watchUser: jest.fn(), signOut: jest.fn(), signIn: jest.fn(), canSignIn: () => true }));
const ME = { uid: 'u1', name: 'Me', email: 'me@example.com' };
/** The callback the shell gave watchUser: call it to sign in or out. */
let setUser;

// Store calls and LWC re-renders all settle as microtasks.
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
// The block running now, inside app-today.
const nowTitle = (el) => $(el, 'app-today').shadowRoot.querySelector('.now .title').textContent;

beforeEach(() => {
  localStorage.clear();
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

async function mount() {
  const el = createElement('app-shell', { is: Shell });
  document.body.appendChild(el);
  await flush();
  return el;
}

describe('app-shell', () => {
  it('shows the stored timetable in Today, seeding it on first run', async () => {
    const el = await mount();
    expect(nowTitle(el)).toBe('Gym');
    expect(await getStore().getSchedule('2026-12-14')).not.toBeNull();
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

  it('opens the timetable from Today and goes back', async () => {
    const el = await mount();
    $(el, '.edit').click();
    await flush();
    expect($(el, 'h1').textContent).toBe('Timetable');
    expect($(el, 'app-timetable')).not.toBeNull();
    expect($(el, '.edit')).toBeNull();

    $(el, 'app-timetable').dispatchEvent(new CustomEvent('close'));
    await flush();
    expect($(el, 'h1').textContent).toBe('Today');
    expect($(el, 'app-timetable')).toBeNull();
  });

  it('shows nothing until it knows who is signed in', async () => {
    watchUser.mockImplementation((cb) => { setUser = cb; return () => {}; });
    const el = await mount();
    expect($(el, 'app-sign-in')).toBeNull();
    expect($(el, '.app')).toBeNull();
  });

  it('shows the sign-in screen when nobody is signed in, and the app once someone is', async () => {
    watchUser.mockImplementation((cb) => { setUser = cb; cb(null); return () => {}; });
    const el = await mount();
    expect($(el, 'app-sign-in')).not.toBeNull();
    expect($(el, 'app-today')).toBeNull();
    expect(localStorage.length).toBe(0); // no data loaded or seeded while signed out

    setUser(ME);
    await flush();
    expect($(el, 'app-sign-in')).toBeNull();
    expect(nowTitle(el)).toBe('Gym');
  });

  it('signs out from the account card and goes back to the sign-in screen', async () => {
    const el = await mount();
    $(el, '[data-id="stats"]').click();
    await flush();
    expect($(el, '.account .meta').textContent).toBe('Signed in as me@example.com');

    $(el, '.account button').click();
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
