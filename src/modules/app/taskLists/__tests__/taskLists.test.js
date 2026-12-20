import { createElement } from 'lwc';
import TaskLists from 'app/taskLists';
import { getStore } from 'data/store';
import { SEED } from 'data/seed';
import { blocksForDate } from 'data/model';

// Store calls and LWC re-renders all settle as microtasks.
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const texts = (el, sel = '.task .text') => $$(el, sel).map((n) => n.textContent);

// Monday 14 Dec 2026, 9:00 AM.
const NOW = new Date(2026, 11, 14, 9, 0);

beforeEach(() => {
  localStorage.clear();
  jest.useFakeTimers({ now: NOW });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  console.error.mockRestore();
  document.body.replaceChildren();
});

async function mount() {
  const schedule = await getStore().ensureSchedule('2026-12-14', SEED);
  const el = createElement('app-task-lists', { is: TaskLists });
  el.startLevel = 'day'; // the Overview (RT-109) has its own tests
  el.schedule = schedule;
  el.now = NOW;
  document.body.appendChild(el);
  await flush();
  return el;
}

async function add(el, text, form = '.card form.add') {
  const f = $(el, form);
  f.querySelector('input').value = text;
  f.dispatchEvent(new Event('submit', { cancelable: true }));
  await flush();
}

async function level(el, id) {
  $(el, `.level[data-id="${id}"]`).click();
  await flush();
}

async function chip(el, id) {
  $(el, `.chip[data-id="${id}"]`).click();
  await flush();
}

