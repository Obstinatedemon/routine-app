import { createElement } from 'lwc';
import Notifications from 'app/notifications';
import { createLocalStore, setStore } from 'data/store';

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const mon = new Date(2026, 11, 14, 20, 0);
let store;

const note = (id, date, h, m, kind, title, read = false) => {
  const [y, mo, d] = date.split('-').map(Number);
  return { id, updatedAt: 1, deleted: false, date, at: new Date(y, mo - 1, d, h, m).getTime(), kind, title, body: `${title} body`, read };
};

beforeEach(async () => {
  localStorage.clear();
  store = createLocalStore('notes-test');
  setStore(store);
  await store.saveNotification(note('a', '2026-12-14', 8, 25, 'reminder', 'Gym in 5 minutes'));
  await store.saveNotification(note('b', '2026-12-14', 17, 0, 'task', 'Call starts now'));
  await store.saveNotification(note('c', '2026-12-13', 7, 0, 'alarm', 'Wake up', true));
  await store.saveNotification(note('d', '2026-12-11', 9, 0, 'reminder', 'Old one', true));
  await store.saveNotification(note('e', '2026-12-01', 9, 0, 'reminder', 'Much older', true));
});
afterEach(() => {
  document.body.replaceChildren();
  setStore(null);
});

async function mount() {
  const el = createElement('app-notifications', { is: Notifications });
  el.now = mon;
  document.body.appendChild(el);
  await flush();
  return el;
}

describe('app-notifications (RT-71)', () => {
  it('lists what fired by day, newest first, with time and unread marks', async () => {
    const el = await mount();
    expect($$(el, 'h2').map((h) => h.textContent)).toEqual(['Today · Mon 14 Dec', 'Yesterday · Sun 13 Dec', 'Fri 11 Dec']);
    expect($$(el, '.title').map((t) => t.textContent)).toEqual(['Call starts now', 'Gym in 5 minutes', 'Wake up', 'Old one']);
    expect($$(el, '.time').map((t) => t.textContent)).toEqual(['5:00 PM', '8:25 AM', '7:00 AM', '9:00 AM']);
    expect($(el, '.unread-line').textContent).toBe('2 unread');
    expect($$(el, '.item.unread')).toHaveLength(2);
    expect($$(el, '.item')[0].getAttribute('aria-label')).toBe('Call starts now, unread');
  });

  it('filters by kind', async () => {
    const el = await mount();
    expect($$(el, '.chip').map((c) => c.textContent)).toEqual(['All', 'Reminders', 'Alarms', 'Tasks', 'Check-ins']);
    $$(el, '.chip').find((c) => c.textContent === 'Alarms').click();
    await flush();
    expect($$(el, '.title').map((t) => t.textContent)).toEqual(['Wake up']);
    expect($$(el, '.chip').find((c) => c.textContent === 'Alarms').getAttribute('aria-pressed')).toBe('true');
  });

  it('tapping one marks it read; Mark all read clears the rest, saved', async () => {
    const el = await mount();
    $$(el, '.item')[0].click();
    await flush();
    expect($(el, '.unread-line').textContent).toBe('1 unread');
    $(el, '.mark').click();
    await flush();
    expect($(el, '.unread-line').textContent).toBe('All caught up');
    expect($(el, '.mark').disabled).toBe(true);
    const saved = await store.listNotifications('2026-12-01', '2026-12-14');
    expect(saved.filter((n) => !n.read)).toEqual([]);
  });

  it('shows a week at first, and earlier days on request', async () => {
    const el = await mount();
    expect($$(el, '.title').map((t) => t.textContent)).not.toContain('Much older');
    $(el, '.earlier').click();
    await flush();
    expect($$(el, '.title').map((t) => t.textContent)).toContain('Much older');
  });

  it('says when there is nothing to show', async () => {
    localStorage.clear();
    setStore(createLocalStore('empty'));
    const el = await mount();
    expect($(el, '.empty').textContent).toBe('No notifications in the last 7 days.');
  });
});

describe('check-ins in the history (RT-69)', () => {
  it('lists a check-in with Open chat, which marks it read and opens the assistant', async () => {
    await store.saveNotification({ ...note('k', '2026-12-14', 19, 30, 'checkin', 'How did today go?'), ask: 'I missed Run today. What could help?' });
    const el = await mount();
    const go = jest.fn();
    el.addEventListener('navigate', go);
    const open = $$(el, '.open-chat');
    expect(open).toHaveLength(1);
    open[0].click();
    await flush();
    expect(go.mock.calls[0][0].detail).toEqual({ screen: 'assistant', draft: 'I missed Run today. What could help?' });
    expect((await store.listNotifications('2026-12-14', '2026-12-14')).find((n) => n.id === 'k').read).toBe(true);
  });
});
