import { createElement } from 'lwc';
import Goals from 'app/goals';
import { createLocalStore, setStore } from 'data/store';
import { newGoal } from 'data/goals';

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];

const dec14 = new Date(2026, 11, 14, 9, 0);
const NS = 'goals-test';

let store;
beforeEach(() => {
  localStorage.clear();
  store = createLocalStore(NS);
  setStore(store);
});
afterEach(() => {
  document.body.replaceChildren();
  setStore(null);
});

async function mount(now = dec14) {
  const el = createElement('app-goals', { is: Goals });
  el.now = now;
  document.body.appendChild(el);
  await flush();
  return el;
}

const goalRow = (el, title) => $$(el, 'li.goal').find((li) => li.querySelector('.title').textContent === title);

async function setField(el, name, value) {
  const input = $(el, `[name="${name}"]`);
  input.value = value;
  input.dispatchEvent(new CustomEvent('change'));
  await flush();
}

describe('app-goals: list (RT-17)', () => {
  it('with no goals, says so and offers to add one', async () => {
    const el = await mount();
    expect($(el, '.empty').textContent).toBe('No goals yet. Add one to track your progress.');
    expect($(el, '.add').textContent).toBe('+ Add goal');
  });

  it('groups goals into Today, This month and Long-term, with bar and amount', async () => {
    await store.saveGoal(newGoal({ horizon: 'long', title: 'Save', unit: 'k', target: 100, progress: 25 }, dec14));
    await store.saveGoal(newGoal({ horizon: 'daily', title: 'Water', unit: 'glasses', target: 8, progress: 2 }, dec14));
    await store.saveGoal(newGoal({ horizon: 'monthly', title: 'Read', unit: 'books', target: 2 }, dec14));
    const el = await mount();
    expect($$(el, 'section h2').map((h) => h.textContent)).toEqual(['Today', 'This month', 'Long-term']);
    const water = goalRow(el, 'Water');
    expect(water.querySelector('.amount').textContent).toBe('2 / 8 glasses');
    expect(water.querySelector('.bar').getAttribute('aria-valuenow')).toBe('25');
    expect(water.querySelector('.fill').style.width).toBe('25%');
    expect($(el, '.empty')).toBeNull();
  });

  it('a daily goal from yesterday shows 0 today', async () => {
    await store.saveGoal(newGoal({ horizon: 'daily', title: 'Water', unit: 'glasses', target: 8, progress: 5 }, new Date(2026, 11, 13, 9)));
    const el = await mount();
    expect(goalRow(el, 'Water').querySelector('.amount').textContent).toBe('0 / 8 glasses');
    expect(goalRow(el, 'Water').querySelector('.less').disabled).toBe(true);
  });

  it('shows a goal another device saved', async () => {
    const el = await mount();
    await store.saveGoal(newGoal({ horizon: 'daily', title: 'Walk', unit: 'km', target: 5 }, dec14));
    await flush();
    expect(goalRow(el, 'Walk')).toBeTruthy();
  });
});