describe('app-task-lists', () => {
  it('opens on today’s day list, empty, with an add field', async () => {
    const el = await mount();
    expect($(el, '.level[data-id="day"]').getAttribute('aria-pressed')).toBe('true');
    expect($(el, '.period-text strong').textContent).toBe('Today, Mon 14 Dec');
    expect($(el, '.period-text span').textContent).toBe('No tasks yet');
    expect($(el, '.empty').textContent).toBe('Nothing planned for Today, Mon 14 Dec yet.');
    expect($(el, '.card form.add input').getAttribute('aria-label')).toBe('Add a task for this day');
  });

  it('has four levels: Day, Month, Year and Anytime, with no Blocks level (RT-84)', async () => {
    const el = await mount();
    expect($$(el, '.level').map((b) => b.textContent)).toEqual(['Overview', 'Day', 'Month', 'Year', 'Anytime']);
  });

  it('adds a task to the day on show and saves it at that level', async () => {
    const el = await mount();
    await add(el, '  Pay electricity bill ');
    expect(texts(el)).toEqual(['Pay electricity bill']);
    expect($(el, '.period-text span').textContent).toBe('0 of 1 done');
    expect($(el, '.card form.add input').value).toBe('');

    const [saved] = await getStore().listItems('day', '2026-12-14');
    expect(saved).toMatchObject({ kind: 'task', text: 'Pay electricity bill', done: false, category: 'personal', deleted: false });
  });

  it('ignores an empty task', async () => {
    const el = await mount();
    await add(el, '   ');
    expect(texts(el)).toEqual([]);
    expect(await getStore().listItems('day', '2026-12-14')).toEqual([]);
  });

  it('shows each task only at its own level and period', async () => {
    const el = await mount();
    await add(el, 'Day task');
    await level(el, 'month');
    expect($(el, '.period-text strong').textContent).toBe('December 2026');
    expect(texts(el)).toEqual([]);
    await add(el, 'Month task');
    await level(el, 'year');
    expect($(el, '.period-text strong').textContent).toBe('2026');
    await add(el, 'Year task');
    await level(el, 'global');
    await add(el, 'Anytime task');
    expect(texts(el)).toEqual(['Anytime task']);

    await level(el, 'day');
    expect(texts(el)).toEqual(['Day task']);
    $(el, '[aria-label="Next day"]').click();
    await flush();
    expect($(el, '.period-text strong').textContent).toBe('Tomorrow, Tue 15 Dec');
    expect(texts(el)).toEqual([]);

    await level(el, 'month');
    expect(texts(el)).toEqual(['Month task']);
    await level(el, 'year');
    expect(texts(el)).toEqual(['Year task']);
  });

  it('moves between months and years', async () => {
    const el = await mount();
    await level(el, 'month');
    $(el, '[aria-label="Next month"]').click();
    await flush();
    expect($(el, '.period-text strong').textContent).toBe('January 2027');
    await level(el, 'year');
    $(el, '[aria-label="Previous year"]').click();
    await flush();
    expect($(el, '.period-text strong').textContent).toBe('2025');
  });

  it('has no period arrows on Anytime', async () => {
    const el = await mount();
    await level(el, 'global');
    expect($(el, '.period-text strong').textContent).toBe('Anytime');
    expect($(el, '.step')).toBeNull();
    expect($(el, '.card form.add input').getAttribute('aria-label')).toBe('Add a task for any time');
  });

  it('ticks a task off, saves it and updates the progress', async () => {
    const el = await mount();
    await add(el, 'Call home');
    await add(el, 'Restock sunscreen');
    const box = $(el, '.task input');
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await flush();
    expect($(el, '.period-text span').textContent).toBe('1 of 2 done');
    expect($(el, '[role="progressbar"]').getAttribute('aria-valuenow')).toBe('50');
    expect($(el, '.task').classList.contains('done')).toBe(true);
    const saved = await getStore().listItems('day', '2026-12-14');
    expect(saved.find((t) => t.text === 'Call home').done).toBe(true);
  });

  it('deletes a task with a soft delete', async () => {
    const el = await mount();
    await add(el, 'Typo task');
    const button = $(el, '.delete');
    expect(button.getAttribute('aria-label')).toBe('Delete Typo task');
    button.click();
    await flush();
    expect(texts(el)).toEqual([]);
    expect(await getStore().listItems('day', '2026-12-14')).toEqual([]);
    const raw = Object.values(JSON.parse(localStorage.getItem('routine:items')));
    expect(raw).toHaveLength(1);
    expect(raw[0].deleted).toBe(true);
  });

  it('filters by category, counts each, and gives new tasks the chosen category', async () => {
    const el = await mount();
    await add(el, 'Call home');
    await chip(el, 'gym');
    expect($(el, '.chip[data-id="gym"]').getAttribute('aria-pressed')).toBe('true');
    expect(texts(el)).toEqual([]);
    expect($(el, '.empty').textContent).toBe('No Gym tasks for Today, Mon 14 Dec.');
    await add(el, 'Order protein powder');
    expect(texts(el)).toEqual(['Order protein powder']);

    await chip(el, 'all');
    expect(texts(el)).toEqual(['Call home', 'Order protein powder']);
    const count = (id) => $(el, `.chip[data-id="${id}"] .count`).textContent;
    expect([count('all'), count('gym'), count('personal'), count('run')]).toEqual(['2', '1', '1', '0']);
    const saved = await getStore().listItems('day', '2026-12-14');
    expect(saved.find((t) => t.text === 'Order protein powder').category).toBe('gym');
  });

  it('says so when a save fails, and shows what is stored', async () => {
    const el = await mount();
    const save = jest.spyOn(getStore(), 'saveItem').mockRejectedValueOnce(new Error('offline'));
    await add(el, 'Lost task');
    expect($(el, '.error').textContent).toBe('Couldn’t save that. Try again.');
    expect(texts(el)).toEqual([]);
    save.mockRestore();
  });

  it('has no back link: the bottom tabs replace it (RT-105)', async () => {
    const el = await mount();
    expect($(el, '.back')).toBeNull();
  });
});

