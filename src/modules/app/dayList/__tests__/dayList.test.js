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
    expect(rowFor(el, 'Gym').querySelector('.meta').textContent).toContain('· 1 of 2 tasks');
    expect(rowFor(el, 'Lunch').querySelector('.meta').textContent).not.toContain('tasks');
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

describe('app-day-list: swap or skip for today only (RT-54)', () => {
  beforeEach(() => forgetStreakCache(getStore()));
  const titles = (el) => all(el, '.title').map((t) => t.firstChild.textContent);
  const click = async (node) => { node.click(); await flush(); };
  const keyOf = (el, title) => rowFor(el, title).querySelector('.row').dataset.key;

  it('⋯ shows Swap and Skip for a block, with the hint about today only', async () => {
    const el = await mount();
    expect($(el, '.hint').textContent).toContain('for today only');
    const more = rowFor(el, 'Gym').querySelector('.more');
    expect(more.getAttribute('aria-label')).toBe('Actions for Gym');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(rowFor(el, 'Gym').querySelector('.act.swap').getAttribute('tabindex')).toBe('-1');
    expect(rowFor(el, 'Gym').querySelector('.actions').classList.contains('hidden')).toBe(true);
    await click(more);
    expect(rowFor(el, 'Gym').querySelector('.actions').classList.contains('hidden')).toBe(false);
    expect(rowFor(el, 'Gym').querySelector('.more').getAttribute('aria-expanded')).toBe('true');
    expect(rowFor(el, 'Gym').querySelector('.act.swap').getAttribute('tabindex')).toBe('0');
    expect(rowFor(el, 'Gym').querySelector('.row').style.transform).toBe('translateX(-252px)');
  });

  it('swipe left opens the actions; a short swipe springs back', async () => {
    const el = await mount();
    const row = () => rowFor(el, 'Gym').querySelector('.row');
    const pointer = async (type, x) => { const e = new CustomEvent(type); e.clientX = x; row().dispatchEvent(e); await flush(); };
    await pointer('pointerdown', 300);
    await pointer('pointermove', 250);
    expect(row().style.transform).toBe('translateX(-50px)');
    await pointer('pointerup', 250);
    expect(row().style.transform).toBe('translateX(0px)');
    await pointer('pointerdown', 300);
    await pointer('pointermove', 150);
    await pointer('pointerup', 150);
    expect(rowFor(el, 'Gym').querySelector('.more').getAttribute('aria-expanded')).toBe('true');
  });

  it('Back closes the actions, then stops picking, then has nothing left to close (RT-76)', async () => {
    const el = await mount();
    await click(rowFor(el, 'Gym').querySelector('.more'));
    expect(el.back()).toBe(true);
    await flush();
    expect(rowFor(el, 'Gym').querySelector('.more').getAttribute('aria-expanded')).toBe('false');
    await click(rowFor(el, 'Gym').querySelector('.more'));
    await click(rowFor(el, 'Gym').querySelector('.act.swap'));
    expect($(el, '.picking')).not.toBeNull();
    expect(el.back()).toBe(true);
    await flush();
    expect($(el, '.picking')).toBeNull();
    expect(el.back()).toBe(false);
  });

  it('Swap asks which block, then trades their times for today only; Undo restores the day', async () => {
    const el = await mount();
    const before = titles(el);
    const gymKey = keyOf(el, 'Gym');
    await click(rowFor(el, 'Gym').querySelector('.more'));
    await click(rowFor(el, 'Gym').querySelector('.act.swap'));
    expect($(el, '.picking').textContent).toContain('Pick a block to swap with Gym');
    expect(rowFor(el, 'Gym').querySelector('.swap-here')).toBeNull();
    expect(rowFor(el, 'Gym').querySelector('.row').classList.contains('is-source')).toBe(true);
    const lunch = rowFor(el, 'Lunch');
    const lunchTime = lunch.querySelector('.time').textContent;
    await click(lunch.querySelector('.swap-here'));
    expect($(el, '.picking')).toBeNull();
    expect($(el, '.banner').textContent).toContain('Gym ⇄ Lunch swapped for Mon 14 Dec only.');
    expect(rowFor(el, 'Gym').querySelector('.time').textContent).toBe(lunchTime);
    expect(rowFor(el, 'Gym').querySelector('.chip').textContent).toBe('Swapped today');
    expect(rowFor(el, 'Gym').querySelector('.row').dataset.key).toBe(gymKey); // keeps its key, so its streak
    const [plan] = await getStore().listDayPlans('2026-12-14', '2026-12-14');
    expect(Object.keys(plan.times).sort()).toEqual([gymKey, keyOf(el, 'Lunch')].sort());
    expect(await getStore().listDayPlans('2026-12-15', '2026-12-31')).toEqual([]);

    await click($(el, '.banner .bar-btn'));
    expect(titles(el)).toEqual(before);
    expect(rowFor(el, 'Gym').querySelector('.chip').textContent).toBe('Now'); // back at 8:30, running at 9:30
    expect(await getStore().listDayPlans('2026-12-14', '2026-12-14')).toEqual([]);
  });

  it('Cancel leaves picking without a change', async () => {
    const el = await mount();
    await click(rowFor(el, 'Gym').querySelector('.more'));
    await click(rowFor(el, 'Gym').querySelector('.act.swap'));
    await click($(el, '.picking .bar-btn'));
    expect($(el, '.picking')).toBeNull();
    expect(rowFor(el, 'Lunch').querySelector('.swap-here')).toBeNull();
    expect(await getStore().listDayPlans('2026-12-14', '2026-12-14')).toEqual([]);
  });

  it('Skip today marks it skipped, Restore puts it back, and Undo reverses each', async () => {
    const el = await mount();
    const key = keyOf(el, 'Lunch');
    await click(rowFor(el, 'Lunch').querySelector('.more'));
    await click(rowFor(el, 'Lunch').querySelector('.act.skip'));
    expect($(el, '.banner').textContent).toContain('Lunch skipped for Mon 14 Dec only.');
    expect((await getStore().listBlockLogs('2026-12-14', '2026-12-14'))[0]).toMatchObject({ blockKey: key, status: 'skipped' });
    expect(rowFor(el, 'Lunch').querySelector('.act.skip').textContent).toBe('Restore');
    await click($(el, '.banner .bar-btn'));
    expect(await getStore().listBlockLogs('2026-12-14', '2026-12-14')).toEqual([]);

    await click(rowFor(el, 'Lunch').querySelector('.more'));
    await click(rowFor(el, 'Lunch').querySelector('.act.skip'));
    await click(rowFor(el, 'Lunch').querySelector('.more'));
    await click(rowFor(el, 'Lunch').querySelector('.act.skip'));
    expect($(el, '.banner').textContent).toContain('Lunch is back on for Mon 14 Dec.');
    expect(await getStore().listBlockLogs('2026-12-14', '2026-12-14')).toEqual([]);
  });

  it('a past day from History shows its swaps but can’t be changed', async () => {
    const today = await mount();
    await click(rowFor(today, 'Gym').querySelector('.more'));
    await click(rowFor(today, 'Gym').querySelector('.act.swap'));
    await click(rowFor(today, 'Lunch').querySelector('.swap-here'));
    document.body.replaceChildren();
    await getStore().saveSchedule(schedule);
    const el = createElement('app-day-list', { is: DayList });
    el.date = '2026-12-14';
    el.now = new Date(2026, 11, 15, 9, 0);
    document.body.appendChild(el);
    await flush();
    await flush();
    expect($(el, '.hint')).toBeNull();
    expect($(el, '.more')).toBeNull();
    expect($(el, '.act')).toBeNull();
    expect(rowFor(el, 'Gym').querySelector('.chip').textContent).toBe('Swapped');
  });
});

