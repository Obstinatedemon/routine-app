import { createElement } from 'lwc';
import You from 'app/you';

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