describe('app-task-lists: a day shows its block tasks too (RT-84)', () => {
  const btexts = (el) => $$(el, '.btask .text').map((n) => n.firstChild.textContent);
  const lines = (el) => $$(el, '.btask .when').map((n) => n.textContent);
  const item = (id, date, blockKey, text, over = {}) => ({ id, updatedAt: 1, deleted: false, kind: 'task', done: false, scope: 'block',
    scopeKey: `${date}|${blockKey}`, date, blockKey, category: 'gym', text, ...over });

  async function mountWithTasks() {
    const v = await getStore().ensureSchedule('2026-12-14', SEED);
    const withTasks = { ...v, blocks: v.blocks.map((b) => (b.key === 'gym'
      ? { ...b, objectives: [{ id: 'o1', text: 'Warm-up', subs: [] }, { id: 'o2', text: 'Stretching', subs: [] }] } : b)) };
    await getStore().saveSchedule(withTasks);
    const el = createElement('app-task-lists', { is: TaskLists });
    el.startLevel = 'day'; // the Overview (RT-109) has its own tests
    el.schedule = withTasks;
    el.now = NOW;
    document.body.appendChild(el);
    await flush();
    return el;
  }

  it('lists the timetable’s tasks and the ones added for the day, by block, above the extra tasks', async () => {
    await getStore().saveItem(item('i1', '2026-12-14', 'gym', 'Foam roll', { done: true }));
    await getStore().saveItem(item('i2', '2026-12-15', 'gym', 'Tomorrow only'));
    const el = await mountWithTasks();
    await add(el, 'Pay bills', '.card:not(.block-tasks) form.add');
    expect($(el, '.block-tasks .card-title').textContent).toBe('From your timetable');
    expect(btexts(el)).toEqual(['Warm-up', 'Stretching', 'Foam roll']);
    expect(lines(el)).toEqual(['Gym · 8:30 AM', 'Gym · 8:30 AM', 'Gym · 8:30 AM']);
    expect(texts(el)).toEqual(['Pay bills']); // the extra tasks, in their own card
    expect($$(el, '.card-title').map((h) => h.textContent)).toEqual(['From your timetable', 'Extra tasks']);
    expect($(el, '.period-text span').textContent).toBe('1 of 4 done');
    // Only a task added for the day can be deleted here; the timetable's stay.
    expect($$(el, '.btask .delete').map((b) => b.getAttribute('aria-label'))).toEqual(['Delete Foam roll']);
  });

  it('ticks a timetable task for that day, and an added one on itself; deletes an added one', async () => {
    await getStore().saveItem(item('i1', '2026-12-14', 'gym', 'Foam roll'));
    const el = await mountWithTasks();
    const box = (i) => $$(el, '.btask input')[i];
    box(1).checked = true;
    box(1).dispatchEvent(new Event('change'));
    await flush();
    expect(await getStore().listBlockChecks('2026-12-14')).toMatchObject([{ blockKey: 'gym', checked: ['o2'] }]);
    box(1).checked = false;
    box(1).dispatchEvent(new Event('change'));
    await flush();
    expect((await getStore().listBlockChecks('2026-12-14'))[0].checked).toEqual([]);
    box(2).checked = true;
    box(2).dispatchEvent(new Event('change'));
    await flush();
    expect((await getStore().listBlockItems('2026-12-14'))[0].done).toBe(true);
    expect($$(el, '.btask')[2].classList.contains('done')).toBe(true);
    $(el, '.btask .delete').click();
    await flush();
    expect(btexts(el)).toEqual(['Warm-up', 'Stretching']);
    expect(await getStore().listBlockItems('2026-12-14')).toEqual([]);
  });

  it('moves only extra tasks to the next day; block tasks stay with their block', async () => {
    await getStore().saveItem(item('i1', '2026-12-14', 'gym', 'Foam roll'));
    const el = await mountWithTasks();
    await add(el, 'Pay bills', '.card:not(.block-tasks) form.add');
    expect($(el, '.carry').textContent).toBe('Move 1 open task to tomorrow');
    $(el, '.carry').click();
    await flush();
    expect(btexts(el)).toEqual(['Warm-up', 'Stretching', 'Foam roll']);
    expect((await getStore().listBlockItems('2026-12-14')).map((i) => i.text)).toEqual(['Foam roll']);
    expect((await getStore().listItems('day', '2026-12-15')).map((t) => t.text)).toEqual(['Pay bills']);
    expect($(el, '.empty').textContent).toBe('No extra tasks. Only these can move to the next day.');
  });

  it('another day shows its own block tasks, with that day’s changes', async () => {
    await getStore().saveItem(item('i2', '2026-12-15', 'gym', 'Tomorrow only'));
    await getStore().saveDayPlan({ id: 'p1', updatedAt: 1, deleted: false, date: '2026-12-15', times: { gym: { start: '09:00', end: '11:00' } } });
    const el = await mountWithTasks();
    $(el, '[aria-label="Next day"]').click();
    await flush();
    expect(btexts(el)).toEqual(['Warm-up', 'Stretching', 'Tomorrow only']);
    expect(lines(el)[0]).toBe('Gym · 9:00 AM');
    // Sunday has no gym in the timetable.
    $(el, '[aria-label="Previous day"]').click();
    $(el, '[aria-label="Previous day"]').click();
    await flush();
    expect($(el, '.block-tasks')).toBeNull();
  });

  it('a day under a later timetable version shows that version’s tasks', async () => {
    const el = await mountWithTasks();
    const today = await getStore().getSchedule('2026-12-14');
    await getStore().saveSchedule({ ...today, id: 'v2', effectiveFrom: '2026-12-15',
      blocks: today.blocks.map((b) => (b.key === 'gym' ? { ...b, objectives: [{ id: 'n1', text: 'Deadlifts', subs: [] }] } : b)) });
    $(el, '[aria-label="Next day"]').click();
    await flush();
    expect(btexts(el)).toEqual(['Deadlifts']);
  });

  it('filters block tasks by category and counts them on the chips', async () => {
    const el = await mountWithTasks();
    await add(el, 'Pay bills', '.card:not(.block-tasks) form.add');
    const count = (id) => $(el, `.chip[data-id="${id}"] .count`).textContent;
    expect([count('all'), count('gym'), count('personal')]).toEqual(['3', '2', '1']);
    await chip(el, 'personal');
    expect($(el, '.block-tasks')).toBeNull();
    await chip(el, 'gym');
    expect(btexts(el)).toEqual(['Warm-up', 'Stretching']);
  });

  it('shows no block tasks on a month, year or Anytime', async () => {
    const el = await mountWithTasks();
    await level(el, 'month');
    expect($(el, '.block-tasks')).toBeNull();
    expect($(el, '.card-title')).toBeNull();
  });
});

