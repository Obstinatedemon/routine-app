import { createElement } from 'lwc';
import Today from 'app/today';
import TaskLists from 'app/taskLists';
import { SEED } from 'data/seed';
import { ensureBlockIds, newTask } from 'data/model';
import { getStore } from 'data/store';
import { forgetStreakCache } from 'data/streaks';

const schedule = ensureBlockIds(SEED);
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const mon = new Date(2026, 11, 14, 9, 30);
const task = (over) => ({ ...newTask({ scope: 'day', d: mon, text: 'x', category: 'personal' }), ...over });

beforeEach(() => {
  localStorage.clear();
  forgetStreakCache(getStore());
});
afterEach(() => document.body.replaceChildren());

async function mountToday() {
  const el = createElement('app-today', { is: Today });
  el.schedule = schedule;
  el.now = mon;
  document.body.appendChild(el);
  await flush();
  return el;
}

describe('app-today: no task list (RT-107)', () => {
  it('leaves tasks to the Tasks tab', async () => {
    await getStore().saveItem(task({ text: 'Call the plumber' }));
    const el = await mountToday();
    expect($(el, '.tasks')).toBeNull();
    expect($$(el, '.task-row')).toEqual([]);
    expect($(el, '.now')).not.toBeNull();
  });
});

describe('app-task-lists: task editor (RT-55)', () => {
  async function mountLists() {
    const el = createElement('app-task-lists', { is: TaskLists });
    el.startLevel = 'day'; // the Overview (RT-109) has its own tests
    el.schedule = schedule;
    el.now = mon;
    document.body.appendChild(el);
    await flush();
    return el;
  }

  it('Edit opens the editor for that task; closing returns to the list with its time', async () => {
    await getStore().saveItem(task({ text: 'Plan', date: '2026-12-14', startDate: '2026-12-14', startTime: '20:30', endDate: '2026-12-14', endTime: '21:00' }));
    const el = await mountLists();
    expect($(el, '.when').textContent).toBe('8:30 PM–9:00 PM');
    const edit = $(el, '.edit');
    expect(edit.getAttribute('aria-label')).toBe('Edit Plan');
    edit.click();
    await flush();
    const editor = $(el, 'app-task-editor');
    expect(editor.isNew).toBe(false);
    expect(editor.task.text).toBe('Plan');
    editor.dispatchEvent(new CustomEvent('close'));
    await flush();
    expect($(el, 'app-task-editor')).toBeNull();
    expect($(el, '.edit')).not.toBeNull();
  });

  it('+ More options opens a new task for the period on show', async () => {
    const el = await mountLists();
    $(el, '.more-options').click();
    await flush();
    const editor = $(el, 'app-task-editor');
    expect(editor.isNew).toBe(true);
    expect(editor.task).toMatchObject({ scope: 'day', scopeKey: '2026-12-14', text: '' });
  });
});
