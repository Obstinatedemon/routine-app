import { createElement } from 'lwc';
import DayBlockForm from 'app/dayBlockForm';

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const gym = { key: 'gym', title: 'Gym', start: '08:30', end: '10:30', category: 'gym' };

function mount(props = {}) {
  const el = createElement('app-day-block-form', { is: DayBlockForm });
  Object.assign(el, props);
  document.body.appendChild(el);
  return el;
}
const set = (el, name, value) => { $(el, `[name="${name}"]`).value = value; };
const submit = async (el, sel = 'form.fields') => {
  $(el, sel).dispatchEvent(new CustomEvent('submit', { cancelable: true }));
  await flush();
};

afterEach(() => document.body.replaceChildren());

describe('app-day-block-form (RT-79)', () => {
  it('changes a block for today: name, times and category', async () => {
    const el = mount({ block: gym });
    const save = jest.fn();
    el.addEventListener('save', save);
    await flush();
    expect($(el, 'h2').textContent).toBe('Change Gym for today');
    expect($(el, '[name="title"]').value).toBe('Gym');
    expect($(el, '[name="start"]').value).toBe('08:30');
    expect($(el, '[name="category"]').value).toBe('gym');
    set(el, 'title', ' Swim ');
    set(el, 'start', '07:00');
    set(el, 'end', '08:00');
    set(el, 'category', 'run');
    await submit(el);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ detail: { title: 'Swim', category: 'run', start: '07:00', end: '08:00' } }));
  });

  it('adds a new block, with no remove until it exists', async () => {
    const el = mount();
    await flush();
    expect($(el, 'h2').textContent).toBe('Add a block for today');
    expect($(el, '[name="title"]').value).toBe('');
    expect($(el, '[name="category"]').value).toBe('personal');
    expect($(el, '.danger')).toBeNull();
  });

  it('asks for a name and both times, and an end after the start', async () => {
    const el = mount();
    const save = jest.fn();
    el.addEventListener('save', save);
    await flush();
    await submit(el);
    expect($(el, '.error').textContent).toBe('Give the block a name.');
    set(el, 'title', 'Dentist');
    set(el, 'start', '11:00');
    await submit(el);
    expect($(el, '.error').textContent).toBe('Pick a start and an end time.');
    set(el, 'end', '11:00');
    await submit(el);
    expect($(el, '.error').textContent).toBe('The end must come after the start.');
    set(el, 'start', '23:00');
    set(el, 'end', '01:00'); // past midnight is fine
    await submit(el);
    expect($(el, '.error')).toBeNull();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('offers Remove for an added block, and no task fields: tasks are edited in the list (RT-81)', async () => {
    const el = mount({ block: gym, removable: true });
    const remove = jest.fn();
    const cancel = jest.fn();
    el.addEventListener('remove', remove);
    el.addEventListener('cancel', cancel);
    await flush();
    expect($(el, 'h3')).toBeNull();
    expect($$(el, 'input').map((i) => i.name)).toEqual(['title', 'start', 'end']);
    $(el, '.danger').click();
    expect(remove).toHaveBeenCalled();
    $(el, '.secondary').click();
    expect(cancel).toHaveBeenCalled();
  });

  it('hides Remove for a timetable block', async () => {
    const el = mount({ block: gym });
    await flush();
    expect($(el, '.danger')).toBeNull();
  });
});