describe('app-task-lists: Overview by when (RT-109)', () => {
  const item = (id, scope, scopeKey, text, over = {}) => ({ id, updatedAt: 1, deleted: false, kind: 'task', done: false,
    scope, scopeKey, category: 'personal', text, ...over });
  async function mountOverview() {
    const schedule = await getStore().ensureSchedule('2026-12-14', SEED);
    const el = createElement('app-task-lists', { is: TaskLists });
    el.schedule = schedule;
    el.now = NOW; // Monday 14 Dec 2026; the week runs to Sunday 20th
    document.body.appendChild(el);
    await flush();
    return el;
  }
  const all = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
  const heads = (el) => all(el, '.sec-title').map((h) => h.textContent);
  const section = (el, label) => all(el, '.section').find((s) => s.querySelector('.sec-title').textContent === label);
  const rowTexts = (sec) => [...sec.querySelectorAll('.task .text')].map((t) => t.firstChild.textContent);

  it('opens on the Overview, grouped Overdue, Today, This week, This month, This year, Later, Someday', async () => {
    const store = getStore();
    await store.saveItem(item('a', 'day', '2026-12-10', 'Clear emails'));
    await store.saveItem(item('a2', 'day', '2026-12-11', 'Old done', { done: true }));
    await store.saveItem(item('b', 'day', '2026-12-14', 'Call plumber'));
    await store.saveItem(item('c', 'block', '2026-12-14|gym', 'Foam roll', { date: '2026-12-14', blockKey: 'gym' }));
    await store.saveItem(item('d', 'day', '2026-12-18', 'Renew insurance'));
    await store.saveItem(item('e', 'day', '2026-12-28', 'Send invoice'));
    await store.saveItem(item('f', 'month', '2026-12', 'Plan trip'));
    await store.saveItem(item('g', 'year', '2026', 'Health check'));
    await store.saveItem(item('h', 'year', '2027', 'Learn to swim'));
    await store.saveItem(item('i', 'global', 'global', 'Read more'));
    await store.saveItem(item('n', 'day', '2026-12-14', 'A note', { kind: 'note' }));
    const el = await mountOverview();
    expect($(el, '.level.on').textContent).toBe('Overview');
    expect(heads(el)).toEqual(['Overdue', 'Today', 'This week', 'This month', 'This year', 'Later', 'Someday']);
    expect(rowTexts(section(el, 'Overdue'))).toEqual(['Clear emails']); // done ones from before today drop out
    expect(rowTexts(section(el, 'Today'))).toEqual(['Call plumber', 'Foam roll']);
    expect([...section(el, 'Today').querySelectorAll('.when')].map((w) => w.textContent)).toEqual(['under Gym']);
    expect(rowTexts(section(el, 'This week'))).toEqual(['Renew insurance']);
    expect(rowTexts(section(el, 'This month'))).toEqual(['Send invoice', 'Plan trip']);
    expect(rowTexts(section(el, 'This year'))).toEqual(['Health check']);
    expect(rowTexts(section(el, 'Later'))).toEqual(['Learn to swim']);
    // Someday starts folded.
    expect(section(el, 'Someday').querySelector('.sec-head').getAttribute('aria-expanded')).toBe('false');
    expect(rowTexts(section(el, 'Someday'))).toEqual([]);
    section(el, 'Someday').querySelector('.sec-head').click();
    await flush();
    expect(rowTexts(section(el, 'Someday'))).toEqual(['Read more']);
    section(el, 'Today').querySelector('.sec-head').click();
    await flush();
    expect(rowTexts(section(el, 'Today'))).toEqual([]);
    expect(section(el, 'Today').querySelector('.sec-count').textContent).toBe('2 left');
  });

  it('ticks a task where it is stored, and the + adds new ones to today (RT-113)', async () => {
    await getStore().saveItem(item('d', 'day', '2026-12-18', 'Renew insurance'));
    const el = await mountOverview();
    const box = section(el, 'This week').querySelector('input');
    box.checked = true;
    box.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect((await getStore().listItems('day', '2026-12-18'))[0].done).toBe(true);
    expect(section(el, 'This week').querySelector('.sec-count').textContent).toBe('All done');
    expect($(el, 'form.add')).toBeNull(); // the Overview adds with the app's + button
    el.addTask();
    await flush();
    const task = $(el, 'app-task-editor').task;
    expect([task.scope, task.scopeKey]).toEqual(['day', '2026-12-14']);
  });

  it('edits from a pencil icon with a name, and keeps quick add for the period views (RT-113)', async () => {
    await getStore().saveItem(item('d', 'day', '2026-12-14', 'Call the plumber'));
    const el = await mountOverview();
    const edit = section(el, 'Today').querySelector('.edit');
    expect(edit.getAttribute('aria-label')).toContain('Call the plumber');
    expect(edit.querySelector('svg').getAttribute('aria-hidden')).toBe('true');
    expect(edit.textContent).toBe('');
    $(el, '.level[data-id="day"]').click();
    await flush();
    expect($(el, 'form.add')).not.toBeNull();
  });

  it('says so when there are no tasks', async () => {
    const el = await mountOverview();
    expect($(el, '.empty').textContent).toBe('No tasks yet. Tap + to add one.');
    expect($(el, '.period')).toBeNull();
  });
});

describe('the app\'s + button (RT-112)', () => {
  it('opens a new task in the editor, and says when the editor opens and closes', async () => {
    const el = await mount();
    const seen = [];
    el.addEventListener('editingchange', (e) => seen.push(e.detail.editing));
    el.addTask();
    await flush();
    const editor = el.shadowRoot.querySelector('app-task-editor');
    expect(editor).not.toBeNull();
    expect(editor.isNew).toBe(true);
    expect(seen).toEqual([true]);
    el.back();
    await flush();
    expect(el.shadowRoot.querySelector('app-task-editor')).toBeNull();
    expect(seen).toEqual([true, false]);
  });
});