describe('app-day-list: calendar and today-only changes (RT-79)', () => {
  beforeEach(() => { localStorage.clear(); forgetStreakCache(getStore()); });
  const cal = (el) => $(el, 'app-day-calendar');
  const form = (el) => $(el, 'app-day-block-form');
  const plan = async () => (await getStore().listDayPlans('2026-12-14', '2026-12-14'))[0];
  const toCalendar = async (el) => { $(el, '.tab[data-view="calendar"]').click(); await flush(); };
  const send = async (node, type, detail) => { node.dispatchEvent(new CustomEvent(type, { detail })); await flush(); };
  const gymKey = schedule.blocks.find((b) => b.title === 'Gym').key;

  it('switches between list and calendar, for today only', async () => {
    const el = await mount();
    expect($(el, '.tab[data-view="list"]').getAttribute('aria-pressed')).toBe('true');
    expect(cal(el)).toBeNull();
    await toCalendar(el);
    expect(cal(el)).not.toBeNull();
    expect($(el, '.list')).toBeNull();
    expect(cal(el).nowMin).toBe(9 * 60 + 30);
    expect(cal(el).blocks.map((b) => b.title)).toContain('Gym');
    const past = createElement('app-day-list', { is: DayList });
    past.date = '2026-12-10';
    past.now = monday930;
    document.body.appendChild(past);
    await flush();
    expect($(past, '.tabs')).toBeNull();
  });

  it('a dragged block saves its new time for today, with Undo', async () => {
    const el = await mount();
    await toCalendar(el);
    await send(cal(el), 'move', { key: gymKey, startMin: 9 * 60 + 30, endMin: 11 * 60 + 30 });
    expect($(el, '.banner').textContent).toContain('Gym moved to 9:30 AM for Mon 14 Dec only.');
    expect((await plan()).times[gymKey]).toEqual({ start: '09:30', end: '11:30' });
    expect(cal(el).blocks.find((b) => b.key === gymKey).range).toBe('9:30 AM–11:30 AM');
    $(el, '.banner .bar-btn').click();
    await flush();
    expect(await plan()).toBeUndefined(); // a deleted plan is no longer listed
  });

  it('adds a block for today from the calendar, and removes it again', async () => {
    const el = await mount();
    await toCalendar(el);
    await send(cal(el), 'add');
    expect(form(el).block).toBeNull();
    await send(form(el), 'save', { title: 'Dentist', category: 'personal', start: '16:00', end: '17:00' });
    expect(form(el)).toBeNull();
    const added = (await plan()).added;
    expect(added).toMatchObject([{ title: 'Dentist', start: '16:00', end: '17:00' }]);
    const key = added[0].key;
    expect(cal(el).blocks.find((b) => b.key === key).title).toBe('Dentist');
    await send(cal(el), 'open', { key });
    expect(form(el).removable).toBe(true);
    await send(form(el), 'remove');
    expect((await plan()).added).toEqual([]);
  });

  it('changes a timetable block for today from the calendar', async () => {
    const el = await mount();
    await toCalendar(el);
    await send(cal(el), 'open', { key: gymKey });
    expect(form(el).block.title).toBe('Gym');
    expect(form(el).removable).toBe(false);
    await send(form(el), 'save', { title: 'Swim', category: 'run', start: '07:00', end: '08:00' });
    const p = await plan();
    expect(p.edits[gymKey]).toEqual({ title: 'Swim', category: 'run' });
    expect(p.times[gymKey]).toEqual({ start: '07:00', end: '08:00' });
    expect($(el, '.banner').textContent).toContain('Swim changed for Mon 14 Dec only.');
  });

  it('Cancel and Back close the form', async () => {
    const el = await mount();
    await toCalendar(el);
    await send(cal(el), 'open', { key: gymKey });
    await send(form(el), 'cancel');
    expect(form(el)).toBeNull();
    await send(cal(el), 'add');
    expect(el.back()).toBe(true);
    await flush();
    expect(form(el)).toBeNull();
  });

  it('resets today to the weekly timetable, with Undo', async () => {
    const el = await mount();
    expect($(el, '.reset')).toBeNull();
    await toCalendar(el);
    await send(cal(el), 'move', { key: gymKey, startMin: 600, endMin: 720 });
    $(el, '.reset').click();
    await flush();
    expect(await plan()).toBeUndefined(); // a deleted plan is no longer listed
    expect($(el, '.reset')).toBeNull();
    expect(cal(el).blocks.find((b) => b.key === gymKey).range).toBe('8:30 AM–10:30 AM');
    $(el, '.banner .bar-btn').click();
    await flush();
    expect((await plan()).times[gymKey]).toEqual({ start: '10:00', end: '12:00' });
  });
});

