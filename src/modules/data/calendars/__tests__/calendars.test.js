import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  accountKind, allowPhoneCalendars, listPhoneCalendars, phoneCalendarAccess, phoneCalendarsSupported, readPhoneEvents
} from 'data/calendars';

jest.mock('@capacitor/core', () => {
  const plugin = {
    checkPermissions: jest.fn(),
    requestPermissions: jest.fn(),
    listCalendars: jest.fn(),
    listEvents: jest.fn()
  };
  return { Capacitor: { getPlatform: jest.fn(() => 'android') }, registerPlugin: jest.fn(() => plugin) };
});

const plugin = registerPlugin.mock.results[0].value;

beforeEach(() => {
  jest.clearAllMocks();
  Capacitor.getPlatform.mockReturnValue('android');
});

describe('phone calendars (RT-33)', () => {
  it('works only in the Android app', async () => {
    expect(phoneCalendarsSupported()).toBe(true);
    Capacitor.getPlatform.mockReturnValue('web');
    expect(phoneCalendarsSupported()).toBe(false);
    expect(await phoneCalendarAccess()).toBe('unsupported');
    expect(await readPhoneEvents(['1'], new Date(), new Date())).toEqual([]);
    expect(plugin.listEvents).not.toHaveBeenCalled();
  });

  it('reports and asks for calendar access', async () => {
    plugin.checkPermissions.mockResolvedValue({ calendar: 'prompt-with-rationale' });
    expect(await phoneCalendarAccess()).toBe('prompt');
    plugin.requestPermissions.mockResolvedValue({ calendar: 'granted' });
    expect(await allowPhoneCalendars()).toBe('granted');
    expect(plugin.requestPermissions).toHaveBeenCalledWith({ permissions: ['calendar'] });
  });

  it('names account types', () => {
    expect(accountKind('com.google')).toBe('Google');
    expect(accountKind('com.microsoft.office.outlook')).toBe('Microsoft');
    expect(accountKind('com.android.exchange')).toBe('Microsoft');
    expect(accountKind('LOCAL')).toBe('On this phone');
    expect(accountKind('com.samsung')).toBe('Other');
  });

  it('groups calendars by account, Google and Microsoft first', async () => {
    plugin.listCalendars.mockResolvedValue({ calendars: [
      { id: '3', name: 'My calendar', account: 'Phone', accountType: 'LOCAL', color: '#000000' },
      { id: '2', name: 'Work', account: 'me@work.com', accountType: 'com.microsoft.office.outlook', color: '#111111' },
      { id: '1', name: 'Holidays', account: 'me@gmail.com', accountType: 'com.google', color: '#222222' },
      { id: '4', name: 'Birthdays', account: 'me@gmail.com', accountType: 'com.google', color: '#333333' }
    ] });
    const groups = await listPhoneCalendars();
    expect(groups.map((g) => [g.kind, g.account])).toEqual([
      ['Google', 'me@gmail.com'], ['Microsoft', 'me@work.com'], ['On this phone', 'Phone']
    ]);
    expect(groups[0].calendars.map((c) => c.name)).toEqual(['Birthdays', 'Holidays']);
  });

  it('reads events from the chosen calendars only, as epoch ms', async () => {
    plugin.listEvents.mockResolvedValue({ events: [{ eventId: '9', title: 'Stand-up' }] });
    const from = new Date(2026, 11, 14);
    const to = new Date(2026, 11, 15);
    expect(await readPhoneEvents(['1', '2'], from, to)).toEqual([{ eventId: '9', title: 'Stand-up' }]);
    expect(plugin.listEvents).toHaveBeenCalledWith({ calendarIds: ['1', '2'], from: from.getTime(), to: to.getTime() });
    expect(await readPhoneEvents([], from, to)).toEqual([]);
    expect(plugin.listEvents).toHaveBeenCalledTimes(1);
  });
});
