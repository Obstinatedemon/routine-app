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

describe('app-today: tasks today (RT-55)', () => {
  it('shows all-day and untimed tasks at the top, then timed ones in time order', async () => {
    await getStore().saveItem(task({ text: 'Run errands', date: '2026-12-14', startDate: '2026-12-14', startTime: '17:00', endDate: '2026-12-14', endTime: '18:00' }));
    await getStore().saveItem(task({ text: 'Pay bills', date: '2026-12-14', allDay: true, startDate: '2026-12-14', endDate: '2026-12-14' }));
    await getStore().saveItem(task({ text: 'Old list task' }));
    await getStore().saveItem(task({ text: 'Tomorrow', date: '2026-12-15', scopeKey: '2026-12-15', startDate: '2026-12-15', startTime: '08:00' }));
    const el = await mountToday();
    expect($$(el, '.task-title').map((t) => t.textContent)).toEqual(['Old list task', 'Pay bills', 'Run errands']);
    expect($$(el, '.task-meta').map((t) => t.textContent)).toEqual(['Today · Personal', 'All day · Personal', '5:00 PM–6:00 PM · Personal']);
  });

  it('draws task checkboxes round (RT-80)', async () => {
    await getStore().saveItem(task({ text: 'Pay bills' }));
    const el = await mountToday();
    expect($(el, '.task-row input').classList.contains('round')).toBe(true);
  });

  it('shows nothing when there are no tasks today', async () => {
    const el = await mountToday();
    expect($(el, '.tasks')).toBeNull();
  });

  it('before-steps until done, after-steps and the remark prompt once ticked', async () => {
    const t = task({ text: 'Plan', date: '2026-12-14', startDate: '2026-12-14', startTime: '20:00', before: ['Notes open'], after: ['Share it'], askRemark: true });
    await getStore().saveItem(t);
    const el = await mountToday();
    expect($(el, '.task-item').textContent).toContain('Before: Notes open');
    const box = $(el, '.task-row input');
    box.checked = true;
    box.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect($(el, '.task-item').textContent).toContain('After: Share it');
    expect($(el, '.task-item').textContent).not.toContain('Before:');
    expect((await getStore().listItems('day', '2026-12-14'))[0].done).toBe(true);
    $(el, '.task-remark textarea').value = 'Took 40 min';
    $(el, '.task-remark').dispatchEvent(new CustomEvent('submit'));
    await flush();
    expect($(el, '.task-remark')).toBeNull();
    expect((await getStore().listItems('day', '2026-12-14'))[0].remark).toBe('Took 40 min');
  });

  it('no remark prompt unless asked for', async () => {
    await getStore().saveItem(task({ text: 'Quick', date: '2026-12-14', startDate: '2026-12-14' }));
    const el = await mountToday();
    const box = $(el, '.task-row input');
    box.checked = true;
    box.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect($(el, '.task-remark')).toBeNull();
  });
});

describe('app-task-lists: task editor (RT-55)', () => {
  async function mountLists() {
    const el = createElement('app-task-lists', { is: TaskLists });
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
