import { createElement } from 'lwc';
import Settings from 'app/settings';
import { createLocalStore, setStore } from 'data/store';
import { lastReadOf, syncLinkMeetings } from 'data/calendarLinks';
import { phoneCalendarsSupported } from 'data/calendars';

jest.mock('data/auth', () => ({ deleteAccount: jest.fn() }));
jest.mock('data/firebase', () => ({ firebaseApp: jest.fn() }));
jest.mock('firebase/ai', () => ({ getAI: jest.fn(), getGenerativeModel: jest.fn(), GoogleAIBackend: jest.fn() }));
jest.mock('data/calendars', () => ({
  phoneCalendarsSupported: jest.fn(() => true),
  phoneCalendarAccess: jest.fn(() => Promise.resolve('granted')),
  allowPhoneCalendars: jest.fn(),
  listPhoneCalendars: jest.fn(() => Promise.resolve([]))
}));
jest.mock('data/calendarLinks', () => {
  const actual = jest.requireActual('data/calendarLinks');
  return { ...actual, syncLinkMeetings: jest.fn(() => Promise.resolve(0)), lastReadOf: jest.fn() };
});

const LINK = 'https://calendar.google.com/calendar/ical/me%40gmail.com/private-abc123/basic.ics';
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];

let store;
beforeEach(() => {
  localStorage.clear();
  jest.clearAllMocks();
  store = createLocalStore('settings-links');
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
  $$(el, '.sec-head').forEach((b) => b.click());
  await flush();
  return el;
}

async function add(el, name, url) {
  $(el, '.link-name').value = name;
  $(el, '.link-url').value = url;
  $(el, '.link-form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
  await flush();
}

describe('app-settings: calendar links (RT-117)', () => {
  it('explains where to find the secret address and keeps it private', async () => {
    const el = await mount();
    const text = $(el, '.links').textContent;
    expect(text).toMatch(/Integrate calendar › Secret address in iCal format/);
    expect(text).toMatch(/every 15 minutes/);
    expect(text).toMatch(/stays on this phone/);
    expect($(el, '.link-list')).toBeNull();
  });

  it('adds a link, reads it at once and shows how many meetings came in', async () => {
    lastReadOf.mockReturnValue({ at: 1, count: 12, error: '' });
    const el = await mount();
    await add(el, 'Personal Gmail', LINK);
    expect(syncLinkMeetings).toHaveBeenCalledTimes(1);
    expect($(el, '.link-text strong').textContent).toBe('Personal Gmail');
    expect($(el, '.link-status').textContent).toBe('12 meetings read');
    expect($(el, '.link-url').value).toBe('');
    expect(JSON.stringify(localStorage)).toContain('private-abc123');
  });

  it('says why a link is refused or could not be read', async () => {
    const el = await mount();
    await add(el, 'Gmail', 'https://calendar.google.com/calendar/embed?src=me');
    expect($(el, '.link-error').textContent).toMatch(/Secret address in iCal format/);
    expect(syncLinkMeetings).not.toHaveBeenCalled();

    lastReadOf.mockReturnValue({ at: 1, count: 0, error: 'Google says this link doesn’t exist.' });
    await add(el, 'Gmail', LINK);
    expect($(el, '.link-error')).toBeNull();
    expect($(el, '.link-status.error').textContent).toMatch(/doesn’t exist/);
  });

  it('reads again on request, and Remove takes the link and its meetings away', async () => {
    lastReadOf.mockReturnValue(undefined);
    const el = await mount();
    await add(el, 'Gmail', LINK);
    expect($(el, '.link-status').textContent).toBe('Not read yet');
    $(el, '.read-links').click();
    await flush();
    expect(syncLinkMeetings).toHaveBeenCalledTimes(2);
    expect($(el, '.remove-link').getAttribute('aria-label')).toBe('Remove Gmail');
    $(el, '.remove-link').click();
    await flush();
    expect($(el, '.link-list')).toBeNull();
    expect(localStorage.getItem('routine:calendarLinks')).toBe('[]');
  });

  it('on the website, says links are added in the phone app', async () => {
    phoneCalendarsSupported.mockReturnValue(false);
    const el = await mount();
    expect($(el, '.links')).toBeNull();
    expect($(el, '.links-on-phone').textContent).toMatch(/added in the phone app/);
  });
});
