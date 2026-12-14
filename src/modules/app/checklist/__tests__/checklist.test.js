import { createElement } from 'lwc';
import Checklist from 'app/checklist';

const items = [
  { id: 'o1', text: 'Warm-up', subs: [] },
  { id: 'o2', text: 'Lifting', subs: [{ id: 's1', text: 'Squats' }, { id: 's2', text: 'Lunges' }] },
  { id: 'o3', text: 'Abs', subs: [] },
  { id: 'o4', text: 'Stretching', subs: [] },
  { id: 'o5', text: 'Cool down', subs: [] }
];

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const texts = (el, sel) => $$(el, sel).map((n) => n.textContent.trim());

function mount(props) {
  const el = createElement('app-checklist', { is: Checklist });
  Object.assign(el, props);
  document.body.appendChild(el);
  return el;
}

afterEach(() => document.body.replaceChildren());

describe('app-checklist: ticking', () => {
  it('shows progress and ticked objectives, with sub-step counts', () => {
    const el = mount({ items, checked: ['o1', 's1'] });
    expect($(el, '.title').textContent).toBe('Tasks · 1 of 5 done');
    expect($$(el, '.row input')[0].checked).toBe(true);
    expect($$(el, '.row')[0].className).toContain('done');
    expect(texts(el, '.meta')).toEqual(['1/2 sub-steps']);
  });

  it('draws every checkbox round (RT-80)', async () => {
    const el = mount({ items, checked: [] });
    $(el, '[aria-label="Show sub-steps of Lifting"]').click();
    await flush();
    const boxes = $$(el, 'input[type="checkbox"]');
    expect(boxes).toHaveLength(7);
    expect(boxes.every((b) => b.classList.contains('round'))).toBe(true);
  });

  it('fires toggle with the id of the objective or sub-step', async () => {
    const el = mount({ items, checked: [] });
    const onToggle = jest.fn();
    el.addEventListener('toggle', onToggle);
    $$(el, '.row input')[0].click();
    $(el, '[aria-label="Show sub-steps of Lifting"]').click();
    await flush();
    $$(el, '.sub input')[1].click();
    expect(onToggle.mock.calls.map((c) => c[0].detail.id)).toEqual(['o1', 's2']);
  });

  it('offers to open only objectives that have sub-steps', () => {
    const el = mount({ items, checked: [] });
    expect($$(el, '.row .icon').map((b) => b.getAttribute('aria-label'))).toEqual(['Show sub-steps of Lifting']);
  });

  it('folds long lists behind Show all', async () => {
    const el = mount({ items, checked: [], maxVisible: '4' });
    expect($$(el, '.row')).toHaveLength(4);
    expect($(el, '.more').textContent).toBe('Show all 5 (1 more)');
    $(el, '.more').click();
    await flush();
    expect($$(el, '.row')).toHaveLength(5);
    expect($(el, '.more').textContent).toBe('Show fewer');
  });
});

describe('app-checklist: editing', () => {
  const lastItems = (fn) => fn.mock.calls.at(-1)[0].detail.items;

  it('adds an objective, ignoring empty text', async () => {
    const el = mount({ items: items.slice(0, 1), editable: true });
    const onUpdate = jest.fn();
    el.addEventListener('update', onUpdate);
    const form = $(el, 'form.add:last-of-type');
    form.dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    expect(onUpdate).not.toHaveBeenCalled();
    form.elements.text.value = '  Stretching ';
    form.dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    const out = lastItems(onUpdate);
    expect(out.map((o) => o.text)).toEqual(['Warm-up', 'Stretching']);
    expect(out[1].id).toEqual(expect.any(String));
    expect(form.elements.text.value).toBe('');
  });

  it('removes an objective and a sub-step', async () => {
    const el = mount({ items: items.slice(0, 2), editable: true });
    const onUpdate = jest.fn();
    el.addEventListener('update', onUpdate);
    $(el, '[aria-label="Remove Warm-up"]').click();
    expect(lastItems(onUpdate).map((o) => o.id)).toEqual(['o2']);
    $(el, '[aria-label="Show sub-steps of Lifting"]').click();
    await flush();
    $(el, '[aria-label="Remove Squats"]').click();
    expect(lastItems(onUpdate)[1].subs.map((s) => s.text)).toEqual(['Lunges']);
  });

  it('adds a sub-step to the objective it was opened from', async () => {
    const el = mount({ items: items.slice(0, 2), editable: true });
    const onUpdate = jest.fn();
    el.addEventListener('update', onUpdate);
    $(el, '[aria-label="Show sub-steps of Warm-up"]').click();
    await flush();
    const form = $(el, '.subs form');
    form.elements.text.value = 'Skipping rope';
    form.dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    expect(lastItems(onUpdate)[0].subs.map((s) => s.text)).toEqual(['Skipping rope']);
  });

  it('has no checkboxes and says when the list is empty', () => {
    const el = mount({ items: [], editable: true });
    expect($$(el, 'input[type="checkbox"]')).toHaveLength(0);
    expect($(el, '.empty').textContent).toBe('No tasks yet.');
    // The editor gives each list its own heading, so the checklist shows none.
    expect($(el, '.title')).toBeNull();
  });
});

describe('app-checklist: flat lists', () => {
  const steps = [{ id: 'a1', text: 'Drink water' }, { id: 'a2', text: 'Log the workout' }];

  it('adds items without sub-steps, with its own labels', () => {
    const el = mount({ items: [], editable: true, flat: true, addLabel: 'Add an after-step', emptyText: 'No follow-up steps.' });
    const onUpdate = jest.fn();
    el.addEventListener('update', onUpdate);
    expect($(el, '.empty').textContent).toBe('No follow-up steps.');
    const form = $(el, 'form.add');
    expect(form.elements.text.getAttribute('aria-label')).toBe('Add an after-step');
    form.elements.text.value = 'Stretch';
    form.dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    expect(onUpdate.mock.calls[0][0].detail.items).toEqual([{ id: expect.any(String), text: 'Stretch' }]);
  });

  it('offers no way to open items, in either mode', () => {
    const edit = mount({ items: steps, editable: true, flat: true });
    expect($$(edit, '[aria-expanded]')).toHaveLength(0);
    const tick = mount({ items: steps, checked: ['a2'], flat: true, heading: 'After you finish' });
    expect($$(tick, '[aria-expanded]')).toHaveLength(0);
    expect($(tick, '.title').textContent).toBe('After you finish · 1 of 2 done');
  });
});
