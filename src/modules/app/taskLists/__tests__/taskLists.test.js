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

  it('has five levels: Blocks, Day, Month, Year and Anytime', async () => {
    const el = await mount();
    expect($$(el, '.level').map((b) => b.textContent)).toEqual(['Blocks', 'Day', 'Month', 'Year', 'Anytime']);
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

  it('lists today’s blocks and adds a task to one, for today only', async () => {
    const el = await mount();
    await level(el, 'blocks');
    const titles = $$(el, '.block h2').map((h) => h.textContent);
    const schedule = await getStore().getSchedule('2026-12-14');
    expect(titles.length).toBe(new Set(blocksForDate(schedule, NOW).map((b) => b.key)).size);
    expect(titles).toContain('Gym');

    const gym = $$(el, '.block').find((s) => s.querySelector('h2').textContent === 'Gym');
    gym.querySelector('.add-open').click();
    await flush();
    expect(el.shadowRoot.activeElement).toBe(gym.querySelector('form input'));
    await add(el, 'Stretch hamstrings', 'form[data-key="gym"]');

    expect(texts(el)).toEqual(['Stretch hamstrings']);
    const [saved] = await getStore().listBlockItems('2026-12-14');
    expect(saved).toMatchObject({ scope: 'block', scopeKey: '2026-12-14|gym', date: '2026-12-14', blockKey: 'gym', category: 'gym' });
    await level(el, 'day');
    expect(texts(el)).toEqual([]);
  });

  it('filters the blocks by category', async () => {
    const el = await mount();
    await level(el, 'blocks');
    await chip(el, 'gym');
    expect($$(el, '.block h2').map((h) => h.textContent)).toEqual(['Gym']);
    await chip(el, 'sleep');
    await chip(el, 'personal');
    expect($$(el, '.block')).toHaveLength(0);
    expect($(el, '.empty').textContent).toBe('No Personal blocks today.');
  });

  it('says so when a save fails, and shows what is stored', async () => {
    const el = await mount();
    const save = jest.spyOn(getStore(), 'saveItem').mockRejectedValueOnce(new Error('offline'));
    await add(el, 'Lost task');
    expect($(el, '.error').textContent).toBe('Couldn’t save that. Try again.');
    expect(texts(el)).toEqual([]);
    save.mockRestore();
  });

  it('goes back to Today', async () => {
    const el = await mount();
    const close = jest.fn();
    el.addEventListener('close', close);
    $(el, '.back').click();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
