import { createElement } from 'lwc';
import BlockForm from 'app/blockForm';

const gym = { id: 'g1', key: 'gym', title: 'Gym', start: '08:30', end: '10:30', days: [1, 2], category: 'gym' };
const lunch = { id: 'l1', key: 'lunch', title: 'Lunch', start: '13:00', end: '13:30', days: [1], category: 'meal' };

const flush = () => Promise.resolve();

function mount(block, blocks = [gym, lunch]) {
  const el = createElement('app-block-form', { is: BlockForm });
  el.block = block;
  el.blocks = blocks;
  document.body.appendChild(el);
  return el;
}

const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];

async function type(el, name, value, eventName = 'change') {
  const input = $(el, `[name="${name}"]`);
  input.value = value;
  input.dispatchEvent(new CustomEvent(eventName));
  await flush();
}

async function submit(el) {
  $(el, 'form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
  await flush();
}

afterEach(() => {
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('app-block-form', () => {
  it('shows a new-block form without a delete button', () => {
    const el = mount({ title: '', start: '', end: null, days: [1], category: 'routine' });
    expect($(el, 'h2').textContent).toBe('New block');
    expect($(el, '.danger')).toBeNull();
    expect($(el, '[data-day="1"]').getAttribute('aria-pressed')).toBe('true');
  });

  it('flags an overlap before saving, and saves only when the user taps Save anyway', async () => {
    const el = mount({ title: '', start: '', end: null, days: [1], category: 'routine' });
    const onSave = jest.fn();
    el.addEventListener('save', onSave);

    await type(el, 'title', 'Run', 'input');
    await type(el, 'start', '10:00');
    await type(el, 'end', '11:00');

    expect($(el, '.warning').textContent).toContain('Gym (8:30 AM–10:30 AM) on Mon');
    expect($(el, 'button[type="submit"]').textContent).toBe('Save anyway');
    expect(onSave).not.toHaveBeenCalled();

    await submit(el);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].detail).toMatchObject({ title: 'Run', start: '10:00', end: '11:00', days: [1] });
  });

  it('shows no warning and a plain Save when nothing overlaps', async () => {
    const el = mount({ title: '', start: '', end: null, days: [1], category: 'routine' });
    await type(el, 'title', 'Read', 'input');
    await type(el, 'start', '20:00');
    expect($(el, '.warning')).toBeNull();
    expect($(el, 'button[type="submit"]').textContent).toBe('Save');
  });

  it('shows errors and does not save an incomplete block', async () => {
    const el = mount({ title: '', start: '', end: null, days: [1], category: 'routine' });
    const onSave = jest.fn();
    el.addEventListener('save', onSave);
    await submit(el);
    expect(onSave).not.toHaveBeenCalled();
    const errors = $$(el, '.error').map((e) => e.textContent);
    expect(errors).toEqual(['Enter a title.', 'Enter a start time.']);
    expect($(el, '[name="title"]').getAttribute('aria-invalid')).toBe('true');
  });

  it('saves an edit with the same id and key', async () => {
    const el = mount(gym);
    const onSave = jest.fn();
    el.addEventListener('save', onSave);
    await type(el, 'title', 'Weights', 'input');
    await submit(el);
    expect(onSave.mock.calls[0][0].detail).toMatchObject({ id: 'g1', key: 'gym', title: 'Weights' });
  });

  it('stores an end of 00:00 as 24:00', async () => {
    const el = mount({ title: 'Wind down', start: '23:30', end: null, days: [3], category: 'sleep' });
    const onSave = jest.fn();
    el.addEventListener('save', onSave);
    await type(el, 'end', '00:00');
    await submit(el);
    expect(onSave.mock.calls[0][0].detail.end).toBe('24:00');
  });

  it('shows categories as labelled radio chips and saves the one picked', async () => {
    const el = mount(gym);
    const onSave = jest.fn();
    el.addEventListener('save', onSave);

    const chips = $$(el, '.cat');
    expect(chips.map((c) => c.textContent.trim())).toContain('Skin care');
    expect($(el, 'input[name="category"]:checked').value).toBe('gym');
    expect($(el, '.cat.on').textContent.trim()).toBe('Gym');

    $(el, 'input[name="category"][value="care"]').click();
    await flush();
    expect($(el, '.cat.on').textContent.trim()).toBe('Skin care');
    await submit(el);
    expect(onSave.mock.calls[0][0].detail.category).toBe('care');
  });

  it('keeps a category the editor does not offer', () => {
    const el = mount({ ...gym, category: 'temple' });
    expect($(el, '.cat.on').textContent.trim()).toBe('Temple');
  });

  it('turns the optional switch on and saves it', async () => {
    const el = mount(gym);
    const onSave = jest.fn();
    el.addEventListener('save', onSave);
    const sw = $(el, '[role="switch"]');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    sw.click();
    await flush();
    expect(sw.getAttribute('aria-checked')).toBe('true');
    await submit(el);
    expect(onSave.mock.calls[0][0].detail.optional).toBe(true);
  });

  it('goes back without saving from the back button', () => {
    const el = mount(gym);
    const onCancel = jest.fn();
    el.addEventListener('cancel', onCancel);
    $(el, '.back').click();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('asks for a second tap before deleting', async () => {
    const el = mount(gym);
    const onDelete = jest.fn();
    el.addEventListener('delete', onDelete);
    $(el, '.danger').click();
    await flush();
    expect(onDelete).not.toHaveBeenCalled();
    expect($(el, '.danger').textContent).toBe('Tap again to delete');
    $(el, '.danger').click();
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete.mock.calls[0][0].detail).toEqual({ id: 'g1' });
  });
});

describe('objectives', () => {
  const objectives = [
  { id: 'o1', text: 'Warm-up' },
  { id: 'o2', text: 'Lifting', subs: [{ id: 's1', text: 'Squats' }] }
];

  it('edits objectives in the form and saves them with the block', async () => {
    const el = mount({ ...gym, objectives });
    const list = $(el, 'app-checklist');
    expect(list.editable).toBe(true);
    expect(list.items).toEqual(objectives);
    expect($(el, '.hint + app-checklist').previousElementSibling.textContent).toContain('every time Gym repeats');
    list.dispatchEvent(new CustomEvent('update', { detail: { items: objectives.slice(1) } }));
    await flush();
    const onSave = jest.fn();
    el.addEventListener('save', onSave);
    $(el, 'form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    expect(onSave.mock.calls[0][0].detail).toMatchObject({ id: 'g1', key: 'gym', objectives: objectives.slice(1) });
  });

  it('saves no objectives field when the list is empty', async () => {
    const el = mount(gym);
    const onSave = jest.fn();
    el.addEventListener('save', onSave);
    $(el, 'form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    expect(onSave.mock.calls[0][0].detail).not.toHaveProperty('objectives');
  });
});

describe('before and after lists', () => {
  const before = [{ id: 'b1', text: 'Banana eaten' }];
  const after = [{ id: 'a1', text: 'Drink water' }];
  const lists = (el) => Object.fromEntries($$(el, 'app-checklist').map((c) => [c.dataset.list, c]));

  it('edits both lists as plain lists with their own labels', () => {
    const el = mount({ ...gym, before, after });
    const { before: b, after: a } = lists(el);
    expect([b.flat, b.editable, b.items, b.addLabel, b.emptyText]).toEqual([true, true, before, 'Add a prerequisite', 'Nothing needed first.']);
    expect([a.flat, a.items, a.addLabel, a.emptyText]).toEqual([true, after, 'Add an after-step', 'No follow-up steps.']);
    expect(lists(el).objectives.flat).toBeFalsy();
    const text = el.shadowRoot.textContent;
    expect(text).toContain('Shown on Today when Gym is up next.');
    expect(text).toContain('Follow-up steps, ticked off once Gym is marked done.');
  });

  it('saves each list it changed, and leaves out empty ones', async () => {
    const el = mount({ ...gym, objectives: [{ id: 'o1', text: 'Warm-up' }], before, after });
    lists(el).after.dispatchEvent(new CustomEvent('update', { detail: { items: [...after, { id: 'a2', text: 'Log it' }] } }));
    lists(el).before.dispatchEvent(new CustomEvent('update', { detail: { items: [] } }));
    await flush();
    const onSave = jest.fn();
    el.addEventListener('save', onSave);
    $(el, 'form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    const saved = onSave.mock.calls[0][0].detail;
    expect(saved.after.map((i) => i.text)).toEqual(['Drink water', 'Log it']);
    expect(saved.objectives).toEqual([{ id: 'o1', text: 'Warm-up' }]);
    expect(saved).not.toHaveProperty('before');
    expect(saved.key).toBe('gym');
  });
});

describe('remark switch', () => {
  const remarkSwitch = (el) => $$(el, '[role="switch"]').find((s) => s.textContent.includes('Ask me for a remark'));
  const save = (el) => {
    const onSave = jest.fn();
    el.addEventListener('save', onSave);
    $(el, 'form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    return onSave.mock.calls[0][0].detail;
  };

  it('is off by default, and an off switch is not saved', () => {
    const el = mount(gym);
    expect(remarkSwitch(el).getAttribute('aria-checked')).toBe('false');
    expect(save(el)).not.toHaveProperty('askRemark');
  });

  it('turns on and saves with the block', async () => {
    const el = mount(gym);
    remarkSwitch(el).click();
    await flush();
    expect(remarkSwitch(el).getAttribute('aria-checked')).toBe('true');
    expect(save(el)).toMatchObject({ key: 'gym', askRemark: true });
  });

  it('shows a block’s saved setting and turns it off', async () => {
    const el = mount({ ...gym, askRemark: true });
    expect(remarkSwitch(el).getAttribute('aria-checked')).toBe('true');
    remarkSwitch(el).click();
    await flush();
    expect(save(el)).not.toHaveProperty('askRemark');
  });
});
