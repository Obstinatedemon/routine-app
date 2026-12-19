import { createElement } from 'lwc';
import Timetable from 'app/timetable';
import { getStore } from 'data/store';
import { ensureBlockIds } from 'data/model';
import { SEED } from 'data/seed';

jest.mock('data/store', () => {
  const store = {
    saveSchedule: jest.fn(() => Promise.resolve()),
    getSchedule: jest.fn(),
    listSchedules: jest.fn(),
    getSettings: jest.fn(() => Promise.resolve(null)),
    listBlockItems: jest.fn(() => Promise.resolve([])),
    listMeetings: jest.fn(() => Promise.resolve([])),
    // The Day view of today shows the full day (RT-108).
    listBlockLogs: jest.fn(() => Promise.resolve([])),
    listBlockChecks: jest.fn(() => Promise.resolve([])),
    listDayPlans: jest.fn(() => Promise.resolve([])),
    saveItem: jest.fn(() => Promise.resolve()),
    remove: jest.fn(() => Promise.resolve()),
    subscribe: jest.fn(() => () => {})
  };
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
  getStore().listSchedules.mockResolvedValue([schedule]);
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
    form.dispatchEvent(new CustomEvent('save', { detail: { ...gym, title: 'Weights', start: '08:00', applyFrom: '2026-12-14' } }));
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
    el.addBlock();
    await flush();
    const form = $(el, 'app-block-form');
    expect(form.block.days).toEqual([1]);
    form.dispatchEvent(new CustomEvent('save', {
      detail: { ...form.block, title: 'Read', start: '23:00', end: '23:15', applyFrom: '2026-12-14' }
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
    $(el, 'app-block-form').dispatchEvent(new CustomEvent('delete', { detail: { id: temple.id, applyFrom: '2026-12-14' } }));
    await flush();
    const saved = getStore().saveSchedule.mock.calls[0][0];
    expect(saved.blocks.some((b) => b.id === temple.id)).toBe(false);
    expect(saved.blocks.filter((b) => b.key === 'temple')).toHaveLength(1);
    expect(schedule.blocks.some((b) => b.id === temple.id)).toBe(true);
  });

  it('closes the form on cancel without saving; the tabs replace the back link (RT-105)', async () => {
    const el = mount();
    el.addBlock();
    await flush();
    $(el, 'app-block-form').dispatchEvent(new CustomEvent('cancel'));
    await flush();
    expect($(el, 'app-block-form')).toBeNull();
    expect(getStore().saveSchedule).not.toHaveBeenCalled();

    expect([...el.shadowRoot.querySelectorAll('.link')].map((l) => l.textContent)).not.toContain('‹ Today');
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
    el.addBlock();
    await flush();
    expect($(el, 'app-block-form').block.startDate).toBe('2026-12-14');
  });
});

describe('changes from a chosen date', () => {
  const gymOf = (v) => v.blocks.find((b) => b.key === 'gym');
  const planned = {
    ...schedule, id: 'v2', effectiveFrom: '2026-12-21',
    blocks: schedule.blocks.map((b) => (b.key === 'gym' ? { ...b, title: 'Weights' } : b))
  };

  it('saves a change from a later date, without touching today', async () => {
    const el = mount();
    await flush();
    $(el, `[data-id="${gymOf(schedule).id}"]`).click();
    await flush();
    $(el, 'app-block-form').dispatchEvent(new CustomEvent('save', {
      detail: { ...gymOf(schedule), start: '07:00', applyFrom: '2026-12-21' }
    }));
    await flush();
    const saved = getStore().saveSchedule.mock.calls.map((c) => c[0]);
    expect(saved).toHaveLength(1);
    expect(saved[0].effectiveFrom).toBe('2026-12-21');
    expect(gymOf(saved[0]).start).toBe('07:00');
    expect($(el, '.message').textContent).toBe('Saved “Gym”, from Mon 21 Dec.');
  });

  it('shows a planned change and opens it for editing from its date', async () => {
    getStore().listSchedules.mockResolvedValue([schedule, planned]);
    const el = mount();
    await flush();
    expect($(el, '.planned span').textContent).toBe('A change starts on Mon 21 Dec.');
    expect(titles(el)).toContain('Gym');
    $(el, '.planned button').click();
    await flush();
    expect($(el, '.planned span').textContent).toBe('Showing the timetable from Mon 21 Dec.');
    expect(titles(el)).toContain('Weights');
    $(el, `[data-id="${gymOf(planned).id}"]`).click();
    await flush();
    expect($(el, 'app-block-form').applyFrom).toBe('2026-12-21');
    expect($(el, 'app-block-form').block.title).toBe('Weights');
  });

  it('carries a change from today into the planned one', async () => {
    getStore().listSchedules.mockResolvedValue([schedule, planned]);
    const el = mount();
    await flush();
    $(el, `[data-id="${gymOf(schedule).id}"]`).click();
    await flush();
    $(el, 'app-block-form').dispatchEvent(new CustomEvent('save', {
      detail: { ...gymOf(schedule), start: '07:00', applyFrom: '2026-12-14' }
    }));
    await flush();
    const saved = getStore().saveSchedule.mock.calls.map((c) => c[0]);
    expect(saved.map((v) => v.effectiveFrom)).toEqual(['2026-12-14', '2026-12-21']);
    expect(gymOf(saved[1])).toMatchObject({ title: 'Weights', start: '07:00' });
  });

  it('shows no planned line when there is none', async () => {
    const el = mount();
    await flush();
    expect($(el, '.planned')).toBeNull();
  });
});

describe('app-timetable: week start (RT-88)', () => {
  const chips = (el) => [...el.shadowRoot.querySelectorAll('[data-day]')].map((c) => c.dataset.day).join('');
  it('always starts the week on Monday, whatever an old setting says', async () => {
    getStore().getSettings.mockResolvedValue({ weekStart: 6 });
    const el = mount();
    await flush();
    expect(chips(el)).toBe('1234560');
    getStore().getSettings.mockResolvedValue(null);
  });
});

describe('app-timetable: any week (RT-85)', () => {
  const click = async (el, sel) => { $(el, sel).click(); await flush(); };
  const week = (el) => [...el.shadowRoot.querySelectorAll('.week-text > *')].map((n) => n.textContent);
  const nums = (el) => [...el.shadowRoot.querySelectorAll('.chip .num')].map((n) => n.textContent).join(' ');
  const gymId = schedule.blocks.find((b) => b.key === 'gym').id;
  const entry = (el, title) => [...el.shadowRoot.querySelectorAll('.entry')].find((e) => e.querySelector('.title').textContent === title);

  beforeEach(() => {
    getStore().listBlockItems.mockClear();
    getStore().saveItem.mockClear();
    getStore().remove.mockClear();
  });

  it('starts on this week with dates on the chips, and steps a week at a time', async () => {
    const el = mount();
    await flush();
    expect(week(el)).toEqual(['This week', '14–20 Dec']);
    expect(nums(el)).toBe('14 15 16 17 18 19 20');
    expect($(el, '[data-day="1"]').getAttribute('aria-label')).toBe('Monday 14 Dec, today');
    expect($(el, '[data-day="1"]').classList.contains('today')).toBe(true);
    expect($(el, '.date').textContent).toBe('14 December 2026');
    expect($(el, '.jump .link')).toBeNull();
    await click(el, '[aria-label="Next week"]');
    expect(week(el)).toEqual(['Next week', '21–27 Dec']);
    expect($(el, '.date').textContent).toBe('21 December 2026'); // the same weekday
    expect(getStore().listBlockItems).toHaveBeenLastCalledWith('2026-12-21');
    await click(el, '[aria-label="Next week"]');
    expect(week(el)).toEqual(['28 Dec 2026 – 3 Jan 2027']);
    await click(el, '.jump .link');
    expect(week(el)).toEqual(['This week', '14–20 Dec']);
    await click(el, '[aria-label="Previous week"]');
    await click(el, '[aria-label="Previous week"]');
    expect(week(el)).toEqual(['30 Nov – 6 Dec']);
  });

  it('opens the date picker from the month title, with the view switch beside it (RT-112)', async () => {
    const el = mount();
    await flush();
    const label = $(el, '.bar .month-pick');
    expect(label.querySelector('.month').textContent).toBe('December 2026');
    expect(label.querySelector('.month').getAttribute('role')).toBe('heading');
    expect(label.querySelector('.sr-only').textContent).toBe(', go to a date');
    expect([...el.shadowRoot.querySelectorAll('.bar .seg button')].map((b) => b.textContent)).toEqual(['Agenda', 'Day']);
    expect($(el, '.add')).toBeNull(); // the app's + button adds blocks now
    const input = label.querySelector('input[name="goto"]');
    input.showPicker = jest.fn();
    input.click();
    expect(input.showPicker).toHaveBeenCalled();
    input.showPicker = () => { throw new Error('not allowed'); };
    expect(() => input.click()).not.toThrow();
  });

  it('goes to the week and day of a picked date, as far as next month', async () => {
    const el = mount();
    await flush();
    const input = $(el, 'input[name="goto"]');
    expect(input.value).toBe('2026-12-14');
    input.value = '2027-01-13';
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect(week(el)).toEqual(['11–17 Jan 2027']);
    expect($(el, '.label').textContent).toBe('Wednesday');
    expect($(el, '.date').textContent).toBe('13 January 2027');
    input.value = '';
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect(week(el)).toEqual(['11–17 Jan 2027']); // a cleared field changes nothing
  });

  it('a past week is view only', async () => {
    const el = mount();
    await flush();
    await click(el, '[aria-label="Previous week"]');
    expect(week(el)).toEqual(['Last week', '7–13 Dec']);
    expect($(el, '.readonly').textContent).toBe('A past week is view only.');
    el.addBlock(); // the app's + button
    await flush();
    expect($(el, 'app-block-form')).toBeNull();
    expect($(el, '.message').textContent).toContain('A past week is view only');
    expect($(el, 'button.item')).toBeNull();
    expect($(el, '.item.static')).not.toBeNull();
  });

  it('a change made on a later week starts on that week’s first day', async () => {
    const el = mount();
    await flush();
    await click(el, '[aria-label="Next week"]');
    el.addBlock();
    await flush();
    expect($(el, 'app-block-form').applyFrom).toBe('2026-12-21');
    expect($(el, 'app-block-form').block.startDate).toBe('2026-12-21');
    $(el, 'app-block-form').dispatchEvent(new CustomEvent('cancel'));
    await flush();
    await click(el, `[data-id="${gymId}"]`);
    expect($(el, 'app-block-form').applyFrom).toBe('2026-12-21');
    $(el, 'app-block-form').dispatchEvent(new CustomEvent('cancel'));
    await flush();
    await click(el, '.jump .link');
    await click(el, `[data-id="${gymId}"]`);
    expect($(el, 'app-block-form').applyFrom).toBe('2026-12-14');
  });

  it('each week shows the timetable in effect then', async () => {
    const planned = { ...schedule, id: 'v2', effectiveFrom: '2026-12-21',
      blocks: schedule.blocks.map((b) => (b.key === 'gym' ? { ...b, title: 'Weights' } : b)) };
    getStore().listSchedules.mockResolvedValue([schedule, planned]);
    const el = mount();
    await flush();
    expect(titles(el)).toContain('Gym');
    await click(el, '[aria-label="Next week"]');
    expect(titles(el)).toContain('Weights');
    expect($(el, '.planned span').textContent).toBe('Showing the timetable from Mon 21 Dec.');
    await click(el, '.planned button');
    expect(week(el)[0]).toBe('This week');
    expect(titles(el)).toContain('Gym');
  });

  const form = (el) => $(el, 'app-block-form');
  const formPart = (el, sel) => form(el).shadowRoot.querySelector(sel);

  it('adds a task for one date in the block editor, shows it under the block, and removes it (RT-87)', async () => {
    const el = mount();
    await flush();
    await click(el, '[aria-label="Next week"]');
    expect($(el, '.day-task-open')).toBeNull(); // no add button on the timetable
    await click(el, `[data-id="${gymId}"]`);
    expect(form(el).dayLabel).toBe('Mon 21 Dec');
    expect(formPart(el, 'h3:nth-of-type(2)').textContent).toBe('Only on Mon 21 Dec');
    const input = formPart(el, '.day-task-input');
    expect(input.getAttribute('aria-label')).toBe('Add a task for Mon 21 Dec only');
    input.value = '   ';
    formPart(el, '.day-task-add button').click();
    await flush();
    expect(getStore().saveItem).not.toHaveBeenCalled();
    input.value = ' Bring towel ';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    await flush();
    const saved = getStore().saveItem.mock.calls[0][0];
    expect(saved).toMatchObject({ scope: 'block', scopeKey: '2026-12-21|gym', date: '2026-12-21', blockKey: 'gym', category: 'gym', text: 'Bring towel', done: false });
    expect(input.value).toBe('');
    expect(form(el)).not.toBeNull(); // the editor stays open; the block itself is not saved
    expect([...form(el).shadowRoot.querySelectorAll('.day-task-text')].map((t) => t.textContent)).toEqual(['Bring towel']);
    formPart(el, '.day-task-remove').click();
    await flush();
    expect(getStore().remove).toHaveBeenCalledWith('items', saved.id);
    expect(formPart(el, '.day-tasks')).toBeNull();
    form(el).dispatchEvent(new CustomEvent('cancel'));
    await flush();
    expect($(el, '.message').textContent).toBe('Added “Bring towel” to Gym on Mon 21 Dec only.');
    expect(entry(el, 'Gym').querySelector('.day-tasks')).toBeNull();
  });

  it('shows a date’s block tasks under the block with its date, without buttons (RT-87)', async () => {
    getStore().listBlockItems.mockImplementation(async (date) => (date === '2026-12-21'
      ? [{ id: 'i1', blockKey: 'gym', text: 'Bring towel', done: false, deleted: false }] : []));
    const el = mount();
    await flush();
    await click(el, '[aria-label="Next week"]');
    const task = entry(el, 'Gym').querySelector('.day-task');
    expect(task.querySelector('.day-task-text').textContent).toBe('Bring towel');
    expect(task.querySelector('.day-task-tag').textContent).toBe('21 Dec');
    expect(task.querySelector('button')).toBeNull();
    await click(el, `[data-id="${gymId}"]`);
    expect(form(el).dayTasks).toEqual([{ id: 'i1', text: 'Bring towel', removeLabel: 'Remove Bring towel' }]);
    getStore().listBlockItems.mockImplementation(async () => []);
  });

  it('offers no one-date tasks for a new block', async () => {
    const el = mount();
    await flush();
    el.addBlock();
    await flush();
    expect(form(el).dayLabel).toBe('');
    expect(formPart(el, '.day-task-add')).toBeNull();
  });

  it('lists that date’s block tasks from the store, and offers none on a past day', async () => {
    getStore().listBlockItems.mockImplementation(async (date) => (date === '2026-12-14'
      ? [{ id: 'i1', blockKey: 'gym', text: 'Old task', done: true, deleted: false }] : []));
    const el = createElement('app-timetable', { is: Timetable });
    el.schedule = schedule;
    el.today = '2026-12-16'; // a Wednesday
    document.body.appendChild(el);
    await flush();
    await click(el, '[data-day="1"]'); // Monday 14 Dec, before today
    expect($(el, '.date').textContent).toBe('14 December 2026');
    expect(entry(el, 'Gym').querySelector('.day-task').className).toContain('done');
    expect($(el, '.readonly')).toBeNull(); // this week can still change from today
    await click(el, `[data-id="${gymId}"]`);
    expect($(el, 'app-block-form').dayLabel).toBe(''); // no tasks for a past day
    getStore().listBlockItems.mockImplementation(async () => []);
  });

  it('a week that ends today can still change, and today takes tasks for itself', async () => {
    const el = createElement('app-timetable', { is: Timetable });
    el.schedule = schedule;
    el.today = '2026-12-20'; // a Sunday, the last day of the week
    document.body.appendChild(el);
    await flush();
    expect(week(el)).toEqual(['This week', '14–20 Dec']);
    expect($(el, '.readonly')).toBeNull();
    await click(el, '[data-day="0"]');
    expect($(el, '.date').textContent).toBe('20 December 2026');
    await click(el, 'button.item');
    expect($(el, 'app-block-form').dayLabel).toBe('Sun 20 Dec');
  });

  it('goes to a date late in a week without overshooting it', async () => {
    const el = mount();
    await flush();
    const input = $(el, 'input[name="goto"]');
    input.value = '2027-01-17'; // a Sunday
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect(week(el)).toEqual(['11–17 Jan 2027']);
  });

  it('keeps the tasks of the date on show when an older answer comes late', async () => {
    let release;
    getStore().listBlockItems.mockImplementation((date) => (date === '2026-12-21'
      ? new Promise((resolve) => { release = () => resolve([{ id: 'late', blockKey: 'gym', text: 'Late', deleted: false }]); })
      : Promise.resolve([])));
    const el = mount();
    await flush();
    await click(el, '[aria-label="Next week"]');
    await click(el, '[aria-label="Next week"]');
    release();
    await flush();
    expect(el.shadowRoot.querySelector('.day-task')).toBeNull();
    getStore().listBlockItems.mockImplementation(async () => []);
  });

  it('Back returns to this week, then lets the shell go back', async () => {
    const el = mount();
    await flush();
    await click(el, '[aria-label="Next week"]');
    await click(el, `[data-id="${gymId}"]`);
    expect(el.back()).toBe(true);
    await flush();
    expect($(el, 'app-block-form')).toBeNull();
    expect(el.back()).toBe(true);
    await flush();
    expect(week(el)[0]).toBe('This week');
    expect(el.back()).toBe(false);
  });
});

describe('app-timetable: timetable file (RT-72)', () => {
  const backup = require('data/backup');
  const pick = async (el, text) => {
    const input = $(el, '.import-tt');
    Object.defineProperty(input, 'files', { value: [{ text: async () => text }], configurable: true });
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
  };
  const file = JSON.stringify({ app: 'routine', kind: 'timetable', version: 1, versions: [{ effectiveFrom: '2026-12-01', dayDetails: {},
    blocks: [{ id: 'x', key: 'gym', title: 'Gym', start: '07:00', days: [1] }, { id: 'y', key: 'read', title: 'Read', start: '21:00', days: [1, 2] }] }] });

  it('saves the timetable to a file', async () => {
    const save = jest.spyOn(backup, 'saveBackup').mockResolvedValue('Documents/routine-timetable-2026-12-14.json');
    const el = mount();
    await flush();
    expect($(el, '.file-card')).toBeNull(); // nothing at the bottom any more (RT-98)
    expect($(el, '.export-tt')).toBeNull();
    $(el, '.more').click();
    await flush();
    expect($(el, '.more').getAttribute('aria-expanded')).toBe('true');
    $(el, '.export-tt').click();
    await flush();
    expect($(el, '.more-menu')).toBeNull();
    expect(save.mock.calls[0][0]).toBe('routine-timetable-2026-12-14.json');
    expect(save.mock.calls[0][1]).toMatchObject({ kind: 'timetable' });
    expect($(el, '.message').textContent).toBe('Timetable saved to Documents/routine-timetable-2026-12-14.json.');
  });

  it('previews a file, imports it from a chosen date, and Cancel or a bad file saves nothing', async () => {
    getStore().getSchedule.mockResolvedValue(schedule);
    const imp = jest.spyOn(backup, 'importTimetable').mockResolvedValue({});
    const el = mount();
    await flush();
    await pick(el, 'nope');
    expect($(el, '[role="alert"]').textContent).toBe('That file isn’t a Routine timetable.');
    await pick(el, file);
    expect($(el, '.tt-preview').textContent).toBe('2 blocks in this timetable.');
    expect($(el, '.tt-days').textContent).toBe('Mon 2 · Tue 1 · Wed 0 · Thu 0 · Fri 0 · Sat 0 · Sun 0');
    expect($(el, '.tt-changes').textContent).toMatch(/^New: Read\. Changed: Gym\. Removed: /);
    expect($(el, '.tt-date').value).toBe('2026-12-14');
    $(el, '.tt-cancel').click();
    await flush();
    expect($(el, '.tt-preview')).toBeNull();
    await pick(el, file);
    const date = $(el, '.tt-date');
    date.value = '2026-12-01'; // before today: today instead
    date.dispatchEvent(new CustomEvent('change'));
    date.value = '2026-12-21';
    date.dispatchEvent(new CustomEvent('change'));
    await flush();
    $(el, '.tt-go').click();
    await flush();
    expect(imp).toHaveBeenCalledWith(getStore(), expect.objectContaining({ blocks: expect.any(Array) }), '2026-12-21');
    expect($(el, '.message').textContent).toBe('Timetable imported, from Mon 21 Dec.');
    expect(getStore().listSchedules).toHaveBeenCalled();
  });

  it('opens the file picker from the ⋮ menu beside Add block (RT-98)', async () => {
    const el = mount();
    await flush();
    const opened = jest.fn();
    $(el, '.import-tt').click = opened;
    $(el, '.more').click();
    await flush();
    $(el, '.load-tt').click();
    await flush();
    expect(opened).toHaveBeenCalledTimes(1);
    expect($(el, '.more-menu')).toBeNull();
  });
});

describe('meetings in the week (RT-104)', () => {
  const meeting = (id, date, start, title, extra = {}) => ({ id, updatedAt: 1, deleted: false, source: 'phone', calendarId: 'c', eventId: id,
    date, start, end: '10:00', allDay: false, title, joinUrl: '', ...extra });

  it('marks days with meetings and lists the chosen day’s, apart from the blocks', async () => {
    getStore().listMeetings.mockImplementation((from, to) => Promise.resolve([
      meeting('m1', '2026-12-14', '09:30', 'Stand-up', { joinUrl: 'https://teams.microsoft.com/meet/9?p=a' }),
      meeting('m2', '2026-12-16', '09:00', 'Review'),
      meeting('m3', '2026-12-14', '08:00', 'Hidden one', { placement: 'hidden' })
    ].filter((m) => m.date >= from && m.date <= to)));
    const el = mount();
    await flush();
    await flush();
    const dots = [...el.shadowRoot.querySelectorAll('.chip')].filter((c) => c.querySelector('.m-dot:not(.none)')).map((c) => c.dataset.day);
    expect(dots).toEqual(['1', '3']);
    expect([...el.shadowRoot.querySelectorAll('.tt-m-title')].map((t) => t.textContent)).toEqual(['Stand-up']);
    expect($(el, '.tt-m-head').textContent).toMatch(/^Meetings · 1 meeting/);
    expect($(el, '.tt-m-join').getAttribute('href')).toBe('https://teams.microsoft.com/meet/9?p=a');
    expect(getStore().saveSchedule).not.toHaveBeenCalled();
  });

  it('shows no meetings part on a day without any', async () => {
    getStore().listMeetings.mockResolvedValue([]);
    const el = mount();
    await flush();
    expect($(el, '.tt-meetings')).toBeNull();
  });
});

describe('calendar views (RT-108)', () => {
  const meeting = (id, date, start, end, title, extra = {}) => ({ id, updatedAt: 1, deleted: false, source: 'phone', calendarId: 'c', eventId: id,
    date, start, end, allDay: false, title, joinUrl: '', ...extra });
  const titles = (el) => [...el.shadowRoot.querySelectorAll('.list > li')].map((li) => (li.querySelector('.title') || li.querySelector('.tt-m-title')).textContent);
  const press = async (el, sel) => { $(el, sel).click(); await flush(); };
  const swipe = async (el, from, to) => {
    const card = $(el, '.day-card');
    const start = new CustomEvent('touchstart');
    start.touches = [{ clientX: from, clientY: 300 }];
    card.dispatchEvent(start);
    const end = new CustomEvent('touchend');
    end.changedTouches = [{ clientX: to, clientY: 305 }];
    card.dispatchEvent(end);
    await flush();
  };

  beforeEach(() => {
    getStore().listMeetings.mockImplementation((from, to) => Promise.resolve([
      meeting('m1', '2026-12-14', '09:30', '10:00', 'Stand-up', { joinUrl: 'https://meet.google.com/a-b-c' })
    ].filter((m) => m.date >= from && m.date <= to)));
  });

  it('shows the month and lists blocks and meetings together by time, with the meeting’s length', async () => {
    const el = mount();
    await flush();
    await flush();
    expect($(el, '.month').textContent).toBe('December 2026');
    const list = titles(el);
    expect(list).toContain('Stand-up');
    const meet = [...el.shadowRoot.querySelectorAll('.list > li.meeting')][0];
    expect(meet.querySelector('.start').textContent).toBe('9:30 AM');
    expect(meet.querySelector('.length').textContent).toBe('30 min');
    const gymAt = list.indexOf('Gym');
    expect(gymAt).toBeGreaterThanOrEqual(0);
    expect(list.indexOf('Stand-up')).toBeGreaterThan(gymAt); // Gym 8:30, stand-up 9:30
  });

  it('filters to routine or meetings only', async () => {
    const el = mount();
    await flush();
    await flush();
    await press(el, '[data-filter="meetings"]');
    expect(titles(el)).toEqual(['Stand-up']);
    expect($(el, '[data-filter="meetings"]').getAttribute('aria-pressed')).toBe('true');
    await press(el, '[data-filter="routine"]');
    expect(titles(el)).not.toContain('Stand-up');
    expect(titles(el)).toContain('Gym');
  });

  it('shows the Day view as today’s movable grid, and another day’s as view only', async () => {
    const el = mount();
    el.now = new Date(2026, 11, 14, 9, 0);
    await flush();
    await flush();
    await press(el, '[data-view="day"]');
    const day = $(el, 'app-day-list');
    expect(day).not.toBeNull();
    expect(day.embedded).toBe(true);
    expect(day.meetings).toEqual([{ id: 'm1', title: 'Stand-up', joinUrl: 'https://meet.google.com/a-b-c', startMin: 570, endMin: 600 }]);
    await press(el, '.chip[data-day="2"]');
    expect($(el, 'app-day-list')).toBeNull();
    const grid = $(el, 'app-day-calendar');
    expect(grid.viewOnly).toBe(true);
    expect(grid.blocks.length).toBeGreaterThan(0);
  });

  it('changes the day with a swipe, and the week at its edge', async () => {
    const el = mount();
    await flush();
    expect($(el, '.chip[aria-pressed="true"]').dataset.day).toBe('1'); // Monday 14 Dec
    await swipe(el, 300, 100); // left: next day
    expect($(el, '.chip[aria-pressed="true"]').dataset.day).toBe('2');
    await swipe(el, 100, 300); // right: back
    await swipe(el, 100, 300); // right again: Sunday, the week before
    expect($(el, '.chip[aria-pressed="true"]').dataset.day).toBe('0');
    expect($(el, '.date').textContent).toBe('13 December 2026');
    expect($(el, '.week-text strong').textContent).toBe('Last week');
    await swipe(el, 100, 130); // too short: nothing
    expect($(el, '.date').textContent).toBe('13 December 2026');
    await press(el, '.today-btn');
    expect($(el, '.date').textContent).toBe('14 December 2026');
    expect($(el, '.today-btn')).toBeNull();
  });
});

describe('app-timetable: as on the design (RT-112)', () => {
  const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  const $ = (el, sel) => el.shadowRoot.querySelector(sel);
  const make = async (today) => {
    const el = createElement('app-timetable', { is: Timetable });
    el.schedule = ensureBlockIds({ ...SEED });
    el.today = today;
    document.body.appendChild(el);
    await flush();
    return el;
  };

  it('heads the day with Today or Tomorrow, in the accent on today', async () => {
    const el = await make('2026-12-14');
    expect($(el, '.day-head').textContent).toBe('Today · Monday14 December 2026');
    expect($(el, '.day-card').classList.contains('is-today')).toBe(true);
    $(el, '[data-day="2"]').click();
    await flush();
    expect($(el, '.rel').textContent).toBe('Tomorrow · ');
    expect($(el, '.day-card').classList.contains('is-today')).toBe(false);
    $(el, '[data-day="3"]').click();
    await flush();
    expect($(el, '.rel')).toBeNull();
  });

  it('tells the app when the block form opens and closes', async () => {
    const el = await make('2026-12-14');
    const seen = [];
    el.addEventListener('editingchange', (e) => seen.push(e.detail.editing));
    el.addBlock();
    await flush();
    expect(seen).toEqual([true]);
    el.back();
    await flush();
    expect(seen).toEqual([true, false]);
  });
});
