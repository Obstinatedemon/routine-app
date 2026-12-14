import { createElement } from 'lwc';
import Search from 'app/search';
import { createLocalStore, setStore } from 'data/store';

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];

// Mon 14 Dec 2026.
const now = new Date(2026, 11, 14, 9, 0);
const schedule = {
  id: 'v', updatedAt: 1, deleted: false, effectiveFrom: '2026-11-20', dayDetails: {},
  blocks: [{ id: 'g', key: 'gym', title: 'Gym', start: '08:00', end: '09:00', days: [1], category: 'gym', detail: 'Bring the knee strap' }]
};
const task = { updatedAt: 1, deleted: false, kind: 'task', done: false, category: 'personal', scope: 'day', scopeKey: '2026-12-14', date: '2026-12-14' };

let store;
beforeEach(async () => {
  localStorage.clear();
  store = createLocalStore('search-ui');
  setStore(store);
  await store.saveItem({ ...task, id: 't1', text: 'Call the dentist' });
  await store.setBlockStatus('2026-12-12', 'gym', 'skipped', 'Knee hurt');
  await store.setBlockStatus('2025-12-01', 'gym', 'skipped', 'Knee too old to show');
});
afterEach(() => {
  document.body.replaceChildren();
  setStore(null);
});

async function mount() {
  const el = createElement('app-search', { is: Search });
  el.schedule = schedule;
  el.now = now;
  document.body.appendChild(el);
  await flush();
  return el;
}

async function type(el, text) {
  const input = $(el, '.query');
  input.value = text;
  input.dispatchEvent(new CustomEvent('input'));
  await flush();
}

describe('app-search (RT-22)', () => {
  it('focuses the box and asks for two letters', async () => {
    const el = await mount();
    expect(el.shadowRoot.activeElement).toBe($(el, '.query'));
    expect($(el, '.summary').textContent).toBe('Type at least 2 letters to search tasks, remarks and timetable notes.');
    await type(el, 'k');
    expect($$(el, '.result')).toHaveLength(0);
  });

  it('shows results as you type, with where each came from and the match marked', async () => {
    const el = await mount();
    await type(el, 'kne');
    expect($(el, '.summary').textContent).toBe('2 results');
    expect($$(el, '.result .meta').map((m) => m.textContent)).toEqual(['Remark · Skipped · Sat 12 Dec', 'Timetable · Week timetable']);
    expect($$(el, '.result .title').map((t) => t.textContent)).toEqual(['Gym', 'Gym']);
    expect($$(el, 'mark').map((m) => m.textContent)).toEqual(['Kne', 'kne']);
    await type(el, 'dentist');
    expect($$(el, '.result .text').map((t) => t.textContent)).toEqual(['Call the dentist']);
    expect($(el, '.result .title')).toBeNull(); // the task text is the match itself
    await type(el, 'zebra');
    expect($(el, '.summary').textContent).toBe('Nothing matches that.');
  });

  it('finds a task added while the screen is open', async () => {
    const el = await mount();
    await type(el, 'plumber');
    expect($$(el, '.result')).toHaveLength(0);
    await store.saveItem({ ...task, id: 't2', text: 'Ring the plumber' });
    await flush();
    expect($$(el, '.result .text').map((t) => t.textContent)).toEqual(['Ring the plumber']);
    expect($(el, '.summary').textContent).toBe('1 result');
  });

  it('says when the notes could not load', async () => {
    store.listAllItems = () => Promise.reject(new Error('offline'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const el = await mount();
    expect($(el, '.error').textContent).toBe('Couldn’t load your notes. Check your connection and try again.');
    console.error.mockRestore();
  });

  it('goes back to Today', async () => {
    const el = await mount();
    const close = jest.fn();
    el.addEventListener('close', close);
    $(el, '.back').click();
    expect(close).toHaveBeenCalled();
  });
});

describe('edit and delete a task from search (RT-95)', () => {
  it('offers Edit and Delete on tasks only', async () => {
    const el = await mount();
    await type(el, 'e');
    await type(el, 'den');
    expect($$(el, '.result .act').map((b) => b.getAttribute('aria-label'))).toEqual(['Edit Call the dentist', 'Delete Call the dentist']);
    await type(el, 'knee');
    expect($(el, '.result .act')).toBeNull(); // a remark or timetable note is edited in its block
  });

  it('opens the task in the editor and shows the saved change', async () => {
    const el = await mount();
    await type(el, 'den');
    $(el, '.act').click();
    await flush();
    const editor = $(el, 'app-task-editor');
    expect(editor.task).toMatchObject({ id: 't1', text: 'Call the dentist' });
    await store.saveItem({ ...task, id: 't1', text: 'Call the dentist at 5' });
    editor.dispatchEvent(new CustomEvent('close'));
    await flush();
    expect($(el, 'app-task-editor')).toBeNull();
    expect($(el, '.result .text').textContent).toBe('Call the dentist at 5');
  });

  it('deletes a task at once, and Undo brings it back', async () => {
    const el = await mount();
    await type(el, 'den');
    $(el, '.act.danger').click();
    await flush();
    expect($(el, '.result')).toBeNull();
    expect($(el, '.undo-bar span').textContent).toBe('Deleted “Call the dentist”.');
    expect(await store.listAllItems()).toEqual([]);
    $(el, '.undo').click();
    await flush();
    expect($(el, '.undo-bar')).toBeNull();
    expect($$(el, '.result')).toHaveLength(1);
    expect((await store.listAllItems())[0]).toMatchObject({ id: 't1', deleted: false });
  });
});
