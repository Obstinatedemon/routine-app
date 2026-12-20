import { createElement } from 'lwc';
import You from 'app/you';
import { categoryStats } from 'data/insights';
import { loadOwnStreaks } from 'data/streaks';

jest.mock('data/insights', () => {
  const actual = jest.requireActual('data/insights');
  return { ...actual, categoryStats: jest.fn(async () => []) };
});
jest.mock('data/streaks', () => ({ loadOwnStreaks: jest.fn(async () => ({ day: 0, blocks: {} })) }));

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

afterEach(() => {
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

async function mount(props = {}) {
  const el = createElement('app-you', { is: You });
  Object.assign(el, { user: { name: 'Asha', email: 'asha@example.com' }, ...props });
  document.body.appendChild(el);
  await flush();
  return el;
}
const $ = (el, sel) => el.shadowRoot.querySelector(sel);

describe('app-you (RT-105)', () => {
  it('shows the account with its initial', async () => {
    const el = await mount();
    expect($(el, '.avatar').textContent).toBe('A');
    expect($(el, '.name').textContent).toBe('Asha');
    expect($(el, '.email').textContent).toBe('asha@example.com');
  });

  it('lists the screens that used to be in the side menu, without Goals', async () => {
    const el = await mount();
    const ids = [...el.shadowRoot.querySelectorAll('.row')].map((r) => r.dataset.id);
    expect(ids).toEqual(['insights', 'history', 'notifications', 'meetings', 'settings', 'profile']);
  });

  it('shows the unread count on Notifications', async () => {
    const el = await mount({ unread: 3 });
    expect($(el, '[data-id="notifications"] .row-sub').textContent).toBe('3 unread');
  });

  it('opens a screen and signs out through events', async () => {
    const el = await mount();
    const nav = jest.fn();
    const out = jest.fn();
    el.addEventListener('navigate', nav);
    el.addEventListener('signout', out);
    $(el, '[data-id="history"]').click();
    $(el, '.signout').click();
    expect(nav.mock.calls[0][0].detail).toEqual({ screen: 'history' });
    expect(out).toHaveBeenCalledTimes(1);
  });
});

describe('app-you: as on the design (RT-115)', () => {
  const st = (category, planned, done) => ({ category, label: category, color: '', planned, done, skipped: 0, remarks: 0, uploads: 0 });

  it('shows three stat tiles, the streak in the accent', async () => {
    categoryStats.mockImplementation(async (store, period) => (period === 'week' ? [st('gym', 4, 3)] : [st('gym', 10, 9)]));
    loadOwnStreaks.mockResolvedValue({ day: 5, blocks: {} });
    const el = await mount({ now: new Date(2026, 11, 20, 9, 0) });
    const tiles = [...el.shadowRoot.querySelectorAll('.stat')].map((t) => t.textContent);
    expect(tiles).toEqual(['5Day streak', '75%Last 7 days', '9Gym in Dec']);
    expect($(el, '.stat-value').classList.contains('accent')).toBe(true);
  });

  it('shows the screen without tiles when counting fails', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    categoryStats.mockRejectedValue(new Error('offline'));
    const el = await mount();
    expect($(el, '.stats')).toBeNull();
    expect($(el, '.row')).not.toBeNull();
    spy.mockRestore();
  });

  it('gives each row its own tinted icon', async () => {
    const el = await mount();
    expect($(el, '[data-id="history"] .row-icon').classList.contains('tint-history')).toBe(true);
  });
});
