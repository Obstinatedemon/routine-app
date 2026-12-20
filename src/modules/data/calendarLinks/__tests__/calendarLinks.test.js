import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { createLocalStore } from 'data/store';
import {
  addCalendarLink, calendarLinksSupported, fetchCalendar, lastReadOf, listCalendarLinks, normaliseLink,
  parseCalendar, removeCalendarLink, syncLinkMeetings
} from 'data/calendarLinks';
import { meetingsFromEvents } from 'data/meetings';

jest.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: jest.fn(() => 'android') },
  CapacitorHttp: { get: jest.fn() },
  registerPlugin: jest.fn(() => ({}))
}));

const LINK = 'https://calendar.google.com/calendar/ical/me%40gmail.com/private-abc123/basic.ics';

const ics = (events) => [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Google Inc//Google Calendar 70.9054//EN',
  'BEGIN:VTIMEZONE', 'TZID:Asia/Kolkata', 'BEGIN:STANDARD', 'TZOFFSETFROM:+0530', 'TZOFFSETTO:+0530',
  'TZNAME:IST', 'DTSTART:19700101T000000', 'END:STANDARD', 'END:VTIMEZONE',
  'BEGIN:VTIMEZONE', 'TZID:America/New_York',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400', 'TZNAME:EDT', 'DTSTART:19700308T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500', 'TZNAME:EST', 'DTSTART:19701101T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'END:STANDARD', 'END:VTIMEZONE',
  ...events, 'END:VCALENDAR'
].join('\r\n');

const ev = (lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'];

const CALENDAR = ics([
  ...ev(['UID:review@google.com', 'SUMMARY:Design review', 'DTSTART;TZID=Asia/Kolkata:20261221T100000',
    'DTEND;TZID=Asia/Kolkata:20261221T103000', 'LOCATION:https://meet.google.com/abc-defg-hij']),
  ...ev(['UID:client@google.com', 'SUMMARY:Client call', 'DTSTART:20261222T083000Z', 'DTEND:20261222T090000Z']),
  ...ev(['UID:ny@google.com', 'SUMMARY:New York sync', 'DTSTART;TZID=America/New_York:20261222T090000',
    'DTEND;TZID=America/New_York:20261222T093000']),
  ...ev(['UID:standup@google.com', 'SUMMARY:Stand-up', 'DTSTART;TZID=Asia/Kolkata:20261207T090000',
    'DTEND;TZID=Asia/Kolkata:20261207T091500', 'RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=6',
    'EXDATE;TZID=Asia/Kolkata:20261214T090000']),
  ...ev(['UID:standup@google.com', 'RECURRENCE-ID;TZID=Asia/Kolkata:20261221T090000', 'SUMMARY:Stand-up (moved)',
    'DTSTART;TZID=Asia/Kolkata:20261221T110000', 'DTEND;TZID=Asia/Kolkata:20261221T111500']),
  ...ev(['UID:gone@google.com', 'SUMMARY:Cancelled lunch', 'STATUS:CANCELLED',
    'DTSTART;TZID=Asia/Kolkata:20261223T130000', 'DTEND;TZID=Asia/Kolkata:20261223T140000']),
  ...ev(['UID:xmas@google.com', 'SUMMARY:Christmas', 'DTSTART;VALUE=DATE:20261225', 'DTEND;VALUE=DATE:20261226']),
  ...ev(['UID:old@google.com', 'SUMMARY:Long ago', 'DTSTART:20260601T050000Z', 'DTEND:20260601T060000Z'])
]);

// Sunday 20 Dec 2026 in IST (tests run in Asia/Kolkata): the window is 22 Nov to 14 Feb.
const NOW = new Date(2026, 11, 20, 9, 0);
const FROM = new Date(2026, 10, 22);
const TO = new Date(2027, 1, 14);

const rows = (events) => meetingsFromEvents(events, 'ical')
  .map((m) => `${m.date} ${m.start}-${m.end} ${m.title}`)
  .sort();

beforeEach(() => {
  localStorage.clear();
  jest.clearAllMocks();
  Capacitor.getPlatform.mockReturnValue('android');
});

describe('reading an iCal calendar (RT-117)', () => {
  it('expands repeats with their exceptions, keeps time zones and all-day dates, and drops cancelled ones', () => {
    expect(rows(parseCalendar(CALENDAR, 'cal1', FROM, TO))).toEqual([
      '2026-12-07 09:00-09:15 Stand-up',
      '2026-12-21 10:00-10:30 Design review',
      '2026-12-21 11:00-11:15 Stand-up (moved)',
      '2026-12-22 14:00-14:30 Client call',
      '2026-12-22 19:30-20:00 New York sync',
      '2026-12-25 00:00-24:00 Christmas',
      '2026-12-28 09:00-09:15 Stand-up',
      '2027-01-04 09:00-09:15 Stand-up',
      '2027-01-11 09:00-09:15 Stand-up'
    ]);
  });

  it('keeps the join link and the calendar, and leaves out what is outside the window', () => {
    const events = parseCalendar(CALENDAR, 'cal1', new Date(2026, 11, 21), new Date(2026, 11, 22));
    expect(events.map((e) => e.title)).toEqual(['Design review', 'Stand-up (moved)']);
    expect(events[0].calendarId).toBe('cal1');
    expect(meetingsFromEvents(events, 'ical')[0].joinUrl).toBe('https://meet.google.com/abc-defg-hij');
  });
});

describe('calendar links on this device (RT-117)', () => {
  it('accepts a secret iCal address or webcal link, and explains anything else', () => {
    expect(normaliseLink(` ${LINK} `)).toBe(LINK);
    expect(normaliseLink('webcal://example.com/team.ics')).toBe('https://example.com/team.ics');
    expect(normaliseLink('http://calendar.google.com/calendar/ical/x/basic.ics')).toBe('');
    expect(normaliseLink('https://calendar.google.com/calendar/embed?src=me')).toBe('');
    expect(normaliseLink('not a link')).toBe('');
    expect(() => addCalendarLink('Gmail', 'https://calendar.google.com/calendar/embed?src=me')).toThrow(/Secret address in iCal format/);
  });

  it('keeps links on this device only, named, once each', () => {
    const link = addCalendarLink('  Personal Gmail ', LINK);
    expect(link).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), name: 'Personal Gmail', url: LINK });
    expect(listCalendarLinks()).toEqual([link]);
    expect(() => addCalendarLink('Again', LINK)).toThrow('That calendar is already added.');
    expect(addCalendarLink('', 'https://example.com/other.ics').name).toBe('Google Calendar');
  });

  it('is read only by the Android app', async () => {
    expect(calendarLinksSupported()).toBe(true);
    Capacitor.getPlatform.mockReturnValue('web');
    expect(calendarLinksSupported()).toBe(false);
    addCalendarLink('Gmail', LINK);
    expect(await syncLinkMeetings(createLocalStore('links-web'), NOW)).toBe(0);
    expect(CapacitorHttp.get).not.toHaveBeenCalled();
  });
});

