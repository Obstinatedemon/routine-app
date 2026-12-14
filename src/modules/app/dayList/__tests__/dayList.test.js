import { createElement } from 'lwc';
import DayList from 'app/dayList';
import { SEED } from 'data/seed';
import { blocksForDate, ensureBlockIds } from 'data/model';
import { getStore } from 'data/store';
import { forgetStreakCache } from 'data/streaks';

const schedule = ensureBlockIds(SEED);
// Store calls and LWC re-renders all settle as microtasks.
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const monday930 = new Date(2026, 11, 14, 9, 30);

async function mount(now = monday930) {
  const el = createElement('app-day-list', { is: DayList });
  el.schedule = schedule;
  el.now = now;
  document.body.appendChild(el);
  await flush();
  return el;
}

const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const all = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const rowFor = (el, title) => all(el, '.line').find((l) => l.querySelector('.title').firstChild.textContent === title);

beforeEach(() => localStorage.clear());
afterEach(() => {
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('app-day-list', () => {
  it('lists every block of the day in time order, with time, length and category', async () => {
    const el = await mount();
    const titles = all(el, '.title').map((t) => t.firstChild.textContent);
    expect(titles[0]).toBe('Wake up');
    expect(titles).toContain('Learning block 1 (deep work)');
    expect(titles).toEqual(blocksForDate(schedule, monday930).map((b) => b.title)); // every Monday block
    const gym = rowFor(el, 'Gym');
    expect(gym.querySelector('.time').textContent).toBe('8:30 AM');
    expect(gym.querySelector('.meta').textContent).toBe('8:30 AM–10:30 AM · 2 h · Gym');
    expect(rowFor(el, 'Temple time').querySelector('.meta').textContent).toContain('optional');
  });

  it('shows done, skipped, now and pending blocks differently, not by colour alone', async () => {
    await getStore().setBlockStatus('2026-12-14', 'wake', 'done');
    await getStore().setBlockStatus('2026-12-14', 'ready', 'skipped');
    const el = await mount();

    const chip = (title) => (rowFor(el, title).querySelector('.chip') || {}).textContent;
    expect(chip('Wake up')).toBe('Done ✓');
    expect(chip('Banana, washroom, get ready')).toBe('Skipped');
    expect(chip('Gym')).toBe('Now');
    expect(chip('Lunch')).toBeUndefined();

    expect(rowFor(el, 'Banana, washroom, get ready').querySelector('.row').className).toContain('is-skipped');
    expect(rowFor(el, 'Gym').querySelector('.row').className).toContain('is-now');
    // Screen readers hear the status with the title.
    expect(rowFor(el, 'Wake up').querySelector('.sr-only').textContent).toBe(', done');
  });

  it('updates when a block is marked from Today', async () => {
    const el = await mount();
    await getStore().setBlockStatus('2026-12-14', 'gym', 'done');
    await flush();
    expect(rowFor(el, 'Gym').querySelector('.chip').textContent).toBe('Done ✓');
  });

  it('filters by category, offering only the categories of the day', async () => {
    const el = await mount();
    const options = all(el, 'option').map((o) => o.textContent);
    expect(options[0]).toBe('All categories');
    expect(options).toContain('Meals');
    expect(options).not.toContain('Gym, Running'); // one option per category

    const select = $(el, 'select');
    select.value = 'meal';
    select.dispatchEvent(new CustomEvent('change'));
    await flush();
    const titles = all(el, '.title').map((t) => t.firstChild.textContent);
    expect(titles).toEqual(['Breakfast', 'Lunch', 'Pre-run snack', 'Recover', 'Dinner']);
  });

  it('says so when a category has no blocks', async () => {
    const el = await mount(new Date(2026, 11, 13, 9, 30)); // Sunday: no gym block
    const select = $(el, 'select');
    expect(all(el, 'option').map((o) => o.value)).not.toContain('gym');
    select.value = 'run';
    select.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect(all(el, '.title').map((t) => t.firstChild.textContent)).toEqual(['Long easy run']);
  });

  it('goes back to Today', async () => {
    const el = await mount();
    const onClose = jest.fn();
    el.addEventListener('close', onClose);
    $(el, '.back').click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('objective progress', () => {
  it('shows how many objectives are ticked today', async () => {
    await getStore().setBlockChecks('2026-12-14', 'gym', ['o1', 's1']);
    const el = createElement('app-day-list', { is: DayList });
    el.schedule = { ...schedule, blocks: schedule.blocks.map((b) => (b.key === 'gym' ? { ...b, objectives: [
  { id: 'o1', text: 'Warm-up' },
  { id: 'o2', text: 'Lifting', subs: [{ id: 's1', text: 'Squats' }] }
] } : b)) };
    el.now = monday930;
    document.body.appendChild(el);
    await flush();
    expect(rowFor(el, 'Gym').querySelector('.meta').textContent).toContain('· 1 of 2 objectives');
    expect(rowFor(el, 'Lunch').querySelector('.meta').textContent).not.toContain('objectives');
  });
});

describe('remarks', () => {
  it('shows a block’s remark for the day', async () => {
    await getStore().setBlockStatus('2026-12-14', 'gym', 'done', 'Felt strong');
    const el = await mount();
    expect(rowFor(el, 'Gym').querySelector('.remark').textContent).toBe('Remark: Felt strong');
    expect(rowFor(el, 'Lunch').querySelector('.remark')).toBeNull();
  });
});

describe('repeat dates', () => {
  it('lists only blocks whose dates include the day', async () => {
    const el = createElement('app-day-list', { is: DayList });
    el.schedule = { ...schedule, blocks: schedule.blocks.map((b) => (b.key === 'gym' ? { ...b, startDate: '2026-12-15' } : b)) };
    el.now = monday930;
    document.body.appendChild(el);
    await flush();
    expect(rowFor(el, 'Gym')).toBeUndefined();
    el.now = new Date(2026, 11, 15, 9, 30);
    await flush();
    expect(rowFor(el, 'Gym')).toBeDefined();
  });
});

describe('app-day-list: streaks (RT-15)', () => {
  it('shows how many times in a row each block was done', async () => {
    const gym = { id: 'g1', key: 'gym', title: 'Gym', start: '08:30', end: '10:30', days: [1, 2, 3, 4, 5, 6], category: 'gym' };
    const v = { id: 'mini', updatedAt: 1, deleted: false, effectiveFrom: '2026-12-01', dayDetails: {}, blocks: [gym] };
    forgetStreakCache(getStore()); // earlier tests in this file used the same store
    await getStore().saveSchedule(v);
    for (const d of ['2026-12-11', '2026-12-12']) await getStore().setBlockStatus(d, 'gym', 'done');
    const el = createElement('app-day-list', { is: DayList });
    el.schedule = v;
    el.now = new Date(2026, 11, 14, 9, 30);
    document.body.appendChild(el);
    await new Promise((r) => setTimeout(r, 0)); // streaks read several times through the store
    expect(el.shadowRoot.querySelector('.meta').textContent).toBe('8:30 AM–10:30 AM · 2 h · Gym · 2 in a row');
  });
});

describe('app-day-list: a past day from History (RT-16)', () => {
  it('shows that day’s timetable and marks, with no Now, no streaks, and a way back to History', async () => {
    forgetStreakCache(getStore());
    const gym = { id: 'g1', key: 'gym', title: 'Gym', start: '08:30', end: '10:30', days: [1, 2, 3, 4, 5, 6], category: 'gym' };
    const v1 = { id: 'v1', updatedAt: 1, deleted: false, effectiveFrom: '2026-12-01', dayDetails: {}, blocks: [gym] };
    // A later version renamed the block: the past day still shows the old name.
    const v2 = { ...v1, id: 'v2', effectiveFrom: '2026-12-12', blocks: [{ ...gym, id: 'g2', title: 'Gym (new plan)' }] };
    await getStore().saveSchedule(v1);
    await getStore().saveSchedule(v2);
    await getStore().setBlockStatus('2026-12-10', 'gym', 'done');
    await getStore().setBlockStatus('2026-12-11', 'gym', 'done');
    const el = createElement('app-day-list', { is: DayList });
    el.schedule = v2;
    el.date = '2026-12-11';
    el.now = new Date(2026, 11, 14, 9, 30); // today, during gym
    document.body.appendChild(el);
    await new Promise((r) => setTimeout(r, 0));
    const $ = (sel) => el.shadowRoot.querySelector(sel);
    expect($('.title').textContent).toBe('Gym, done');
    expect($('.chip').textContent).toBe('Done ✓');
    expect($('.meta').textContent).toBe('8:30 AM–10:30 AM · 2 h · Gym'); // no "2 in a row"
    expect($('.back').textContent).toBe('‹ History');
    expect($('.is-now')).toBeNull();
  });
});
