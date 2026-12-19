import { createElement } from 'lwc';
import Meetings from 'app/meetings';
import { createLocalStore, setStore } from 'data/store';
import { SEED } from 'data/seed';
import { ensureBlockIds } from 'data/model';

jest.mock('data/calendars', () => ({
  phoneCalendarsSupported: jest.fn(() => false),
  phoneCalendarAccess: jest.fn(() => Promise.resolve('denied')),
  readPhoneEvents: jest.fn(() => Promise.resolve([])),
  listPhoneCalendars: jest.fn(() => Promise.resolve([]))
}));

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const texts = (el, sel) => $$(el, sel).map((n) => n.textContent.trim());
// Wednesday 16 Dec 2026; the week starts on Monday 14 Dec.
const now = new Date(2026, 11, 16, 10, 0);
let store;

const meet = (id, date, start, end, title, extra = {}) => store.saveMeeting({ id, updatedAt: 1, deleted: false, source: 'phone',
  calendarId: 'c1', eventId: id, date, start, end, allDay: false, title, joinUrl: '', account: 'me@work.com', ...extra });

async function mount() {
  const el = createElement('app-meetings', { is: Meetings });
  el.now = now;
  document.body.appendChild(el);
  await flush();
  return el;
}

beforeEach(async () => {
  localStorage.clear();
  store = createLocalStore('meetings-ui');
  setStore(store);
  await store.saveSchedule(ensureBlockIds({ ...SEED, effectiveFrom: '2026-12-01' }));
  await meet('a', '2026-12-14', '15:00', '15:30', 'Planning', { joinUrl: 'https://teams.microsoft.com/meet/1?p=x' });
  await meet('b', '2026-12-16', '09:00', '09:30', 'Stand-up');
  await meet('c', '2026-12-16', '07:00', '07:30', 'Early sync');
  await meet('d', '2026-12-22', '11:00', '12:00', 'Next week review');
  await meet('e', '2026-12-08', '11:00', '12:00', 'Last week retro');
});
afterEach(() => {
  document.body.replaceChildren();
  setStore(null);
});

describe('Meetings screen (RT-103)', () => {
  it('shows this week by day, with times, account, clashes and Join', async () => {
    const el = await mount();
    expect($(el, '.week-label').textContent).toBe('This week');
    expect($(el, '.range').textContent).toBe('14 Dec – 20 Dec · 3 meetings');
    expect(texts(el, '.day h2')).toEqual(['Monday, 14 Dec', 'Today · 16 Dec']);
    expect(texts(el, '.title')).toEqual(['Planning', 'Early sync', 'Stand-up']);
    expect(texts(el, '.time')[1]).toBe('7:00 AM–7:30 AM');
    expect(texts(el, '.account')[0]).toBe('me@work.com');
    expect(texts(el, '.clash')).toContain('Clashes with Gym');
    expect($(el, '.join').getAttribute('href')).toBe('https://teams.microsoft.com/meet/1?p=x');
    expect($(el, '.this-week')).toBeNull();
  });

  it('goes to next and earlier weeks, and back to this week', async () => {
    const el = await mount();
    $(el, '.next').click();
    await flush();
    expect($(el, '.week-label').textContent).toBe('Next week');
    expect(texts(el, '.title')).toEqual(['Next week review']);
    $(el, '.prev').click();
    $(el, '.prev').click();
    await flush();
    expect($(el, '.week-label').textContent).toBe('Last week');
    expect(texts(el, '.title')).toEqual(['Last week retro']);
    $(el, '.prev').click();
    await flush();
    expect($(el, '.empty-title').textContent).toBe('No meetings this week');
    $(el, '.this-week').click();
    await flush();
    expect($(el, '.week-label').textContent).toBe('This week');
  });

  it('adds a meeting as a task once, and shows it was added', async () => {
    const el = await mount();
    $(el, '.add-task[data-id="b"]').click();
    await flush();
    const tasks = await store.listItems('day', '2026-12-16');
    expect(tasks.map((t) => [t.text, t.startTime, t.meetingId])).toEqual([['Stand-up', '09:00', 'b']]);
    expect($(el, '.add-task[data-id="b"]')).toBeNull();
    expect(texts(el, '.task-added')).toEqual(['✓ Task added']);
  });

  it('follows the first day of the week from Settings', async () => {
    await store.saveSettings({ id: 's', updatedAt: 1, deleted: false, weekStart: 0 });
    const el = await mount();
    expect($(el, '.range').textContent).toBe('13 Dec – 19 Dec · 3 meetings');
  });

  it('moves or hides a meeting', async () => {
    const el = await mount();
    const select = $(el, '.place[data-id="b"]');
    select.value = 'hidden';
    select.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect((await store.listMeetings('2026-12-16', '2026-12-16')).find((m) => m.id === 'b').placement).toBe('hidden');
  });
});
