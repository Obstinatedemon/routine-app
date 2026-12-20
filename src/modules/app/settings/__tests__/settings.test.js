import { createElement } from 'lwc';
import Settings from 'app/settings';
import { createLocalStore, setStore } from 'data/store';
import { deleteAccount } from 'data/auth';
import { allowPhoneCalendars, listPhoneCalendars, phoneCalendarAccess, phoneCalendarsSupported } from 'data/calendars';

jest.mock('data/auth', () => ({ deleteAccount: jest.fn() }));
jest.mock('data/firebase', () => ({ firebaseApp: jest.fn() }));
jest.mock('data/calendars', () => ({
  phoneCalendarsSupported: jest.fn(() => false),
  phoneCalendarAccess: jest.fn(),
  allowPhoneCalendars: jest.fn(),
  listPhoneCalendars: jest.fn()
}));

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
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

async function mount({ folded = false } = {}) {
  const el = createElement('app-settings', { is: Settings });
  document.body.appendChild(el);
  await flush();
  if (!folded) {
    el.shadowRoot.querySelectorAll('.sec-head').forEach((b) => b.click());
    await flush();
  }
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

  it('leaves going back to the header arrow, with no second back link (RT-116)', async () => {
    const el = await mount();
    expect($(el, '.back')).toBeNull();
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

  it('has no week start or day start to choose: Monday and midnight are fixed (RT-88)', async () => {
    const el = await mount();
    expect($(el, 'select[name="weekStart"]')).toBeNull();
    expect($(el, 'select[name="dayStart"]')).toBeNull();
    expect(el.shadowRoot.textContent).not.toMatch(/Week starts on|Day starts at/);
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

describe('app-settings: categories (RT-90)', () => {
  const { CATEGORIES, categoryInfo, setCategories } = require('data/model');
  const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
  const names = (el) => $$(el, '.cat-row .cat-text > span').map((n) => n.textContent);
  const type = async (el, name, value) => {
    const input = $(el, `.cat-form [name="${name}"]`);
    input.value = value;
    input.dispatchEvent(new CustomEvent('input'));
    await flush();
  };
  const submit = async (el) => {
    $(el, '.cat-form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    await flush();
  };
  afterEach(() => setCategories(undefined));

  it('lists the starting categories with their colour and a note', async () => {
    const el = await mount();
    expect(names(el)).toEqual(['Routine', 'Gym', 'Running', 'Skin care', 'Meals', 'Learning', 'Work', 'Personal', 'Sleep']);
    expect($(el, '.cat-dot').style.background).toBeTruthy();
    expect($(el, '.cat-note').textContent).toBe('No description yet');
  });

  it('adds a category with a name, colour and description, and every screen gets it', async () => {
    const el = await mount();
    $(el, '.cat-add').click();
    await flush();
    await submit(el);
    expect($(el, '.cat-form .error').textContent).toBe('Give the category a name.');
    await type(el, 'label', ' gym ');
    await submit(el);
    expect($(el, '.cat-form .error').textContent).toBe('You already have a category with that name.');
    await type(el, 'label', ' Reading ');
    $$(el, '.swatch')[9].click();
    await flush();
    expect($$(el, '.swatch')[9].getAttribute('aria-pressed')).toBe('true');
    await type(el, 'description', '  Novels and non-fiction, 30 minutes a day  ');
    await submit(el);
    const saved = (await store.getSettings()).categories;
    expect(saved[saved.length - 1]).toEqual({ key: 'reading', label: 'Reading', color: '#dc2626', description: 'Novels and non-fiction, 30 minutes a day' });
    expect(CATEGORIES).toContain('reading');
    expect(names(el)).toContain('Reading');
    expect($(el, '.cat-form')).toBeNull();
    expect($(el, '.cat-message').textContent).toBe('Added Reading.');
  });

  it('edits a category, and Cancel keeps it as it was', async () => {
    const el = await mount();
    $(el, '[aria-label="Edit Gym"]').click();
    await flush();
    expect($(el, '.cat-form [name="label"]').value).toBe('Gym');
    await type(el, 'label', 'Weights');
    $(el, '.cat-actions .later').click();
    await flush();
    expect(names(el)).toContain('Gym');
    $(el, '[aria-label="Edit Gym"]').click();
    await flush();
    await type(el, 'label', 'Weights');
    await type(el, 'description', 'Strength training');
    await submit(el);
    expect(categoryInfo('gym')).toMatchObject({ label: 'Weights', description: 'Strength training' });
    expect($$(el, '.cat-note')[1].textContent).toBe('Strength training');
  });

  it('removes a category but keeps it for what already uses it, and never the last one', async () => {
    await store.saveSettings({ id: 's', updatedAt: 1, deleted: false, categories: [
      { key: 'gym', label: 'Gym', color: '#2563eb' }, { key: 'work', label: 'Work', color: '#0f766e' }
    ] });
    const el = await mount();
    $(el, '[aria-label="Edit Gym"]').click();
    await flush();
    $(el, '.cat-actions .remove').click();
    await flush();
    expect(names(el)).toEqual(['Work']);
    expect((await store.getSettings()).categories[0]).toMatchObject({ key: 'gym', deleted: true });
    expect(CATEGORIES).toEqual(['work']);
    expect(categoryInfo('gym').label).toBe('Gym');
    expect($(el, '.cat-message').textContent).toBe('Removed Gym. Blocks and tasks that use it keep it.');
    $(el, '[aria-label="Edit Work"]').click();
    await flush();
    expect($(el, '.cat-actions .remove')).toBeNull();
  });
});


describe('app-settings: profile card (RT-93)', () => {
  it('shows the name and photo, or asks for a profile, and opens it', async () => {
    let el = await mount();
    expect($(el, '.profile-text strong').textContent).toBe('Add your profile');
    expect($(el, '.avatar.letter').textContent).toBe('?');
    document.body.replaceChildren();
    await store.saveSettings({ id: 's', updatedAt: 1, deleted: false, profile: { name: 'asha', photo: 'data:image/jpeg;base64,AA' } });
    el = await mount();
    expect($(el, '.profile-text strong').textContent).toBe('asha');
    expect($(el, 'img.avatar').getAttribute('src')).toBe('data:image/jpeg;base64,AA');
    const open = jest.fn();
    el.addEventListener('profile', open);
    $(el, '.profile-card').click();
    expect(open).toHaveBeenCalled();
  });
});

describe('app-settings: folded sections (RT-94)', () => {
  it('starts with every section folded, and opens and folds one by its title', async () => {
    const el = await mount({ folded: true });
    const heads = [...el.shadowRoot.querySelectorAll('.sec-head')];
    expect(heads.map((b) => b.textContent.replace(/[⌄⌃]/g, '').trim())).toEqual(['Reminders', 'Calendars', 'AI assistant', 'Streaks', 'Categories', 'Time', 'Account']);
    expect(heads.every((b) => b.getAttribute('aria-expanded') === 'false')).toBe(true);
    expect($(el, '.cats')).toBeNull();
    expect($(el, '.profile-card')).not.toBeNull(); // the profile card is not a section
    heads[4].click();
    await flush();
    expect(heads[4].getAttribute('aria-expanded')).toBe('true');
    expect($(el, '.cats')).not.toBeNull();
    expect($(el, '.switch-row')).toBeNull(); // the others stay folded
    heads[4].click();
    await flush();
    expect($(el, '.cats')).toBeNull();
  });
});

describe('app-settings: delete the account (RT-28)', () => {
  const type = async (el, value) => {
    const input = $(el, '.delete-confirm');
    input.value = value;
    input.dispatchEvent(new CustomEvent('input'));
    await flush();
  };

  it('deletes only after DELETE is typed, and Cancel backs out', async () => {
    deleteAccount.mockReset().mockResolvedValue();
    const el = await mount();
    $(el, '.delete-start').click();
    await flush();
    expect($(el, '.delete-go').disabled).toBe(true);
    await type(el, 'delete');
    expect($(el, '.delete-go').disabled).toBe(true);
    $(el, '.cat-actions .later').click();
    await flush();
    expect($(el, '.delete-confirm')).toBeNull();
    $(el, '.delete-start').click();
    await flush();
    await type(el, ' DELETE ');
    expect($(el, '.delete-go').disabled).toBe(false);
    $(el, '.delete-go').click();
    await flush();
    expect(deleteAccount).toHaveBeenCalledTimes(1);
  });

  it('says so when the account could not be deleted', async () => {
    deleteAccount.mockReset().mockRejectedValue(new Error('cancelled'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const el = await mount();
    $(el, '.delete-start').click();
    await flush();
    await type(el, 'DELETE');
    $(el, '.delete-go').click();
    await flush();
    expect($(el, '[role="alert"]').textContent).toBe('Your account wasn’t deleted. Check your connection, confirm with Google, and try again.');
    expect($(el, '.delete-go').textContent).toBe('Delete my account for good');
  });
});

describe('app-settings: search (RT-96)', () => {
  const heads = (el) => [...el.shadowRoot.querySelectorAll('.sec-head')].map((b) => b.textContent.replace(/[⌄⌃]/g, '').trim());
  const search = async (el, text) => {
    const input = $(el, '.settings-search');
    input.value = text;
    input.dispatchEvent(new CustomEvent('input'));
    await flush();
  };

  it('shows only the matching sections, opened, and everything again when cleared', async () => {
    const el = await mount({ folded: true });
    await search(el, 'Quiet');
    expect(heads(el)).toEqual(['Reminders']);
    expect($(el, '.switch-row')).not.toBeNull(); // open while searching
    expect($(el, '.profile-card')).toBeNull();
    await search(el, 'time zone');
    expect(heads(el)).toEqual(['Time']);
    expect($(el, '.profile-card')).not.toBeNull(); // the profile has a time zone too
    await search(el, 'skin');
    expect(heads(el)).toEqual(['Categories']); // by a category's name
    await search(el, 'delete');
    expect(heads(el)).toEqual(['Account']);
    await search(el, 'phone');
    expect(heads(el)).toEqual(['Reminders']); // phone or laptop reminders (RT-32)
    await search(el, 'weight');
    expect(heads(el)).toEqual([]);
    expect($(el, '.profile-card')).not.toBeNull();
    await search(el, '');
    expect(heads(el)).toEqual(['Reminders', 'Calendars', 'AI assistant', 'Streaks', 'Categories', 'Time', 'Account']);
    expect($(el, '.switch-row')).toBeNull(); // folded again
  });

  it('says so when nothing matches', async () => {
    const el = await mount({ folded: true });
    await search(el, 'zzz');
    expect(heads(el)).toEqual([]);
    expect($(el, '[role="status"].hint').textContent).toBe('No setting matches that.');
  });
});

describe('app-settings: export and import (RT-27)', () => {
  const pick = async (el, text) => {
    const input = $(el, '.import-file');
    Object.defineProperty(input, 'files', { value: [{ text: async () => text }], configurable: true });
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
  };

  it('exports everything to a file', async () => {
    const backup = require('data/backup');
    const save = jest.spyOn(backup, 'saveBackup').mockResolvedValue('Documents/routine-backup-x.json');
    const el = await mount();
    $(el, '.export').click();
    await flush();
    expect(save.mock.calls[0][0]).toMatch(/^routine-backup-\d{4}-\d\d-\d\d\.json$/);
    expect(save.mock.calls[0][1]).toMatchObject({ app: 'routine', version: 1 });
    expect($(el, '.cat-message').textContent).toBe('Saved to Documents/routine-backup-x.json.');
    save.mockRejectedValueOnce(new Error('no'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    $(el, '.export').click();
    await flush();
    expect($(el, '[role="alert"]').textContent).toBe('Couldn’t export. Check your connection and try again.');
  });

  it('previews a file, imports it after confirming, and refuses a wrong file', async () => {
    const el = await mount();
    await pick(el, 'nope');
    expect($(el, '[role="alert"]').textContent).toBe('That file isn’t a Routine export.');
    const file = JSON.stringify({ app: 'routine', version: 1, data: {
      goals: [{ id: 'g1', updatedAt: 1, deleted: false, horizon: 'year', text: 'Run' }],
      settings: [{ id: 's', updatedAt: 1, deleted: false, streakThreshold: 60 }]
    } });
    await pick(el, file);
    expect($(el, '.import-preview').textContent).toBe('This file has 0 timetable versions, 0 tasks, 1 goals, 0 done or skipped marks and 2 records in all. Importing adds them to this account and replaces any with the same id.');
    $(el, '.import-cancel').click();
    await flush();
    expect(await store.listGoals('year')).toEqual([]);
    await pick(el, file);
    $(el, '.import-go').click();
    await flush();
    expect((await store.listGoals('year'))[0].text).toBe('Run');
    expect((await store.getSettings()).streakThreshold).toBe(60);
    expect($(el, '.cat-message').textContent).toBe('Imported 2 records.');
  });
});

describe('app-settings: which devices remind (RT-32, RT-31)', () => {
  afterEach(() => { delete global.Notification; });

  it('saves phone, laptop or both, and asks this laptop for permission', async () => {
    global.Notification = { permission: 'default', requestPermission: jest.fn(async () => 'granted') };
    const el = await mount();
    const select = $(el, 'select[name="remindOn"]');
    expect([...select.options].map((o) => o.textContent)).toEqual(['Phone and laptop', 'Phone only', 'Laptop only']);
    expect($(el, '.laptop-state').textContent).toBe('Allow notifications to get block reminders on this laptop.');
    $(el, '.allow-laptop').click();
    await flush();
    expect(Notification.requestPermission).toHaveBeenCalled();
    expect($(el, '.laptop-state').textContent).toBe('This laptop shows reminders while Routine is open, or installed and running.');
    expect($(el, '.allow-laptop')).toBeNull();
    select.value = 'phone';
    select.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect((await store.getSettings()).remindOn).toBe('phone');
    expect($(el, '.laptop-state')).toBeNull(); // the laptop doesn't remind
  });

  it('explains a blocked or missing permission', async () => {
    global.Notification = { permission: 'denied' };
    let el = await mount();
    expect($(el, '.laptop-state').textContent).toBe('Notifications are blocked for Routine in this browser. Allow them in the browser’s site settings.');
    document.body.replaceChildren();
    delete global.Notification;
    el = await mount();
    expect($(el, '.laptop-state').textContent).toBe('This browser can’t show notifications.');
  });
});

describe('app-settings: phone calendars (RT-33)', () => {
  const groups = [
    { account: 'me@gmail.com', kind: 'Google', calendars: [{ id: '1', name: 'Personal', color: '#112233' }, { id: '2', name: 'Holidays', color: '#445566' }] },
    { account: 'me@work.com', kind: 'Microsoft', calendars: [{ id: '7', name: 'Calendar', color: '#778899' }] }
  ];
  afterEach(() => phoneCalendarsSupported.mockReturnValue(false));

  it('on the website, says meetings come from the phone: no Google or Microsoft sign-in (RT-119)', async () => {
    const el = await mount();
    expect($(el, '.web-cal').textContent).toMatch(/calendars on your phone/);
    expect($(el, '.connect-google')).toBeNull();
    expect($(el, '.connect-microsoft')).toBeNull();
    expect(el.shadowRoot.textContent).not.toMatch(/Connect (Google|Microsoft)/);
    expect($(el, '.meeting-titles')).not.toBeNull();
  });

  it('asks for access, then lists calendars by account and saves the chosen ones', async () => {
    phoneCalendarsSupported.mockReturnValue(true);
    phoneCalendarAccess.mockResolvedValue('prompt');
    allowPhoneCalendars.mockResolvedValue('granted');
    listPhoneCalendars.mockResolvedValue(groups);
    const el = await mount();
    expect($(el, '.cal-state').textContent).toBe('Allow calendar access to show your meetings in Routine.');
    phoneCalendarAccess.mockResolvedValue('granted');
    $(el, '.allow-calendars').click();
    await flush();
    expect($(el, '.allow-calendars')).toBeNull();
    const legends = [...el.shadowRoot.querySelectorAll('.cal-group legend')].map((l) => l.textContent);
    expect(legends).toEqual(['Google · me@gmail.com', 'Microsoft · me@work.com']);
    const boxes = [...el.shadowRoot.querySelectorAll('.cal-check')];
    expect(boxes.map((b) => b.checked)).toEqual([false, false, false]);
    boxes[0].checked = true;
    boxes[0].dispatchEvent(new CustomEvent('change'));
    boxes[2].checked = true;
    boxes[2].dispatchEvent(new CustomEvent('change'));
    await flush();
    expect((await store.getSettings()).phoneCalendars).toEqual(['1', '7']);
    boxes[0].checked = false;
    boxes[0].dispatchEvent(new CustomEvent('change'));
    await flush();
    expect((await store.getSettings()).phoneCalendars).toEqual(['7']);
  });

  it('explains how to turn access back on when it was refused', async () => {
    listPhoneCalendars.mockClear();
    phoneCalendarsSupported.mockReturnValue(true);
    phoneCalendarAccess.mockResolvedValue('denied');
    const el = await mount();
    expect($(el, '.cal-state').textContent).toMatch(/Android Settings › Apps › Routine › Permissions/);
    expect($(el, '.allow-calendars')).toBeNull();
    expect(listPhoneCalendars).not.toHaveBeenCalled();
  });

  it('takes meetings from the phone calendars only: no calendar links (RT-118)', async () => {
    phoneCalendarsSupported.mockReturnValue(true);
    phoneCalendarAccess.mockResolvedValue('granted');
    listPhoneCalendars.mockResolvedValue(groups);
    const el = await mount();
    expect($(el, '.link-form')).toBeNull();
    expect(el.shadowRoot.textContent).not.toMatch(/Calendar links|iCal/);
    expect($(el, '.cal-check')).not.toBeNull();
  });

  it('shows titles by default and switches to Busy only (RT-37)', async () => {
    phoneCalendarsSupported.mockReturnValue(true);
    phoneCalendarAccess.mockResolvedValue('granted');
    listPhoneCalendars.mockResolvedValue(groups);
    const el = await mount();
    const sw = $(el, '.meeting-titles');
    expect(sw.getAttribute('aria-checked')).toBe('true');
    sw.click();
    await flush();
    expect((await store.getSettings()).meetingTitles).toBe(false);
    expect($(el, '.meeting-titles').getAttribute('aria-checked')).toBe('false');
  });

  it('disconnects one account, leaving the others (RT-36)', async () => {
    phoneCalendarsSupported.mockReturnValue(true);
    phoneCalendarAccess.mockResolvedValue('granted');
    listPhoneCalendars.mockResolvedValue(groups);
    await store.saveSettings({ id: 's', updatedAt: 1, deleted: false, phoneCalendars: ['1', '2', '7'] });
    const el = await mount();
    const buttons = [...el.shadowRoot.querySelectorAll('.disconnect')];
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Stop reading me@gmail.com', 'Stop reading me@work.com']);
    buttons[0].click();
    await flush();
    expect((await store.getSettings()).phoneCalendars).toEqual(['7']);
    expect(el.shadowRoot.querySelectorAll('.disconnect')).toHaveLength(1);
  });
});

describe('app-settings: AI assistant (RT-64, RT-38, RT-39)', () => {
  const row = (el, id) => el.shadowRoot.querySelector(`.ai-row[data-id="${id}"]`);

  it('turns the assistant on and picks the default AI', async () => {
    const el = await mount();
    const level = $(el, '.ai-level');
    expect(level.value).toBe('off');
    level.value = 'suggest';
    level.dispatchEvent(new CustomEvent('change'));
    const provider = $(el, '.ai-provider');
    provider.value = 'claude';
    provider.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect((await store.getSettings()).ai).toMatchObject({ level: 'suggest', provider: 'claude' });
  });

  it('shows what will be shared before allowing, with notes, meetings and uploads off', async () => {
    const el = await mount();
    row(el, 'gemini').querySelector('.allow-ai').click();
    await flush();
    expect(row(el, 'gemini').querySelector('.consent-text').textContent).toMatch(/^Routine will send the data you tick below to Google \(Gemini\)/);
    expect(row(el, 'gemini').querySelector('.consent-text').textContent).toMatch(/your own Google account and API key\. On Google’s free allowance, Google may use what’s sent to improve its products\./);
    const boxes = [...row(el, 'gemini').querySelectorAll('.ai-cat')];
    expect(boxes.filter((b) => b.checked).map((b) => b.dataset.category)).toEqual(['timetable', 'history', 'tasks']);
    boxes.find((b) => b.dataset.category === 'notes').checked = true;
    boxes.find((b) => b.dataset.category === 'notes').dispatchEvent(new CustomEvent('change'));
    await flush();
    row(el, 'gemini').querySelector('.agree-ai').click();
    await flush();
    const consent = (await store.getSettings()).ai.consents.gemini;
    expect(consent.categories).toEqual(['timetable', 'history', 'tasks', 'notes']);
    expect(row(el, 'gemini').querySelector('.ai-status').textContent).toMatch(/^Allowed on .*: 4 kinds of data$/);
    row(el, 'gemini').querySelector('.revoke-ai').click();
    await flush();
    expect((await store.getSettings()).ai.consents.gemini).toBeUndefined();
    expect(row(el, 'gemini').querySelector('.ai-status').textContent).toBe('Not allowed');
  });

  const reply = (status, body = {}) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });

  it('shows how to get a key for the chosen AI, with a link to the right page (RT-122)', async () => {
    await store.saveSettings({ id: 's', updatedAt: 1, deleted: false, ai: { level: 'suggest', provider: 'claude' } });
    const el = await mount();
    const help = (id) => row(el, id).querySelector('.key-help');
    expect(help('claude').open).toBe(true);
    expect(help('gemini').open).toBe(false);
    expect(help('gemini').querySelector('summary').textContent).toBe('How to get your Gemini key');
    expect([...help('claude').querySelectorAll('.key-steps li')].map((li) => li.textContent)[1]).toMatch(/Billing/);
    expect(help('claude').querySelector('.key-cost').textContent).toMatch(/Pro or Max plan doesn’t cover it/);
    const link = help('gemini').querySelector('.get-key');
    expect(link.getAttribute('href')).toBe('https://aistudio.google.com/app/apikey');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('aria-label')).toBe('Get my Gemini key from Google AI Studio');
  });

  it('offers Groq as a fourth AI, free, with its own steps and consent (RT-124)', async () => {
    const el = await mount();
    expect([...el.shadowRoot.querySelectorAll('.ai-provider option')].map((o) => o.textContent)).toEqual(['Gemini', 'Claude', 'ChatGPT', 'Groq']);
    const groq = row(el, 'groq');
    expect(groq.querySelector('.key-help summary').textContent).toBe('How to get your Groq key');
    expect(groq.querySelector('.key-cost').textContent).toMatch(/^Free, and very fast/);
    expect(groq.querySelector('.get-key').getAttribute('href')).toBe('https://console.groq.com/keys');
    groq.querySelector('.allow-ai').click();
    await flush();
    expect(row(el, 'groq').querySelector('.consent-text').textContent).toMatch(/^Routine will send the data you tick below to Groq, only so/);
  });

  it('pastes the copied key, and says so when nothing was copied (RT-122)', async () => {
    const readText = jest.fn().mockResolvedValueOnce('  AIza-copied ').mockResolvedValueOnce('');
    Object.defineProperty(navigator, 'clipboard', { value: { readText }, configurable: true });
    const el = await mount();
    row(el, 'gemini').querySelector('.paste-key').click();
    await flush();
    expect(row(el, 'gemini').querySelector('.ai-key').value).toBe('AIza-copied');
    row(el, 'gemini').querySelector('.paste-key').click();
    await flush();
    expect(row(el, 'gemini').querySelector('.key-error').textContent).toMatch(/^Nothing to paste/);
    delete navigator.clipboard;
  });

  it('keeps a key only after the provider accepts it (RT-122)', async () => {
    global.fetch = jest.fn(() => reply(400, { error: { details: [{ reason: 'API_KEY_INVALID' }] } }));
    const el = await mount();
    const input = row(el, 'gemini').querySelector('.ai-key');
    input.value = 'AIza-wrong';
    row(el, 'gemini').querySelector('.save-key').click();
    await flush();
    expect(row(el, 'gemini').querySelector('.key-error').textContent).toMatch(/^Google didn’t accept that key/);
    expect(localStorage.getItem('routine:aiKeys')).toBeNull();
    expect(input.value).toBe('AIza-wrong');
    global.fetch = jest.fn(() => reply(200, { models: [] }));
    row(el, 'gemini').querySelector('.save-key').click();
    await flush();
    expect(JSON.parse(localStorage.getItem('routine:aiKeys'))).toEqual({ gemini: 'AIza-wrong' });
    expect(row(el, 'gemini').querySelector('.key-saved')).not.toBeNull();
    expect(row(el, 'gemini').querySelector('.key-error')).toBeNull();
  });

  it('saves a pasted key on this device only, not in settings', async () => {
    global.fetch = jest.fn(() => reply(200, { data: [] }));
    const el = await mount();
    const input = row(el, 'claude').querySelector('.ai-key');
    input.value = 'sk-ant-123';
    row(el, 'claude').querySelector('.save-key').click();
    await flush();
    expect(JSON.parse(localStorage.getItem('routine:aiKeys'))).toEqual({ claude: 'sk-ant-123' });
    expect(JSON.stringify(await store.getSettings())).not.toContain('sk-ant');
    expect(row(el, 'claude').querySelector('.key-saved')).not.toBeNull();
    row(el, 'claude').querySelector('.remove-key').click();
    await flush();
    expect(JSON.parse(localStorage.getItem('routine:aiKeys'))).toEqual({});
  });
});

describe('app-settings: check-ins (RT-69)', () => {
  it('turns off asking about missed blocks and evening check-ins', async () => {
    const el = await mount();
    expect($(el, '.evening-checkins').getAttribute('aria-checked')).toBe('true');
    $(el, '.ask-missed').click();
    await flush();
    $(el, '.evening-checkins').click();
    await flush();
    expect((await store.getSettings()).ai).toMatchObject({ askMissed: false, eveningCheckins: false });
    expect($(el, '.ask-missed').getAttribute('aria-checked')).toBe('false');
  });
});
