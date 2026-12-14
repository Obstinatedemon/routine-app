import { createElement } from 'lwc';
import BlockForm from 'app/blockForm';

const gym = { id: 'g1', key: 'gym', title: 'Gym', start: '08:30', end: '10:30', days: [1, 2], category: 'gym' };
const lunch = { id: 'l1', key: 'lunch', title: 'Lunch', start: '13:00', end: '13:30', days: [1], category: 'meal' };

const flush = () => Promise.resolve();

function mount(block, blocks = [gym, lunch]) {
  const el = createElement('app-block-form', { is: BlockForm });
  el.block = block;
  el.blocks = blocks;
  el.today = '2026-12-14';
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

  it('saves Takes meetings only when it is on (RT-58)', async () => {
    const el = mount(gym);
    const onSave = jest.fn();
    el.addEventListener('save', onSave);
    const sw = $(el, '.takes-meetings');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    await submit(el);
    expect('takesMeetings' in onSave.mock.calls[0][0].detail).toBe(false);
    sw.click();
    await flush();
    expect(sw.getAttribute('aria-checked')).toBe('true');
    await submit(el);
    expect(onSave.mock.calls[1][0].detail.takesMeetings).toBe(true);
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
    expect(onDelete.mock.calls[0][0].detail).toEqual({ id: 'g1', applyFrom: '2026-12-14' });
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

describe('repeat dates', () => {
  const status = (el) => [$(el, '.repeat-status strong').textContent, $(el, '.repeat-status span').textContent];
  const field = (el, name) => $(el, `[name="${name}"]`);
  const radio = (el, mode) => $(el, `input[name="endMode"][value="${mode}"]`);
  async function set(el, name, value, ev = 'change') {
    field(el, name).value = value;
    field(el, name).dispatchEvent(new CustomEvent(ev));
    await flush();
  }
  async function pick(el, mode) {
    radio(el, mode).checked = true;
    radio(el, mode).dispatchEvent(new CustomEvent('change'));
    await flush();
  }
  function save(el) {
    const onSave = jest.fn();
    el.addEventListener('save', onSave);
    $(el, 'form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    return onSave.mock.calls.length ? onSave.mock.calls[0][0].detail : null;
  }

  it('shows an existing block as starting any day and never ending', () => {
    const el = mount(gym);
    expect(field(el, 'startDate').value).toBe('');
    expect(radio(el, 'never').checked).toBe(true);
    expect(field(el, 'endDate').disabled).toBe(true);
    expect(field(el, 'repeatCount').disabled).toBe(true);
    expect(status(el)).toEqual(['Mon, Tue', 'No end date. It keeps repeating until you stop it.']);
    expect(el.shadowRoot.textContent).toContain('Outside these dates Gym won’t show on your day');
  });

  it('saves an end date, and the summary counts the days', async () => {
    const el = mount(gym);
    await set(el, 'startDate', '2026-12-14');
    await pick(el, 'date');
    expect(field(el, 'endDate').disabled).toBe(false);
    await set(el, 'endDate', '2026-12-22');
    expect(status(el)).toEqual(['Mon, Tue · 14 Dec 2026 → 22 Dec 2026', '4 times in this range, both dates included.']);
    const saved = save(el);
    expect(saved).toMatchObject({ id: 'g1', key: 'gym', startDate: '2026-12-14', endDate: '2026-12-22' });
    expect(saved).not.toHaveProperty('repeatCount');
    expect(saved).not.toHaveProperty('endMode');
  });

  it('saves after N times as a count and the end date it gives', async () => {
    const el = mount({ ...gym, startDate: '2026-12-14' });
    await pick(el, 'count');
    await set(el, 'repeatCount', '3', 'input');
    expect(status(el)).toEqual(['Mon, Tue · 14 Dec 2026 → 21 Dec 2026', '3 times. The last one is on 21 Dec 2026.']);
    expect(save(el)).toMatchObject({ startDate: '2026-12-14', endDate: '2026-12-21', repeatCount: 3 });
  });

  it('works the end out again when the days change', async () => {
    const el = mount({ ...gym, startDate: '2026-12-14', endDate: '2026-12-21', repeatCount: 3 });
    expect(radio(el, 'count').checked).toBe(true);
    expect(field(el, 'repeatCount').value).toBe('3');
    $(el, '[data-day="3"]').click(); // add Wednesday
    await flush();
    expect(save(el)).toMatchObject({ endDate: '2026-12-16', repeatCount: 3 });
  });

  it('drops the end when switched back to Never', async () => {
    const el = mount({ ...gym, startDate: '2026-12-14', endDate: '2026-12-21' });
    expect(radio(el, 'date').checked).toBe(true);
    await pick(el, 'never');
    const saved = save(el);
    expect(saved.startDate).toBe('2026-12-14');
    expect(saved).not.toHaveProperty('endDate');
  });

  it('will not save a repeat that makes no sense, and says why', async () => {
    const el = mount({ ...gym, startDate: '2026-12-14' });
    await pick(el, 'date');
    await set(el, 'endDate', '2026-12-01');
    expect(save(el)).toBeNull();
    expect($(el, '.repeat-status').className).toContain('invalid');
    expect(status(el)[0]).toBe('The end date is before the start');
    await set(el, 'endDate', '2026-12-30');
    expect($(el, '.repeat-status').className).not.toContain('invalid');
    expect(save(el)).toMatchObject({ endDate: '2026-12-30' });
  });

  it('does not flag an overlap with a block whose dates never meet', async () => {
    const lunchUntil = { ...lunch, start: '08:00', end: '09:00', endDate: '2026-12-13' };
    const el = mount({ ...gym, startDate: '2026-12-14' }, [gym, lunchUntil]);
    expect($(el, '.warning')).toBeNull();
    await set(el, 'startDate', '2026-12-01');
    expect($(el, '.warning')).not.toBeNull();
  });
});

describe('changes start on', () => {
  const from = (el) => $(el, '[name="applyFrom"]');
  function submit(el) {
    const onSave = jest.fn();
    el.addEventListener('save', onSave);
    $(el, 'form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    return onSave.mock.calls.length ? onSave.mock.calls[0][0].detail : null;
  }

  it('starts today by default, and can’t go earlier', () => {
    const el = mount(gym);
    expect(from(el).value).toBe('2026-12-14');
    expect(from(el).min).toBe('2026-12-14');
    expect(submit(el)).toMatchObject({ id: 'g1', applyFrom: '2026-12-14' });
  });

  it('starts on the date given by the screen, such as a planned change', () => {
    const el = createElement('app-block-form', { is: BlockForm });
    Object.assign(el, { block: gym, blocks: [gym], today: '2026-12-14', applyFrom: '2026-12-21' });
    document.body.appendChild(el);
    expect(from(el).value).toBe('2026-12-21');
  });

  it('saves with the date the user picks', async () => {
    const el = mount(gym);
    from(el).value = '2026-12-21';
    from(el).dispatchEvent(new CustomEvent('change'));
    await flush();
    const saved = submit(el);
    expect(saved).toMatchObject({ key: 'gym', applyFrom: '2026-12-21' });
  });

  it('refuses a past date, for saving and for deleting', async () => {
    const el = mount(gym);
    from(el).value = '2026-12-13';
    from(el).dispatchEvent(new CustomEvent('change'));
    await flush();
    expect(submit(el)).toBeNull();
    await flush();
    expect($(el, '[name="applyFrom"] + .error').textContent).toBe('Pick today or a later date.');
    expect(from(el).getAttribute('aria-invalid')).toBe('true');
    const onDelete = jest.fn();
    el.addEventListener('delete', onDelete);
    $(el, '.danger').click();
    await flush();
    $(el, '.danger').click();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('names the date when deleting from a later day', async () => {
    const el = mount(gym);
    from(el).value = '2026-12-21';
    from(el).dispatchEvent(new CustomEvent('change'));
    await flush();
    $(el, '.danger').click();
    await flush();
    expect($(el, '.danger').textContent).toBe('Tap again to delete from Mon 21 Dec');
    const onDelete = jest.fn();
    el.addEventListener('delete', onDelete);
    $(el, '.danger').click();
    expect(onDelete.mock.calls[0][0].detail).toEqual({ id: 'g1', applyFrom: '2026-12-21' });
  });
});

describe('reminder', () => {
  const select = (el) => $(el, 'select[name="remindBefore"]');
  const chosen = (el) => [...select(el).options].find((o) => o.selected).textContent;
  function save(el) {
    const onSave = jest.fn();
    el.addEventListener('save', onSave);
    $(el, 'form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    return onSave.mock.calls[0][0].detail;
  }
  async function choose(el, value) {
    select(el).value = String(value);
    select(el).dispatchEvent(new CustomEvent('change'));
    await flush();
  }

  it('offers 5, 10 or 60 minutes before, or only at the start; 5 by default and not stored', () => {
    const el = mount(gym);
    expect([...select(el).options].map((o) => o.textContent))
      .toEqual(['5 minutes before', '10 minutes before', '1 hour before', 'Only when it starts', 'Alarm when it starts']);
    expect(chosen(el)).toBe('5 minutes before');
    expect(save(el)).not.toHaveProperty('remindBefore');
  });

  it('saves another choice as minutes', async () => {
    const el = mount(gym);
    await choose(el, 60);
    expect(save(el).remindBefore).toBe(60);
  });

  it('shows and keeps "only when it starts"', async () => {
    const el = mount({ ...gym, remindBefore: 0 });
    expect(chosen(el)).toBe('Only when it starts');
    expect(save(el).remindBefore).toBe(0);
  });

  it('saves an alarm as alarm: true without a lead time, and says it rings until dismissed', async () => {
    const el = mount({ ...gym, remindBefore: 10 });
    await choose(el, 'alarm');
    const hints = [...el.shadowRoot.querySelectorAll('.hint')].map((h) => h.textContent);
    expect(hints).toContain('It rings until you dismiss or snooze it, even in quiet hours.');
    const saved = save(el);
    expect(saved.alarm).toBe(true);
    expect(saved).not.toHaveProperty('remindBefore');
  });

  it('shows a block’s alarm, and choosing minutes again drops it', async () => {
    const el = mount({ ...gym, alarm: true });
    expect(chosen(el)).toBe('Alarm when it starts');
    await choose(el, 10);
    const saved = save(el);
    expect(saved).not.toHaveProperty('alarm');
    expect(saved.remindBefore).toBe(10);
  });

  it('drops the field when set back to the default', async () => {
    const el = mount({ ...gym, remindBefore: 10 });
    await choose(el, 5);
    expect(save(el)).not.toHaveProperty('remindBefore');
  });

  it('is on by default; switching it off hides the lead time and saves remind: false', async () => {
    const el = mount({ ...gym, remindBefore: 60 });
    const sw = $(el, '.switch-row.remind');
    expect(sw.getAttribute('aria-checked')).toBe('true');
    sw.click();
    await flush();
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(select(el)).toBeNull();
    const saved = save(el);
    expect(saved.remind).toBe(false);
    expect(saved.remindBefore).toBe(60); // kept for when it is switched back on
  });

  it('switching back on stores nothing extra', async () => {
    const el = mount({ ...gym, remind: false });
    expect(select(el)).toBeNull();
    $(el, '.switch-row.remind').click();
    await flush();
    expect(select(el)).not.toBeNull();
    expect(save(el)).not.toHaveProperty('remind');
  });
});

describe('optional fields left empty (RT-74)', () => {
  it('shows empty boxes, never "undefined", for a block without them', () => {
    const el = mount({ id: 'r1', key: 'run', title: 'Run', start: '17:00', end: '18:00', days: [1, 4], category: 'run' });
    for (const name of ['detail', 'startDate', 'endDate', 'repeatCount']) {
      expect([name, $(el, `input[name="${name}"]`).value]).toEqual([name, '']);
    }
  });
});
