import { createElement } from 'lwc';
import Timetable from 'app/timetable';
import { getStore } from 'data/store';
import { ensureBlockIds } from 'data/model';
import { SEED } from 'data/seed';

jest.mock('data/store', () => {
  const store = { saveSchedule: jest.fn(() => Promise.resolve()) };
  return { getStore: () => store };
});

// Store calls and LWC re-renders all settle as microtasks.
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const titles = (el) => [...el.shadowRoot.querySelectorAll('.item .title')].map((t) => t.textContent);

const schedule = { ...ensureBlockIds(SEED), id: 'v1', effectiveFrom: '2026-12-13' };

function mount() {
  const el = createElement('app-timetable', { is: Timetable });
  el.schedule = schedule;
  el.today = '2026-12-14';
  document.body.appendChild(el);
  return el;
}

beforeEach(() => {
  // Monday 14 Dec 2026, 9:00 AM
  jest.useFakeTimers({ now: new Date(2026, 11, 14, 9, 0) });
  getStore().saveSchedule.mockClear();
});

afterEach(() => {
  jest.useRealTimers();
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('app-timetable', () => {
  it("lists today's blocks in time order, and another day's when its chip is tapped", async () => {
    const el = mount();
    expect($(el, '.label').textContent).toBe('Monday');
    expect(titles(el).slice(0, 2)).toEqual(['Wake up', 'Banana, washroom, get ready']);
    expect(titles(el)).toContain('Run');

    $(el, '[data-day="0"]').click();
    await flush();
    expect($(el, '.label').textContent).toBe('Sunday');
    expect(titles(el)[0]).toBe('Slow morning');
    expect(titles(el)).not.toContain('Gym');
  });

  it('saves an edit as a new version from today, keeping the block key', async () => {
    const el = mount();
    const gym = schedule.blocks.find((b) => b.key === 'gym');
    $(el, `[data-id="${gym.id}"]`).click();
    await flush();

    const form = $(el, 'app-block-form');
    form.dispatchEvent(new CustomEvent('save', { detail: { ...gym, title: 'Weights', start: '08:00' } }));
    await flush();

    const saved = getStore().saveSchedule.mock.calls[0][0];
    expect(saved.id).not.toBe('v1');
    expect(saved.effectiveFrom).toBe('2026-12-14');
    expect(saved.blocks.find((b) => b.id === gym.id)).toMatchObject({ key: 'gym', title: 'Weights', start: '08:00' });
    expect($(el, 'app-block-form')).toBeNull();
    expect($(el, '.message').textContent).toBe('Saved “Weights”.');
  });

  it('adds a new block for the selected day', async () => {
    const el = mount();
    $(el, '.add').click();
    await flush();
    const form = $(el, 'app-block-form');
    expect(form.block.days).toEqual([1]);
    form.dispatchEvent(new CustomEvent('save', {
      detail: { ...form.block, title: 'Read', start: '23:00', end: '23:15' }
    }));
    await flush();
    const saved = getStore().saveSchedule.mock.calls[0][0];
    expect(saved.blocks).toHaveLength(schedule.blocks.length + 1);
    expect(saved.blocks.at(-1)).toMatchObject({ title: 'Read', days: [1] });
  });

  it('deletes only that row from the new version', async () => {
    const el = mount();
    const temple = schedule.blocks.find((b) => b.key === 'temple' && b.days.includes(1));
    $(el, `[data-id="${temple.id}"]`).click();
    await flush();
    $(el, 'app-block-form').dispatchEvent(new CustomEvent('delete', { detail: { id: temple.id } }));
    await flush();
    const saved = getStore().saveSchedule.mock.calls[0][0];
    expect(saved.blocks.some((b) => b.id === temple.id)).toBe(false);
    expect(saved.blocks.filter((b) => b.key === 'temple')).toHaveLength(1);
    expect(schedule.blocks.some((b) => b.id === temple.id)).toBe(true);
  });

  it('closes the form on cancel without saving, and fires close on back', async () => {
    const el = mount();
    $(el, '.add').click();
    await flush();
    $(el, 'app-block-form').dispatchEvent(new CustomEvent('cancel'));
    await flush();
    expect($(el, 'app-block-form')).toBeNull();
    expect(getStore().saveSchedule).not.toHaveBeenCalled();

    const onClose = jest.fn();
    el.addEventListener('close', onClose);
    $(el, '.link').click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('repeat dates', () => {
  const metaOf = (el, title) => [...el.shadowRoot.querySelectorAll('.item')]
    .find((i) => i.querySelector('.title').textContent === title).querySelector('.meta').textContent;

  it('labels blocks that end, start later or have ended, and still lists them', async () => {
    const blocks = schedule.blocks.map((b) => (b.key === 'gym' ? { ...b, endDate: '2027-03-31' }
      : b.key === 'lunch' ? { ...b, startDate: '2027-01-01' }
      : b.key === 'dinner' ? { ...b, endDate: '2026-12-01' } : b));
    const el = createElement('app-timetable', { is: Timetable });
    el.schedule = { ...schedule, blocks };
    el.today = '2026-12-14';
    document.body.appendChild(el);
    await flush();
    expect(metaOf(el, 'Gym')).toMatch(/· Until 31 Mar$/);
    expect(metaOf(el, 'Lunch')).toMatch(/· From 1 Jan$/);
    expect(metaOf(el, 'Dinner')).toMatch(/· Ended 1 Dec$/);
    expect(metaOf(el, 'Breakfast')).not.toMatch(/Until|From|Ended/);
  });

  it('starts a new block today', async () => {
    const el = mount();
    $(el, '.add').click();
    await flush();
    expect($(el, 'app-block-form').block.startDate).toBe('2026-12-14');
  });
});