describe('fetching a calendar (RT-117)', () => {
  it('reads it with native HTTP and checks it is a calendar', async () => {
    CapacitorHttp.get.mockResolvedValue({ status: 200, data: CALENDAR });
    expect(await fetchCalendar(LINK)).toBe(CALENDAR);
    expect(CapacitorHttp.get).toHaveBeenCalledWith(expect.objectContaining({ url: LINK, responseType: 'text' }));
    CapacitorHttp.get.mockResolvedValue({ status: 200, data: '<html>Sign in</html>' });
    await expect(fetchCalendar(LINK)).rejects.toThrow(/not the public or embed link/);
  });

  it('says what to do when the link was reset or refused', async () => {
    CapacitorHttp.get.mockResolvedValue({ status: 404, data: '' });
    await expect(fetchCalendar(LINK)).rejects.toThrow(/copy the secret address again/);
    CapacitorHttp.get.mockResolvedValue({ status: 403, data: '' });
    await expect(fetchCalendar(LINK)).rejects.toThrow(/refused this link/);
    CapacitorHttp.get.mockResolvedValue({ status: 500, data: '' });
    await expect(fetchCalendar(LINK)).rejects.toThrow('The calendar couldn’t be read (error 500). Routine tries again next time.');
  });
});

describe('keeping link meetings up to date (RT-117)', () => {
  const titles = async (store) => (await store.listMeetings('0000-01-01', '9999-12-31'))
    .filter((m) => !m.deleted).map((m) => m.title).sort();

  it('stores the meetings under the link name, follows changes, and keeps them when a read fails', async () => {
    const store = createLocalStore('links-sync');
    const link = addCalendarLink('Personal Gmail', LINK);
    CapacitorHttp.get.mockResolvedValue({ status: 200, data: CALENDAR });
    expect(await syncLinkMeetings(store, NOW)).toBe(9);
    const stored = await store.listMeetings('2026-12-21', '2026-12-21');
    expect(stored.map((m) => [m.source, m.account, m.calendarId])).toEqual([
      ['ical', 'Personal Gmail', link.id], ['ical', 'Personal Gmail', link.id]
    ]);
    expect(lastReadOf(link.id)).toEqual({ at: NOW.getTime(), count: 9, error: '' });

    // The review moved in Google Calendar and Christmas was deleted: the next read follows.
    const changed = CALENDAR.replace('SUMMARY:Design review', 'SUMMARY:Design review v2')
      .replace(/BEGIN:VEVENT\r\nUID:xmas@google\.com[\s\S]*?END:VEVENT\r\n/, '');
    CapacitorHttp.get.mockResolvedValue({ status: 200, data: changed });
    await syncLinkMeetings(store, NOW);
    expect(await titles(store)).toContain('Design review v2');
    expect(await titles(store)).not.toContain('Christmas');

    CapacitorHttp.get.mockResolvedValue({ status: 404, data: '' });
    expect(await syncLinkMeetings(store, NOW)).toBe(0);
    expect((await titles(store)).length).toBe(8); // the last meetings stay
    expect(lastReadOf(link.id).error).toMatch(/copy the secret address again/);
  });

  it('shows Busy when titles are off, and removing a link removes its meetings everywhere', async () => {
    const store = createLocalStore('links-remove');
    await store.saveSettings({ id: 's', updatedAt: 1, deleted: false, meetingTitles: false });
    const link = addCalendarLink('Gmail', LINK);
    CapacitorHttp.get.mockResolvedValue({ status: 200, data: CALENDAR });
    await syncLinkMeetings(store, NOW);
    expect(new Set(await titles(store))).toEqual(new Set(['Busy']));
    await store.saveMeeting({ id: 'p1', updatedAt: 1, deleted: false, source: 'phone', calendarId: '7', eventId: 'e',
      date: '2026-12-21', start: '09:00', end: '09:30', allDay: false, title: 'Phone meeting', joinUrl: '' });
    await removeCalendarLink(store, link.id);
    expect(listCalendarLinks()).toEqual([]);
    expect(await titles(store)).toEqual(['Phone meeting']);
  });
});