describe('app-goals: progress by hand (RT-18)', () => {
  it('+ and − change the value and save each change, which survives a restart', async () => {
    await store.saveGoal(newGoal({ horizon: 'daily', title: 'Water', unit: 'glasses', target: 8, progress: 2 }, dec14));
    const el = await mount();
    goalRow(el, 'Water').querySelector('.more').click();
    await flush();
    goalRow(el, 'Water').querySelector('.more').click();
    await flush();
    goalRow(el, 'Water').querySelector('.less').click();
    await flush();
    expect(goalRow(el, 'Water').querySelector('.amount').textContent).toBe('3 / 8 glasses');
    expect(goalRow(el, 'Water').querySelector('.more').getAttribute('aria-label')).toBe('More: Water');

    // Restart: a fresh store reading the same saved data.
    document.body.replaceChildren();
    setStore(createLocalStore(NS));
    const again = await mount();
    expect(goalRow(again, 'Water').querySelector('.amount').textContent).toBe('3 / 8 glasses');
  });

  it('a yes/no goal shows a checkbox that ticks and unticks, saved', async () => {
    await store.saveGoal(newGoal({ horizon: 'daily', title: 'Meditate', unit: '', target: 1 }, dec14));
    const el = await mount();
    const row = goalRow(el, 'Meditate');
    expect(row.querySelector('.step')).toBeNull();
    const box = row.querySelector('.check');
    expect(box.getAttribute('aria-checked')).toBe('false');
    box.click();
    await flush();
    expect(goalRow(el, 'Meditate').querySelector('.check').getAttribute('aria-checked')).toBe('true');
    expect(goalRow(el, 'Meditate').querySelector('.amount').textContent).toBe('Done');
    expect((await store.listGoals('daily'))[0]).toMatchObject({ progress: 1, period: '2026-12-14' });
    goalRow(el, 'Meditate').querySelector('.check').click();
    await flush();
    expect((await store.listGoals('daily'))[0].progress).toBe(0);
  });

  it('a reached goal is marked as reached', async () => {
    await store.saveGoal(newGoal({ horizon: 'long', title: 'Save', unit: 'k', target: 10, progress: 9 }, dec14));
    const el = await mount();
    expect(goalRow(el, 'Save').classList.contains('reached')).toBe(false);
    goalRow(el, 'Save').querySelector('.more').click();
    await flush();
    expect(goalRow(el, 'Save').classList.contains('reached')).toBe(true);
  });
});

describe('app-goals: add, edit, delete (RT-17)', () => {
  it('adds a goal from the form, after checking it', async () => {
    const el = await mount();
    $(el, '.add').click();
    await flush();
    expect($(el, 'form h2').textContent).toBe('New goal');
    expect($(el, '.danger')).toBeNull();
    $(el, 'form').dispatchEvent(new CustomEvent('submit'));
    await flush();
    expect($(el, 'form .error').textContent).toBe('Give the goal a name.');
    await setField(el, 'title', 'Read');
    await setField(el, 'horizon', 'monthly');
    expect($(el, '[name="progress"]').closest('label').querySelector('span').textContent).toBe('Done so far this month');
    await setField(el, 'target', '4');
    await setField(el, 'unit', 'books');
    await setField(el, 'progress', '1');
    $(el, 'form').dispatchEvent(new CustomEvent('submit'));
    await flush();
    expect($(el, 'form')).toBeNull();
    expect(goalRow(el, 'Read').querySelector('.amount').textContent).toBe('1 / 4 books');
    expect((await store.listGoals('monthly'))[0]).toMatchObject({ title: 'Read', target: 4, unit: 'books', progress: 1, period: '2026-12' });
  });

  it('edits a goal, typing a new value, and cancel changes nothing', async () => {
    const g = newGoal({ horizon: 'daily', title: 'Water', unit: 'glasses', target: 8, progress: 2 }, dec14);
    await store.saveGoal(g);
    const el = await mount();
    goalRow(el, 'Water').querySelector('.edit').click();
    await flush();
    expect($(el, 'form h2').textContent).toBe('Edit goal');
    expect($(el, '[name="title"]').value).toBe('Water');
    await setField(el, 'title', 'Nothing');
    $(el, '.secondary').click();
    await flush();
    expect(goalRow(el, 'Water')).toBeTruthy();

    goalRow(el, 'Water').querySelector('.edit').click();
    await flush();
    await setField(el, 'target', '10');
    await setField(el, 'progress', '6');
    $(el, 'form').dispatchEvent(new CustomEvent('submit'));
    await flush();
    const saved = await store.listGoals('daily');
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ id: g.id, target: 10, progress: 6 });
    expect(goalRow(el, 'Water').querySelector('.amount').textContent).toBe('6 / 10 glasses');
  });

  it('deletes a goal (soft delete)', async () => {
    const g = newGoal({ horizon: 'daily', title: 'Water', unit: 'glasses', target: 8 }, dec14);
    await store.saveGoal(g);
    const el = await mount();
    goalRow(el, 'Water').querySelector('.edit').click();
    await flush();
    $(el, '.danger').click();
    await flush();
    expect(goalRow(el, 'Water')).toBeUndefined();
    expect(await store.listGoals('daily')).toEqual([]);
    expect(JSON.parse(localStorage.getItem(`${NS}:goals`))[g.id].deleted).toBe(true);
  });
});

