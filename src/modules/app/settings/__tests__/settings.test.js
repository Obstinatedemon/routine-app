import { createElement } from 'lwc';
import Settings from 'app/settings';
import { createLocalStore, setStore } from 'data/store';

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);

let store;
beforeEach(() => {
  localStorage.clear();
  store = createLocalStore('settings-test');
  setStore(store);
});
afterEach(() => {
  document.body.replaceChildren();
  setStore(null);
});

async function mount() {
  const el = createElement('app-settings', { is: Settings });
  document.body.appendChild(el);
  await flush();
  return el;
}

async function setTime(el, name, value) {
  const input = $(el, `input[name="${name}"]`);
  input.value = value;
  input.dispatchEvent(new CustomEvent('change'));
  await flush();
}

describe('app-settings: quiet hours', () => {
  it('starts off, with no times shown and nothing saved', async () => {
    const el = await mount();
    expect($(el, '.switch-row').getAttribute('aria-checked')).toBe('false');
    expect($(el, '.switch-row small').textContent).toBe('No block reminders during these hours. Alarms still ring.');
    expect($(el, 'input[type="time"]')).toBeNull();
    expect(await store.getSettings()).toBeNull();
  });

  it('switching on saves 10 PM to 7 AM as a new record and shows it', async () => {
    const el = await mount();
    $(el, '.switch-row').click();
    await flush();
    const saved = await store.getSettings();
    expect(saved.quietHours).toEqual({ on: true, from: '22:00', to: '07:00' });
    expect(saved.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(saved.deleted).toBe(false);
    expect($(el, 'input[name="from"]').value).toBe('22:00');
    expect($(el, '.summary').textContent).toBe('No reminders from 10:00 PM to 7:00 AM.');
  });

  it('saves changed times on the same record, and ignores a cleared field', async () => {
    const el = await mount();
    $(el, '.switch-row').click();
    await flush();
    const { id } = await store.getSettings();
    await setTime(el, 'from', '23:30');
    await setTime(el, 'to', '');
    const saved = await store.getSettings();
    expect(saved).toMatchObject({ id, quietHours: { on: true, from: '23:30', to: '07:00' } });
    expect($(el, '.summary').textContent).toBe('No reminders from 11:30 PM to 7:00 AM.');
  });

  it('says when both times are the same', async () => {
    const el = await mount();
    $(el, '.switch-row').click();
    await flush();
    await setTime(el, 'to', '22:00');
    expect($(el, '.summary').textContent).toBe('Pick two different times, or no hours are quiet.');
  });

  it('shows settings saved elsewhere, and keeps the times when switched off', async () => {
    const el = await mount();
    await store.saveSettings({ id: 's', deleted: false, updatedAt: 0, quietHours: { on: true, from: '21:00', to: '06:00' } });
    await flush();
    expect($(el, 'input[name="to"]').value).toBe('06:00');
    $(el, '.switch-row').click();
    await flush();
    expect((await store.getSettings()).quietHours).toEqual({ on: false, from: '21:00', to: '06:00' });
    expect($(el, 'input[type="time"]')).toBeNull();
  });

  it('goes back with close', async () => {
    const el = await mount();
    const onClose = jest.fn();
    el.addEventListener('close', onClose);
    $(el, '.back').click();
    expect(onClose).toHaveBeenCalled();
  });
});

describe('app-settings: streak threshold (RT-15)', () => {
  it('starts at 80% and saves another choice on the settings record', async () => {
    const el = await mount();
    const select = $(el, 'select[name="streakThreshold"]');
    expect([...select.options].map((o) => o.value)).toEqual(['50', '60', '70', '80', '90', '100']);
    expect([...select.options].find((o) => o.selected).textContent).toBe('80% of its blocks done');
    select.value = '60';
    select.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect((await store.getSettings()).streakThreshold).toBe(60);
  });

  it('keeps quiet hours when the threshold changes, and the other way round', async () => {
    const el = await mount();
    $(el, '.switch-row').click();
    await flush();
    const select = $(el, 'select[name="streakThreshold"]');
    select.value = '90';
    select.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect(await store.getSettings()).toMatchObject({ streakThreshold: 90, quietHours: { on: true } });
  });
});

describe('app-settings: time (RT-57)', () => {
  const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
  async function search(el, text) {
    const input = $(el, '.city-search');
    input.value = text;
    input.dispatchEvent(new CustomEvent('input'));
    await flush();
  }

  it('starts the week on Monday and saves another first day', async () => {
    const el = await mount();
    const select = $(el, 'select[name="weekStart"]');
    expect($$(el, 'select[name="weekStart"] option').map((o) => o.textContent)[0]).toBe('Monday');
    expect(select.value).toBe('1');
    select.value = '0';
    select.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect((await store.getSettings()).weekStart).toBe(0);
  });

  it('finds a city, adds it as a clock, and removes it', async () => {
    const el = await mount();
    expect($(el, '.clocks')).toBeNull();
    await search(el, 'tok');
    expect($$(el, '.add span').map((s) => s.textContent)).toEqual(['Tokyo']);
    $(el, '.add').click();
    await flush();
    expect((await store.getSettings()).clocks).toEqual(['Asia/Tokyo']);
    expect($(el, '.clock-row strong').textContent).toBe('Tokyo');
    expect($(el, '.clock-row small').textContent).toMatch(/^\d{1,2}:\d\d [AP]M · (Today|Tomorrow) · 3 h 30 min ahead$/);
    expect($(el, '.city-search').value).toBe('');
    await search(el, 'tok');
    expect($(el, '.add')).toBeNull(); // already added
    expect($$(el, '.hint').map((h) => h.textContent)).toContain('No city matches that.');
    $(el, '.remove').click();
    await flush();
    expect((await store.getSettings()).clocks).toEqual([]);
    expect($(el, '.clocks')).toBeNull();
  });

  it('says when no city matches', async () => {
    const el = await mount();
    await search(el, 'zzz');
    expect($$(el, '.hint').map((h) => h.textContent)).toContain('No city matches that.');
  });

  it('stops at four clocks', async () => {
    await store.saveSettings({ id: 's', updatedAt: 1, deleted: false, clocks: ['Asia/Tokyo', 'Europe/London', 'America/New_York', 'Asia/Dubai'] });
    const el = await mount();
    expect($$(el, '.clock-row')).toHaveLength(4);
    expect($(el, '.city-search')).toBeNull();
    expect($(el, '.limit').textContent).toBe('Up to 4 clocks. Remove one to add another.');
  });
});

describe('app-settings: day start (RT-75)', () => {
  it('starts the day at midnight and saves a later start', async () => {
    const el = await mount();
    const select = el.shadowRoot.querySelector('select[name="dayStart"]');
    expect([...select.options].map((o) => o.textContent)).toEqual(['Midnight', '1:00 AM', '2:00 AM', '3:00 AM', '4:00 AM', '5:00 AM', '6:00 AM']);
    expect(select.value).toBe('00:00');
    select.value = '04:00';
    select.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect((await store.getSettings()).dayStart).toBe('04:00');
  });
});
