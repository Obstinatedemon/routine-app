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
  const openTasks = async (el, title) => click(rowFor(el, title).querySelector('.expand'));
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
    const expand = () => rowFor(el, 'Gym').querySelector('.expand');
    expect(expand().getAttribute('aria-expanded')).toBe('false');
    expect(expand().getAttribute('aria-label')).toBe('Tasks and notes for Gym');
    expect(rowFor(el, 'Gym').querySelector('.meta').textContent).toContain('· 1 of 3 tasks');
    expect(tasksOf(el, 'Gym')).toBeNull();
    await openTasks(el, 'Gym');
    expect(expand().getAttribute('aria-expanded')).toBe('true');
    expect(taskTexts(el, 'Gym')).toEqual(['Warm-up', 'Stretching', 'Foam roll']);
    const removes = [...tasksOf(el, 'Gym').querySelectorAll('.task-remove')];
    expect(removes.map((r) => r.getAttribute('aria-label'))).toEqual(['Remove Foam roll']); // only today's can go
    expect(tasksOf(el, 'Gym').querySelector('input.round').checked).toBe(false);
    await openTasks(el, 'Gym');
    expect(tasksOf(el, 'Gym')).toBeNull();
  });

  it('a tap on the row opens its tasks; a tap on its buttons or after a swipe does not', async () => {
    const el = await mountWith();
    const row = () => rowFor(el, 'Gym').querySelector('.row');
    const tap = async (target, x2 = 100) => {
      const down = new CustomEvent('pointerdown', { bubbles: true });
      down.clientX = 100;
      target.dispatchEvent(down);
      const move = new CustomEvent('pointermove', { bubbles: true });
      move.clientX = x2;
      row().dispatchEvent(move);
      row().dispatchEvent(new CustomEvent('pointerup'));
      await flush();
    };
    await tap(rowFor(el, 'Gym').querySelector('.title'));
    expect(tasksOf(el, 'Gym')).not.toBeNull();
    await tap(row());
    expect(tasksOf(el, 'Gym')).toBeNull();
    await tap(rowFor(el, 'Gym').querySelector('.more'));
    expect(tasksOf(el, 'Gym')).toBeNull();
    await tap(row(), -100); // a swipe opens the actions instead
    expect(tasksOf(el, 'Gym')).toBeNull();
    expect(rowFor(el, 'Gym').querySelector('.actions').classList.contains('hidden')).toBe(false);
    await tap(row()); // a tap on an open row leaves it open
    expect(tasksOf(el, 'Gym')).toBeNull();
    expect(rowFor(el, 'Gym').querySelector('.actions').classList.contains('hidden')).toBe(false);
    await tap(rowFor(el, 'Lunch').querySelector('.row')); // a tap on another row closes them
    expect(rowFor(el, 'Gym').querySelector('.actions').classList.contains('hidden')).toBe(true);
    expect(tasksOf(el, 'Lunch')).toBeNull();
  });

  it('scrolling over a row does not open it, nor does the browser taking the gesture over', async () => {
    const el = await mountWith();
    const row = () => rowFor(el, 'Gym').querySelector('.row');
    const send = (type, x, y) => { const e = new CustomEvent(type); e.clientX = x; e.clientY = y; row().dispatchEvent(e); };
    send('pointerdown', 100, 300);
    send('pointermove', 104, 200); // up the screen, a little sideways
    send('pointermove', 60, 150);
    await flush();
    expect(row().style.transform).toBe('translateX(0px)'); // the row doesn't slide while scrolling
    send('pointerup', 60, 150);
    await flush();
    expect(tasksOf(el, 'Gym')).toBeNull();
    expect(row().style.transform).toBe('translateX(0px)');
    send('pointerdown', 100, 300);
    send('pointercancel', 100, 300);
    send('pointerup', 100, 300); // nothing is in progress any more
    await flush();
    expect(tasksOf(el, 'Gym')).toBeNull();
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
    expect(rowFor(el, 'Gym').querySelector('.meta').textContent).toContain('· 2 of 3 tasks');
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
    expect(rowFor(el, 'Lunch').querySelector('.expand')).toBeNull(); // nothing to show
    await openTasks(el, 'Gym');
    expect(taskTexts(el, 'Gym')).toEqual(['Warm-up', 'Stretching', 'Foam roll']);
    expect([...tasksOf(el, 'Gym').querySelectorAll('input')].every((i) => i.disabled)).toBe(true);
    expect(tasksOf(el, 'Gym').querySelector('.task-add')).toBeNull();
    expect(tasksOf(el, 'Gym').querySelector('.task-remove')).toBeNull();
  });
});