describe('app-goals: filled in from blocks (RT-19)', () => {
  const course = { id: 'c', key: 'course', title: 'Course', start: '18:00', end: '20:00', days: [1], category: 'learning' };
  const v1 = { id: 'v1', updatedAt: 1, deleted: false, effectiveFrom: '2026-01-01', dayDetails: {}, blocks: [course] };

  it('shows the source and the hours from done blocks, without counters, and follows marks', async () => {
    await store.saveSchedule(v1);
    await store.saveGoal({ ...newGoal({ horizon: 'daily', title: 'Learn', unit: 'hours', target: 4 }, dec14), auto: { category: 'learning', measure: 'hours', since: '2026-12-14' } });
    const el = await mount();
    const row = goalRow(el, 'Learn');
    expect(row.querySelector('.source').textContent).toBe('From Learning blocks');
    expect(row.querySelector('.step')).toBeNull();
    expect(row.querySelector('.amount').textContent).toBe('0 / 4 hours');
    await store.setBlockStatus('2026-12-14', 'course', 'done');
    await flush();
    expect(goalRow(el, 'Learn').querySelector('.amount').textContent).toBe('2 / 4 hours');
    await store.setBlockStatus('2026-12-14', 'course', null);
    await flush();
    expect(goalRow(el, 'Learn').querySelector('.amount').textContent).toBe('0 / 4 hours');
  });

  it('the form links a goal to blocks, suggests hours as the unit, and can unlink it', async () => {
    await store.saveSchedule(v1);
    await store.setBlockStatus('2026-12-14', 'course', 'done');
    const el = await mount();
    $(el, '.add').click();
    await flush();
    await setField(el, 'title', 'Learn');
    await setField(el, 'target', '10');
    expect($(el, '[name="category"]')).toBeNull();
    $(el, '.switch-row').click();
    await flush();
    expect($(el, '.switch-row').getAttribute('aria-checked')).toBe('true');
    expect($(el, '[name="progress"]')).toBeNull();
    expect($(el, '[name="unit"]').value).toBe('hours');
    await setField(el, 'category', 'learning');
    await setField(el, 'measure', 'hours');
    $(el, 'form').dispatchEvent(new CustomEvent('submit'));
    await flush();
    const [saved] = await store.listGoals('daily');
    expect(saved.auto).toEqual({ category: 'learning', measure: 'hours', since: '2026-12-14' });
    expect(goalRow(el, 'Learn').querySelector('.amount').textContent).toBe('2 / 10 hours');

    goalRow(el, 'Learn').querySelector('.edit').click();
    await flush();
    expect($(el, '.switch-row').getAttribute('aria-checked')).toBe('true');
    $(el, '.switch-row').click();
    await flush();
    $(el, 'form').dispatchEvent(new CustomEvent('submit'));
    await flush();
    expect((await store.listGoals('daily'))[0].auto).toBeNull();
    expect(goalRow(el, 'Learn').querySelector('.more')).not.toBeNull();
  });

  it('editing keeps the day a long-term goal was linked while its blocks stay the same', async () => {
    await store.saveGoal({ ...newGoal({ horizon: 'long', title: 'Learn', unit: 'hours', target: 100 }, dec14), auto: { category: 'learning', measure: 'hours', since: '2026-11-01' } });
    const el = await mount();
    goalRow(el, 'Learn').querySelector('.edit').click();
    await flush();
    await setField(el, 'target', '200');
    $(el, 'form').dispatchEvent(new CustomEvent('submit'));
    await flush();
    expect((await store.listGoals('long'))[0].auto.since).toBe('2026-11-01');
    goalRow(el, 'Learn').querySelector('.edit').click();
    await flush();
    await setField(el, 'category', 'work');
    $(el, 'form').dispatchEvent(new CustomEvent('submit'));
    await flush();
    expect((await store.listGoals('long'))[0].auto).toEqual({ category: 'work', measure: 'hours', since: '2026-12-14' });
  });
});