describe('app-day-list: edit blocks and their tasks in the list (RT-81)', () => {
  beforeEach(() => { localStorage.clear(); forgetStreakCache(getStore()); });
  const form = (el) => $(el, 'app-day-block-form');
  const send = async (node, type, detail) => { node.dispatchEvent(new CustomEvent(type, { detail })); await flush(); };
  const click = async (node) => { node.click(); await flush(); };
  const plan = async () => (await getStore().listDayPlans('2026-12-14', '2026-12-14'))[0];
  const gymKey = schedule.blocks.find((b) => b.title === 'Gym').key;
  const lunchKey = schedule.blocks.find((b) => b.title === 'Lunch').key;
  const withTasks = { ...schedule, blocks: schedule.blocks.map((b) => (b.key === gymKey
    ? { ...b, objectives: [{ id: 'o1', text: 'Warm-up' }, { id: 'o2', text: 'Stretching' }] } : b)) };
  const item = (id, blockKey, text, done = false) => ({ id, updatedAt: 1, deleted: false, kind: 'task', done, scope: 'block',
    scopeKey: `2026-12-14|${blockKey}`, date: '2026-12-14', blockKey, category: 'gym', text });
  async function mountWith(sched = withTasks) {
    const el = createElement('app-day-list', { is: DayList });
    el.schedule = sched;
    el.now = monday930;
    document.body.appendChild(el);
    await flush();
    return el;
  }
  const tasksOf = (el, title) => rowFor(el, title).querySelector('.block-tasks');
  const openTasks = async (el, title) => click(tasksOf(el, title).querySelector('.tasks-toggle'));
  const taskTexts = (el, title) => [...tasksOf(el, title).querySelectorAll('.task-text')].map((t) => t.textContent);

  it('Edit in a row opens the block form for today; Add opens an empty one', async () => {
    const el = await mountWith();
    await click(rowFor(el, 'Gym').querySelector('.more'));
    await click(rowFor(el, 'Gym').querySelector('.act.edit'));
    expect(form(el).block.title).toBe('Gym');
    expect(rowFor(el, 'Gym').querySelector('.actions').classList.contains('hidden')).toBe(true);
    await send(form(el), 'save', { title: 'Swim', category: 'run', start: '07:00', end: '08:00' });
    expect((await plan()).edits[gymKey]).toEqual({ title: 'Swim', category: 'run' });
    await click($(el, '.add-block'));
    expect(form(el).block).toBeNull();
    await send(form(el), 'save', { title: 'Dentist', category: 'personal', start: '16:00', end: '17:00' });
    expect(rowFor(el, 'Dentist')).toBeTruthy();
  });

  it('folds each block’s tasks: the timetable’s, then today’s, with a count', async () => {
    await getStore().saveItem(item('i1', gymKey, 'Foam roll', true));
    await getStore().saveItem(item('i2', lunchKey, 'Pack salad'));
    const el = await mountWith();
    const toggle = tasksOf(el, 'Gym').querySelector('.tasks-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toContain('Tasks · 1 of 3 done');
    expect(tasksOf(el, 'Gym').querySelector('.tasks-panel')).toBeNull();
    await openTasks(el, 'Gym');
    expect(tasksOf(el, 'Gym').querySelector('.tasks-toggle').getAttribute('aria-expanded')).toBe('true');
    expect(taskTexts(el, 'Gym')).toEqual(['Warm-up', 'Stretching', 'Foam roll']);
    const removes = [...tasksOf(el, 'Gym').querySelectorAll('.task-remove')];
    expect(removes.map((r) => r.getAttribute('aria-label'))).toEqual(['Remove Foam roll']); // only today's can go
    expect(tasksOf(el, 'Gym').querySelector('input.round').checked).toBe(false);
    await openTasks(el, 'Gym');
    expect(tasksOf(el, 'Gym').querySelector('.tasks-panel')).toBeNull();
  });

  it('ticks a timetable task for today, and a today-only task on itself', async () => {
    await getStore().saveItem(item('i1', gymKey, 'Foam roll'));
    const el = await mountWith();
    await openTasks(el, 'Gym');
    const boxes = () => [...tasksOf(el, 'Gym').querySelectorAll('input[type="checkbox"]')];
    await click(boxes()[1]);
    expect(await getStore().listBlockChecks('2026-12-14')).toMatchObject([{ blockKey: gymKey, checked: ['o2'] }]);
    await click(boxes()[2]);
    expect((await getStore().listBlockItems('2026-12-14'))[0].done).toBe(true);
    expect((await getStore().listBlockChecks('2026-12-14'))[0].checked).toEqual(['o2']);
    expect(tasksOf(el, 'Gym').querySelector('.tasks-toggle').textContent).toContain('2 of 3 done');
  });

  it('adds and removes a task for today only; the timetable stays the same', async () => {
    const el = await mountWith();
    await openTasks(el, 'Lunch');
    const addForm = tasksOf(el, 'Lunch').querySelector('.task-add');
    expect(addForm.querySelector('input').getAttribute('aria-label')).toBe('Add a task to Lunch for today');
    addForm.querySelector('input').value = '   ';
    await send(addForm, 'submit');
    expect(await getStore().listBlockItems('2026-12-14')).toEqual([]);
    addForm.querySelector('input').value = ' Pack salad ';
    await send(addForm, 'submit');
    expect(taskTexts(el, 'Lunch')).toEqual(['Pack salad']);
    expect(await getStore().listBlockItems('2026-12-14')).toMatchObject([{ text: 'Pack salad', blockKey: lunchKey, date: '2026-12-14' }]);
    await click(tasksOf(el, 'Lunch').querySelector('.task-remove'));
    expect(taskTexts(el, 'Lunch')).toEqual([]);
    expect(await getStore().listBlockItems('2026-12-14')).toEqual([]);
    expect(await getStore().listSchedules()).toEqual([]);
  });

  it('shows tasks only in the list, not in the calendar', async () => {
    const el = await mountWith();
    await click($(el, '.tab[data-view="calendar"]'));
    expect($(el, '.block-tasks')).toBeNull();
  });

  it('a past day shows its tasks read-only, with no add or remove', async () => {
    await getStore().saveSchedule(withTasks);
    await getStore().saveItem(item('i1', gymKey, 'Foam roll', true));
    const el = createElement('app-day-list', { is: DayList });
    el.date = '2026-12-14';
    el.now = new Date(2026, 11, 15, 9, 0);
    document.body.appendChild(el);
    await flush();
    await flush();
    expect(tasksOf(el, 'Lunch')).toBeNull(); // nothing to show
    await openTasks(el, 'Gym');
    expect(taskTexts(el, 'Gym')).toEqual(['Warm-up', 'Stretching', 'Foam roll']);
    expect([...tasksOf(el, 'Gym').querySelectorAll('input')].every((i) => i.disabled)).toBe(true);
    expect(tasksOf(el, 'Gym').querySelector('.task-add')).toBeNull();
    expect(tasksOf(el, 'Gym').querySelector('.task-remove')).toBeNull();
  });
});
