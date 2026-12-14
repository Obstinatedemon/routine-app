import { createElement } from 'lwc';
import TaskEditor from 'app/taskEditor';
import { createLocalStore, setStore } from 'data/store';
import { ensureBlockIds, newTask } from 'data/model';
import { SEED } from 'data/seed';

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const mon = new Date(2026, 11, 14, 9, 10);
let store;

beforeEach(() => {
  localStorage.clear();
  store = createLocalStore('editor-test');
  setStore(store);
});
afterEach(() => {
  document.body.replaceChildren();
  setStore(null);
});

async function mount(task, isNew) {
  const el = createElement('app-task-editor', { is: TaskEditor });
  Object.assign(el, { task, isNew, schedule: ensureBlockIds(SEED), now: mon });
  const closed = jest.fn();
  el.addEventListener('close', closed);
  document.body.appendChild(el);
  await flush();
  return { el, closed };
}
const set = async (el, name, value, type = 'change') => {
  const input = $(el, `[name="${name}"]`);
  input.value = value;
  input.dispatchEvent(new CustomEvent(type));
  await flush();
};
const save = async (el) => { $(el, 'form').dispatchEvent(new CustomEvent('submit')); await flush(); };
const blank = () => newTask({ scope: 'day', d: mon, text: '', category: 'personal' });

describe('app-task-editor (RT-55)', () => {
  it('a new task starts on the next half hour for 30 minutes, and saves with its details', async () => {
    const { el, closed } = await mount(blank(), true);
    expect($(el, '.heading').textContent).toBe('New task');
    expect($(el, '[name="startTime"]').value).toBe('09:30');
    expect($(el, '.status strong').textContent).toBe('Mon 14 Dec, 9:30 AM → 10:00 AM');
    expect($(el, '.danger')).toBeNull();
    await save(el);
    expect($(el, '.error').textContent).toBe('Give the task a title.');
    expect(closed).not.toHaveBeenCalled();

    await set(el, 'text', 'Plan the week', 'input');
    $$(el, '.cat').find((b) => b.textContent.includes('Learning')).click();
    await set(el, 'startTime', '20:30');
    await set(el, 'endTime', '21:00');
    await set(el, 'remind', 'start');
    await set(el, 'beforeText', 'Notes open', 'input');
    $(el, 'button[data-list="before"]').click();
    await set(el, 'afterText', 'Share the plan', 'input');
    $(el, 'button[data-list="after"]').click();
    $(el, '.ask').click();
    await set(el, 'remark', 'Start earlier', 'input');
    await save(el);
    expect(closed).toHaveBeenCalled();
    const [saved] = await store.listItems('day', '2026-12-14');
    expect(saved).toMatchObject({
      text: 'Plan the week', category: 'learning', scope: 'day', date: '2026-12-14', allDay: false,
      startDate: '2026-12-14', startTime: '20:30', endDate: '2026-12-14', endTime: '21:00', remind: 'start',
      before: ['Notes open'], after: ['Share the plan'], askRemark: true, remark: 'Start earlier'
    });
  });

  it('an end before the start is rejected and shown', async () => {
    const { el, closed } = await mount({ ...blank(), text: 'Call' }, true);
    await set(el, 'endTime', '08:00');
    expect($(el, '.status').classList.contains('invalid')).toBe(true);
    expect($(el, '.status strong').textContent).toBe('The end is before the start');
    expect($(el, '.primary').getAttribute('aria-disabled')).toBe('true');
    await save(el);
    expect(closed).not.toHaveBeenCalled();
    expect(await store.listItems('day', '2026-12-14')).toEqual([]);
  });

  it('All day hides the times and the reminder', async () => {
    const { el } = await mount({ ...blank(), text: 'Bills' }, true);
    $(el, '.allday').click();
    await flush();
    expect($(el, '[name="startTime"]')).toBeNull();
    expect($(el, '[name="remind"]')).toBeNull();
    await save(el);
    const [saved] = await store.listItems('day', '2026-12-14');
    expect(saved).toMatchObject({ allDay: true, startTime: '', startDate: '2026-12-14' });
  });

  it('Add to a block of that day, or Anytime with no dates', async () => {
    const { el } = await mount({ ...blank(), text: 'Bring towel' }, true);
    $$(el, '.seg').find((b) => b.textContent === 'Block').click();
    await flush();
    const select = $(el, '[name="blockKey"]');
    const gym = [...select.options].find((o) => o.textContent.startsWith('Gym'));
    await set(el, 'blockKey', gym.value);
    await save(el);
    const [saved] = await store.listBlockItems('2026-12-14');
    expect(saved).toMatchObject({ scope: 'block', blockKey: gym.value, scopeKey: `2026-12-14|${gym.value}` });

    document.body.replaceChildren();
    const { el: el2 } = await mount({ ...blank(), text: 'Someday' }, true);
    $$(el2, '.seg').find((b) => b.textContent === 'Anytime').click();
    await flush();
    expect($(el2, '[name="startDate"]')).toBeNull();
    await save(el2);
    const [anytime] = await store.listItems('global', 'global');
    expect(anytime).toMatchObject({ text: 'Someday', startDate: '' });
    expect(anytime.date).toBeUndefined();
  });

  it('edits an existing task, removes a list item, and deletes (soft)', async () => {
    const t = { ...blank(), text: 'Plan', startDate: '2026-12-14', startTime: '20:30', endDate: '2026-12-14', endTime: '21:00', date: '2026-12-14', before: ['A', 'B'] };
    await store.saveItem(t);
    const { el } = await mount(t, false);
    expect($(el, '.heading').textContent).toBe('Edit task');
    expect($$(el, '.items li span').map((s) => s.textContent)).toEqual(['A', 'B']);
    $(el, '.remove').click();
    await flush();
    await save(el);
    expect((await store.listItems('day', '2026-12-14'))[0].before).toEqual(['B']);
    document.body.replaceChildren();
    const { el: el2, closed } = await mount((await store.listItems('day', '2026-12-14'))[0], false);
    $(el2, '.danger').click();
    await flush();
    expect(closed).toHaveBeenCalled();
    expect(await store.listItems('day', '2026-12-14')).toEqual([]);
  });
});
