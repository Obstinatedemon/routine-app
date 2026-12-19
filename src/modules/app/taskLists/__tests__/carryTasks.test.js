import { createElement } from 'lwc';
import TaskLists from 'app/taskLists';
import { SEED } from 'data/seed';
import { addDays, carryTask, ensureBlockIds, newTask } from 'data/model';
import { getStore } from 'data/store';

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const mon = new Date(2026, 11, 14, 9, 30);
const task = (text, over) => ({ ...newTask({ scope: 'day', d: mon, text, category: 'personal' }), ...over });

beforeEach(() => localStorage.clear());
afterEach(() => document.body.replaceChildren());

async function mount() {
  const el = createElement('app-task-lists', { is: TaskLists });
  el.startLevel = 'day'; // the Overview (RT-109) has its own tests
  el.schedule = ensureBlockIds(SEED);
  el.now = mon;
  document.body.appendChild(el);
  await flush();
  return el;
}

describe('carryTask (RT-21)', () => {
  it('moves the list day, and the dates with the same gap', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    const t = task('Call', { date: '2026-12-14', startDate: '2026-12-14', startTime: '20:00', endDate: '2026-12-15', endTime: '01:00' });
    expect(carryTask(t, '2026-12-15')).toMatchObject({
      scopeKey: '2026-12-15', date: '2026-12-15', startDate: '2026-12-15', endDate: '2026-12-16', startTime: '20:00', id: t.id
    });
    const plain = carryTask(task('Plain'), '2026-12-15');
    expect(plain.scopeKey).toBe('2026-12-15');
    expect(plain.date).toBeUndefined();
  });
});

describe('app-task-lists: move open tasks to the next day (RT-21)', () => {
  it('one action moves all open tasks (any category), leaves done ones, and Undo puts them back', async () => {
    await getStore().saveItem(task('Open one'));
    await getStore().saveItem(task('Open two', { category: 'work' }));
    await getStore().saveItem(task('Finished', { done: true }));
    const el = await mount();
    // A category filter doesn't hide what the action moves.
    $$(el, '.chips button').find((b) => b.textContent.includes('Work')).click();
    await flush();
    const carry = $(el, '.carry');
    expect(carry.textContent).toBe('Move 2 open tasks to tomorrow');
    carry.click();
    await flush();
    expect($(el, '.moved').textContent).toContain('Moved 2 tasks to tomorrow.');
    expect((await getStore().listItems('day', '2026-12-14')).map((t) => t.text)).toEqual(['Finished']);
    expect((await getStore().listItems('day', '2026-12-15')).map((t) => t.text).sort()).toEqual(['Open one', 'Open two']);
    expect($(el, '.carry')).toBeNull();

    $(el, '.moved .undo').click();
    await flush();
    expect($(el, '.moved')).toBeNull();
    expect((await getStore().listItems('day', '2026-12-14')).map((t) => t.text).sort()).toEqual(['Finished', 'Open one', 'Open two']);
    expect(await getStore().listItems('day', '2026-12-15')).toEqual([]);
  });

  it('no button without open tasks, or off the Day level; another day names its next date', async () => {
    await getStore().saveItem(task('Finished', { done: true }));
    const el = await mount();
    expect($(el, '.carry')).toBeNull();
    $$(el, '.levels button').find((b) => b.textContent === 'Month').click();
    await flush();
    await getStore().saveItem(newTask({ scope: 'month', d: mon, text: 'Monthly', category: 'personal' }));
    await flush();
    expect($(el, '.carry')).toBeNull();

    await getStore().saveItem(newTask({ scope: 'day', d: new Date(2026, 11, 15, 12), text: 'Tue task', category: 'personal' }));
    $$(el, '.levels button').find((b) => b.textContent === 'Day').click();
    await flush();
    $(el, 'button[aria-label^="Next"]').click();
    await flush();
    expect($(el, '.carry').textContent).toBe('Move 1 open task to Wed 16 Dec');
  });
});
