import { createElement } from 'lwc';
import History from 'app/history';
import { createLocalStore, setStore } from 'data/store';

const settle = () => new Promise((r) => setTimeout(r, 0));
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];

// Mon 14 Dec 2026. Gym Mon–Sat and Read every day from 20 Nov; Temple is optional.
const now = new Date(2026, 11, 14, 9, 30);
const gym = { id: 'g', key: 'gym', title: 'Gym', start: '08:30', end: '10:30', days: [1, 2, 3, 4, 5, 6], category: 'gym' };
const read = { id: 'r', key: 'read', title: 'Read', start: '21:00', end: '22:00', days: [0, 1, 2, 3, 4, 5, 6], category: 'learning' };
const temple = { id: 't', key: 'temple', title: 'Temple', start: '10:55', end: '11:15', days: [0, 1, 2, 3, 4, 5, 6], category: 'routine', optional: true };

let store;
beforeEach(async () => {
  localStorage.clear();
  store = createLocalStore('history-ui');
  setStore(store);
  await store.saveSchedule({ id: 'v', updatedAt: 1, deleted: false, effectiveFrom: '2026-11-20', dayDetails: {}, blocks: [gym, read, temple] });
  await store.setBlockStatus('2026-12-12', 'gym', 'done');
  await store.setBlockStatus('2026-12-12', 'read', 'done');
  await store.setBlockStatus('2026-12-11', 'gym', 'done');
  await store.setBlockStatus('2026-12-11', 'temple', 'done');
});
afterEach(() => {
  document.body.replaceChildren();
  setStore(null);
});

async function mount() {
  const el = createElement('app-history', { is: History });
  el.now = now;
  document.body.appendChild(el);
  await settle();
  return el;
}
const cell = (el, date) => $(el, `.cells button[data-date="${date}"]`);
// LWC may reorder classes when it updates them: compare them as sets.
const classes = (el, date) => [...cell(el, date).classList].sort();
const sorted = (list) => list.split(' ').sort();

describe('app-history', () => {
  it('shows five weeks, Monday first, ending this week', async () => {
    const el = await mount();
    const cells = $$(el, '.cells button');
    expect(cells).toHaveLength(35);
    expect(cells[0].dataset.date).toBe('2026-11-16');
    expect(cells[34].dataset.date).toBe('2026-12-20');
    expect(cells[0].textContent).toBe('16');
    // "Solid", not "darkest": in dark mode the complete shade is the brightest.
    expect($(el, '.hint').textContent).toBe('Solid orange days are complete. Optional blocks don’t count. Tap a day to see its blocks.');
  });

  it('shades each day by its required blocks done, and says so to screen readers', async () => {
    const el = await mount();
    expect(classes(el, '2026-12-12')).toEqual(sorted('cell l3'));
    expect(cell(el, '2026-12-12').getAttribute('aria-label')).toBe('Sat 12 Dec: 2 of 2 blocks done, complete');
    expect(classes(el, '2026-12-11')).toEqual(sorted('cell l2')); // 1 of 2; the temple doesn't count
    expect(classes(el, '2026-12-10')).toEqual(sorted('cell l0'));
    expect(classes(el, '2026-11-16')).toEqual(sorted('cell none')); // before the timetable
    expect(cell(el, '2026-11-16').getAttribute('aria-label')).toBe('Mon 16 Nov: no blocks to count');
    expect(classes(el, '2026-12-14')).toEqual(sorted('cell l0 today'));
  });

  it('greys out days still to come, which can’t be opened', async () => {
    const el = await mount();
    expect(classes(el, '2026-12-15')).toEqual(sorted('cell future'));
    expect(cell(el, '2026-12-15').disabled).toBe(true);
    expect(cell(el, '2026-12-15').getAttribute('aria-label')).toBe('Tue 15 Dec: still to come');
  });

  it('sums up the streak and the complete days so far', async () => {
    const el = await mount();
    // 20 Nov to 14 Dec = 25 days with blocks; only 12 Dec is complete, and 13 Dec breaks the streak.
    expect($(el, '.streak').textContent).toBe('No day streak yet');
    expect($(el, '.sub').textContent).toBe('1 of 25 days complete');
  });

  it('opens a tapped day, and updates when a block is marked', async () => {
    const el = await mount();
    const onOpen = jest.fn();
    el.addEventListener('openday', onOpen);
    cell(el, '2026-12-11').click();
    expect(onOpen.mock.calls[0][0].detail).toEqual({ date: '2026-12-11' });
    await store.setBlockStatus('2026-12-14', 'gym', 'done');
    await store.setBlockStatus('2026-12-14', 'read', 'done');
    await settle();
    expect(classes(el, '2026-12-14')).toEqual(sorted('cell l3 today'));
    expect($(el, '.sub').textContent).toBe('2 of 25 days complete');
  });
});

describe('app-history: week start (RT-57)', () => {
  const heads = (el) => $$(el, '.weekdays span').map((s) => s.textContent).join('');
  it('heads the columns from Monday, or from the day picked in Settings', async () => {
    const el = await mount();
    expect(heads(el)).toBe('MTWTFSS');
    expect($$(el, '.cells button')[0].dataset.date).toBe('2026-11-16');
    await store.saveSettings({ id: 's', updatedAt: 1, deleted: false, weekStart: 0 });
    await settle();
    await settle();
    expect(heads(el)).toBe('SMTWTFS');
    expect($$(el, '.cells button')[0].dataset.date).toBe('2026-11-15');
  });
});