describe('app-day-list: remarks and files on done blocks (RT-82)', () => {
  beforeEach(() => { localStorage.clear(); forgetStreakCache(getStore()); });
  const click = async (node) => { node.click(); await flush(); };
  const panel = (el, title) => rowFor(el, title).querySelector('.block-tasks');
  const open = async (el, title) => click(rowFor(el, title).querySelector('.expand'));
  const note = (el, title) => panel(el, title).querySelector('app-block-note');
  const lunchKey = schedule.blocks.find((b) => b.title === 'Lunch').key;
  const gymKey = schedule.blocks.find((b) => b.title === 'Gym').key;
  const file = { id: 'f1', name: 'form.png', type: 'image/png', size: 2048, addedAt: 1 };

  it('marks a pending block done from its details, with Undo, then offers a remark and files', async () => {
    const el = await mount();
    await open(el, 'Lunch');
    expect(note(el, 'Lunch')).toBeNull();
    await click(panel(el, 'Lunch').querySelector('.mark-done'));
    expect($(el, '.banner').textContent).toContain('Lunch marked done.');
    expect((await getStore().listBlockLogs('2026-12-14', '2026-12-14'))[0]).toMatchObject({ blockKey: lunchKey, status: 'done' });
    await flush();
    expect(panel(el, 'Lunch').querySelector('.mark-done')).toBeNull();
    expect(note(el, 'Lunch').editable).toBe(true);
    expect(note(el, 'Lunch').label).toBe('Lunch');
    await click($(el, '.banner .bar-btn'));
    expect(await getStore().listBlockLogs('2026-12-14', '2026-12-14')).toEqual([]);
  });

  it('saves the remark and file references on the mark, keeping its status', async () => {
    await getStore().setBlockStatus('2026-12-14', gymKey, 'done');
    const el = await mount();
    await open(el, 'Gym');
    expect(panel(el, 'Gym').querySelector('.mark-done')).toBeNull();
    note(el, 'Gym').dispatchEvent(new CustomEvent('save', { detail: { remark: 'New PR', attachments: [file] } }));
    await flush();
    const [saved] = await getStore().listBlockLogs('2026-12-14', '2026-12-14');
    expect(saved).toMatchObject({ blockKey: gymKey, status: 'done', remark: 'New PR', attachments: [file] });
    expect(note(el, 'Gym').log.attachments).toEqual([file]);
    expect(rowFor(el, 'Gym').querySelector('.meta').textContent).toContain('· 1 file');
    expect(rowFor(el, 'Gym').querySelector('.remark').textContent).toBe('Remark: New PR');
    note(el, 'Gym').dispatchEvent(new CustomEvent('save', { detail: { remark: '', attachments: [] } }));
    await flush();
    const [cleared] = await getStore().listBlockLogs('2026-12-14', '2026-12-14');
    expect(cleared.remark).toBeUndefined();
    expect(cleared.attachments).toEqual([]);
    expect(rowFor(el, 'Gym').querySelector('.remark')).toBeNull();
  });

  it('a skipped block has no Mark done and no remark', async () => {
    await getStore().setBlockStatus('2026-12-14', lunchKey, 'skipped');
    const el = await mount();
    await open(el, 'Lunch');
    expect(panel(el, 'Lunch').querySelector('.mark-done')).toBeNull();
    expect(note(el, 'Lunch')).toBeNull();
  });

  it('a past day shows a done block’s remark and files read-only', async () => {
    await getStore().saveSchedule(schedule);
    await getStore().setBlockStatus('2026-12-14', gymKey, 'done');
    await getStore().setBlockStatus('2026-12-14', lunchKey, 'done');
    const [gymLog] = (await getStore().listBlockLogs('2026-12-14', '2026-12-14')).filter((l) => l.blockKey === gymKey);
    await getStore().saveBlockLog({ ...gymLog, remark: 'Great', attachments: [file] });
    const el = createElement('app-day-list', { is: DayList });
    el.date = '2026-12-14';
    el.now = new Date(2026, 11, 15, 9, 0);
    document.body.appendChild(el);
    await flush();
    await flush();
    expect(rowFor(el, 'Lunch').querySelector('.expand')).toBeNull(); // done, but nothing to show
    await open(el, 'Gym');
    expect(note(el, 'Gym').editable).toBe(false);
    expect(note(el, 'Gym').log.remark).toBe('Great');
    expect(panel(el, 'Gym').querySelector('.mark-done')).toBeNull();
  });
});

describe('app-day-list: no empty note on a past day (RT-82)', () => {
  it('a done block with tasks but no remark or files shows its tasks only', async () => {
    localStorage.clear();
    const gymKey = schedule.blocks.find((b) => b.title === 'Gym').key;
    await getStore().saveSchedule(schedule);
    await getStore().setBlockStatus('2026-12-14', gymKey, 'done');
    await getStore().saveItem({ id: 'i1', updatedAt: 1, deleted: false, kind: 'task', done: true, scope: 'block',
      scopeKey: `2026-12-14|${gymKey}`, date: '2026-12-14', blockKey: gymKey, category: 'gym', text: 'Foam roll' });
    const el = createElement('app-day-list', { is: DayList });
    el.date = '2026-12-14';
    el.now = new Date(2026, 11, 15, 9, 0);
    document.body.appendChild(el);
    await flush();
    await flush();
    rowFor(el, 'Gym').querySelector('.expand').click();
    await flush();
    const panel = rowFor(el, 'Gym').querySelector('.block-tasks');
    expect(panel.querySelector('.task-text').textContent).toBe('Foam roll');
    expect(panel.querySelector('app-block-note')).toBeNull();
  });
});
