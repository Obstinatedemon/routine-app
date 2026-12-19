import { createElement } from 'lwc';
import NavDrawer from 'app/navDrawer';

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];

afterEach(() => {
  document.body.replaceChildren();
});

async function mount(props = {}) {
  const el = createElement('app-nav-drawer', { is: NavDrawer });
  Object.assign(el, { user: { uid: 'u1', name: 'Shivam Singh', email: 'me@example.com' }, ...props });
  document.body.appendChild(el);
  await flush();
  return el;
}

const key = (el, k, shiftKey = false) =>
  $(el, '.layer').dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true }));

describe('app-nav-drawer', () => {
  it('is a labelled modal dialog with only the screens that exist', async () => {
    const el = await mount();
    const dialog = $(el, '[role="dialog"]');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-label')).toBe('Menu');
    expect($$(el, 'nav .item').map((b) => b.textContent.trim())).toEqual(['Today', 'Week timetable', 'Tasks', 'Goals', 'Meetings', 'History', 'Notifications', 'Assistant', 'Settings']);
  });

  it('shows the account: initial, name and email', async () => {
    const el = await mount();
    expect($(el, '.avatar').textContent).toBe('S');
    expect($(el, '.name').textContent).toBe('Shivam Singh');
    expect($(el, '.email').textContent).toBe('me@example.com');
  });

  it('falls back to the email when the account has no name', async () => {
    const el = await mount({ user: { uid: 'u1', name: '', email: 'me@example.com' } });
    expect($(el, '.avatar').textContent).toBe('M');
    expect($(el, '.name').textContent).toBe('me@example.com');
    expect($(el, '.email')).toBeNull();
  });

  it('highlights the current screen and starts focus there', async () => {
    const el = await mount({ current: 'timetable' });
    const current = $$(el, '[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0].dataset.id).toBe('timetable');
    expect(current[0].classList.contains('current')).toBe(true);
    expect(el.shadowRoot.activeElement).toBe(current[0]);
  });

  it('asks to go to a screen when an item is chosen', async () => {
    const el = await mount();
    const navigate = jest.fn();
    el.addEventListener('navigate', navigate);
    $(el, '[data-id="timetable"]').click();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate.mock.calls[0][0].detail).toEqual({ screen: 'timetable' });
  });

  it('closes on Esc and on a tap outside the panel', async () => {
    const el = await mount();
    const close = jest.fn();
    el.addEventListener('close', close);
    key(el, 'Escape');
    $(el, '.scrim').click();
    expect(close).toHaveBeenCalledTimes(2);
  });

  it('asks to sign out', async () => {
    const el = await mount();
    const signout = jest.fn();
    el.addEventListener('signout', signout);
    $(el, '.signout').click();
    expect(signout).toHaveBeenCalledTimes(1);
  });

  it('keeps Tab inside the menu', async () => {
    const el = await mount();
    const buttons = $$(el, '.panel button');
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    expect(last.classList.contains('signout')).toBe(true);

    last.focus();
    key(el, 'Tab');
    expect(el.shadowRoot.activeElement).toBe(first);

    key(el, 'Tab', true);
    expect(el.shadowRoot.activeElement).toBe(last);
  });
});

describe('app-nav-drawer: swipe left to close (RT-77)', () => {
  const pointer = async (el, type, x, y = 300, target = '.panel') => {
    const e = new CustomEvent(type, { bubbles: true, composed: true });
    e.clientX = x;
    e.clientY = y;
    $(el, target).dispatchEvent(e);
    await flush();
  };
  const panelStyle = (el) => $(el, '.panel').getAttribute('style') || '';

  it('follows the finger, and closes after a long enough swipe left', async () => {
    const el = await mount();
    const close = jest.fn();
    el.addEventListener('close', close);
    await pointer(el, 'pointerdown', 250);
    await pointer(el, 'pointermove', 200);
    expect(panelStyle(el)).toContain('translateX(-50px)');
    expect($(el, '.scrim').getAttribute('style')).toContain('opacity: 0.84');
    await pointer(el, 'pointermove', 150);
    await pointer(el, 'pointerup', 150);
    expect(close).toHaveBeenCalledTimes(1);
    expect(panelStyle(el)).toBe('');
  });

  it('springs back after a short swipe, and a swipe right does not move it', async () => {
    const el = await mount();
    const close = jest.fn();
    el.addEventListener('close', close);
    await pointer(el, 'pointerdown', 250);
    await pointer(el, 'pointermove', 200);
    await pointer(el, 'pointerup', 200);
    expect(close).not.toHaveBeenCalled();
    expect(panelStyle(el)).toBe('');
    await pointer(el, 'pointerdown', 100);
    await pointer(el, 'pointermove', 220);
    expect(panelStyle(el)).toBe('');
  });

  it('leaves up-and-down drags to scrolling, and taps still work', async () => {
    const el = await mount();
    const nav = jest.fn();
    el.addEventListener('navigate', nav);
    await pointer(el, 'pointerdown', 250, 300);
    await pointer(el, 'pointermove', 200, 420);
    expect(panelStyle(el)).toBe('');
    await pointer(el, 'pointerup', 200, 420);
    $(el, '[data-id="goals"]').click();
    expect(nav).toHaveBeenCalledWith(expect.objectContaining({ detail: { screen: 'goals' } }));
  });

  it('does not count the click that ends a swipe as a tap', async () => {
    const el = await mount();
    const nav = jest.fn();
    el.addEventListener('navigate', nav);
    await pointer(el, 'pointerdown', 250, 300, '[data-id="goals"]');
    await pointer(el, 'pointermove', 220, 300, '[data-id="goals"]');
    await pointer(el, 'pointerup', 220, 300, '[data-id="goals"]');
    $(el, '[data-id="goals"]').click();
    expect(nav).not.toHaveBeenCalled();
  });

  it('stops following when the touch is cancelled', async () => {
    const el = await mount();
    await pointer(el, 'pointerdown', 250);
    await pointer(el, 'pointermove', 200);
    await pointer(el, 'pointercancel', 200);
    expect(panelStyle(el)).toBe('');
  });
});
