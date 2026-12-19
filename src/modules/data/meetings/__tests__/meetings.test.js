import { createLocalStore } from 'data/store';
import { phoneCalendarAccess, phoneCalendarsSupported, readPhoneEvents } from 'data/calendars';
import { addMeetingTask, joinLinkOf, meetingRows, meetingTaskIds, upcomingMeetingDays, meetingsFromEvents, placeMeeting, replaceMeetings, setPlacement, stableId, syncPhoneMeetings } from 'data/meetings';

jest.mock('data/calendars', () => ({
  phoneCalendarsSupported: jest.fn(() => true),
  phoneCalendarAccess: jest.fn(() => Promise.resolve('granted')),
  readPhoneEvents: jest.fn(() => Promise.resolve([])),
  listPhoneCalendars: jest.fn(() => Promise.resolve([{ account: 'me@work.com', kind: 'Microsoft', calendars: [{ id: 'c1', name: 'Calendar' }] }]))
}));

const at = (h, m = 0, day = 14) => new Date(2026, 11, day, h, m).getTime();
const event = (over = {}) => ({ eventId: 'e1', calendarId: 'c1', title: 'Stand-up', start: at(9, 30), end: at(10), ...over });

let store;
beforeEach(() => {
  localStorage.clear();
  store = createLocalStore('meet-test');
  jest.clearAllMocks();
  phoneCalendarsSupported.mockReturnValue(true);
  phoneCalendarAccess.mockResolvedValue('granted');
});

describe('meetings (RT-35)', () => {
  it('finds Teams, Meet and Zoom links', () => {
    expect(joinLinkOf('Room 4', 'Join: https://teams.microsoft.com/l/meetup-join/19%3a abc')).toBe('https://teams.microsoft.com/l/meetup-join/19%3a');
    expect(joinLinkOf('https://meet.google.com/abc-defg-hij')).toBe('https://meet.google.com/abc-defg-hij');
    expect(joinLinkOf(null, '<https://us02web.zoom.us/j/123?pwd=x>')).toBe('https://us02web.zoom.us/j/123?pwd=x');
    expect(joinLinkOf('https://example.com', '')).toBe('');
  });

  it('gives the same UUID-shaped id for the same meeting', () => {
    const id = stableId('phone|c1|e1|1');
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(stableId('phone|c1|e1|1')).toBe(id);
    expect(stableId('phone|c1|e1|2')).not.toBe(id);
  });

  it('turns events into meetings: times, all-day, past midnight, Busy only', () => {
    const [m] = meetingsFromEvents([event({ description: 'https://meet.google.com/x-y-z' })], 'phone');
    expect(m).toMatchObject({ source: 'phone', date: '2026-12-14', start: '09:30', end: '10:00', allDay: false,
      title: 'Stand-up', joinUrl: 'https://meet.google.com/x-y-z', deleted: false });
    const [all] = meetingsFromEvents([event({ allDay: true, start: Date.UTC(2026, 11, 15), end: Date.UTC(2026, 11, 16) })], 'phone');
    expect(all).toMatchObject({ date: '2026-12-15', start: '00:00', end: '24:00', allDay: true });
    const [late] = meetingsFromEvents([event({ start: at(23), end: at(1, 0, 15) })], 'phone');
    expect(late).toMatchObject({ date: '2026-12-14', start: '23:00', end: '24:00' });
    const [busy] = meetingsFromEvents([event()], 'phone', { titles: false });
    expect(busy.title).toBe('Busy');
  });

  it('saves new and changed meetings and soft-deletes ones that are gone', async () => {
    const save = jest.spyOn(store, 'saveMeeting');
    const a = meetingsFromEvents([event(), event({ eventId: 'e2', title: 'Review' })], 'phone');
    expect(await replaceMeetings(store, 'phone', a, '2026-12-14', '2026-12-27')).toBe(2);
    expect(await replaceMeetings(store, 'phone', a, '2026-12-14', '2026-12-27')).toBe(0); // nothing changed
    const b = meetingsFromEvents([event({ title: 'Daily stand-up' })], 'phone');
    expect(await replaceMeetings(store, 'phone', b, '2026-12-14', '2026-12-27')).toBe(2);
    expect((await store.listMeetings('2026-12-14', '2026-12-14')).map((m) => m.title)).toEqual(['Daily stand-up']);
    expect(save).toHaveBeenCalledTimes(3);
  });

  it('reads the chosen phone calendars from 4 weeks back to 8 weeks ahead, with each calendar\'s account (RT-103)', async () => {
    await store.saveSettings({ id: 's', updatedAt: 1, deleted: false, phoneCalendars: ['c1'] });
    readPhoneEvents.mockResolvedValue([event()]);
    expect(await syncPhoneMeetings(store, new Date(2026, 11, 14, 8))).toBe(1);
    const [ids, from, to] = readPhoneEvents.mock.calls[0];
    expect(ids).toEqual(['c1']);
    expect(from).toEqual(new Date(2026, 10, 16));
    expect(to).toEqual(new Date(2027, 1, 8));
    const [m] = await store.listMeetings('2026-12-14', '2026-12-14');
    expect(m.account).toBe('me@work.com');
  });

  it('keeps titles out when meetings show as Busy only (RT-37)', async () => {
    await store.saveSettings({ id: 's', updatedAt: 1, deleted: false, phoneCalendars: ['c1'], meetingTitles: false });
    readPhoneEvents.mockResolvedValue([event()]);
    await syncPhoneMeetings(store, new Date(2026, 11, 14, 8));
    expect((await store.listMeetings('2026-12-14', '2026-12-14'))[0].title).toBe('Busy');
  });

  it('changes nothing off the phone or without calendar access', async () => {
    phoneCalendarsSupported.mockReturnValue(false);
    expect(await syncPhoneMeetings(store)).toBe(0);
    phoneCalendarsSupported.mockReturnValue(true);
    phoneCalendarAccess.mockResolvedValue('denied');
    expect(await syncPhoneMeetings(store)).toBe(0);
    expect(readPhoneEvents).not.toHaveBeenCalled();
  });

  it('lists a day’s meetings with times and clashes with blocks', () => {
    const ms = meetingsFromEvents([event(), event({ eventId: 'e3', title: 'Offsite', allDay: true, start: Date.UTC(2026, 11, 14), end: Date.UTC(2026, 11, 15) })], 'phone');
    const blocks = [{ title: 'Gym', startMin: 8 * 60 + 30, endMin: 10 * 60 + 30 }, { title: 'Breakfast', startMin: 11 * 60, endMin: 11 * 60 + 30 }];
    const rows = meetingRows(ms, blocks);
    expect(rows.map((r) => [r.title, r.time, r.clash])).toEqual([
      ['Offsite', 'All day', ''],
      ['Stand-up', '9:30 AM–10:00 AM', 'Clashes with Gym']
    ]);
  });

  it('removes every meeting of a calendar that is no longer chosen, past ones too (RT-36)', async () => {
    await store.saveSettings({ id: 's', updatedAt: 1, deleted: false, phoneCalendars: ['c1', 'c2'] });
    readPhoneEvents.mockResolvedValue([event(), event({ calendarId: 'c2', eventId: 'x' })]);
    await syncPhoneMeetings(store, new Date(2026, 11, 14, 8));
    const [old] = meetingsFromEvents([event({ calendarId: 'c2', eventId: 'old', start: at(9, 0, 1), end: at(10, 0, 1) })], 'phone');
    await store.saveMeeting(old);
    await store.saveSettings({ id: 's', updatedAt: 2, deleted: false, phoneCalendars: ['c1'] });
    readPhoneEvents.mockResolvedValue([event()]);
    await syncPhoneMeetings(store, new Date(2026, 11, 14, 8));
    const left = await store.listMeetings('2026-01-01', '2026-12-31');
    expect(left.map((m) => m.calendarId)).toEqual(['c1']);
  });

  describe('placement (RT-58)', () => {
    const blocks = [
      { key: 'gym', title: 'Gym', startMin: 8 * 60 + 30, endMin: 10 * 60 + 30 },
      { key: 'work1', title: 'Work block 1', startMin: 14 * 60, endMin: 16 * 60 + 45, takesMeetings: true }
    ];
    const [inWork] = meetingsFromEvents([event({ start: at(15), end: at(15, 30) })], 'phone');
    const [atGym] = meetingsFromEvents([event({ eventId: 'g' })], 'phone');

    it('puts a meeting inside a block that takes meetings, otherwise as its own item', () => {
      expect(placeMeeting(inWork, blocks)).toEqual({ where: 'block', block: blocks[1] });
      expect(placeMeeting(atGym, blocks)).toEqual({ where: 'own' });
    });

    it('follows the owner’s choice for one meeting', () => {
      expect(placeMeeting({ ...atGym, placement: 'block:work1' }, blocks).block.key).toBe('work1');
      expect(placeMeeting({ ...inWork, placement: 'own' }, blocks)).toEqual({ where: 'own' });
      expect(placeMeeting({ ...inWork, placement: 'hidden' }, blocks)).toEqual({ where: 'hidden' });
      expect(placeMeeting({ ...inWork, placement: 'block:gone' }, blocks)).toEqual({ where: 'own' });
    });

    it('labels the place, offers every block, and drops the clash note inside a block', () => {
      const [row] = meetingRows([inWork], blocks);
      expect(row).toMatchObject({ where: 'block', blockKey: 'work1', placeLabel: 'In Work block 1', clash: '' });
      expect(row.options.map((o) => o.label)).toEqual(['Place automatically', 'Under Gym', 'Under Work block 1', 'As its own item', 'Hide']);
      expect(row.options.find((o) => o.selected).value).toBe('auto');
    });

    it('keeps a chosen place when the calendar is read again, and changes only that meeting', async () => {
      await replaceMeetings(store, 'phone', [inWork, atGym], '2026-12-14', '2026-12-27');
      await setPlacement(store, inWork, 'hidden');
      const again = meetingsFromEvents([event({ start: at(15), end: at(15, 30), title: 'Renamed' }), event({ eventId: 'g' })], 'phone');
      await replaceMeetings(store, 'phone', again, '2026-12-14', '2026-12-27');
      const stored = await store.listMeetings('2026-12-14', '2026-12-14');
      expect(stored.find((m) => m.id === inWork.id)).toMatchObject({ title: 'Renamed', placement: 'hidden' });
      expect(stored.find((m) => m.id === atGym.id).placement).toBeUndefined();
    });
  });
});

describe('upcoming meetings (RT-102)', () => {
  const m = (id, date, start, title, extra = {}) => ({ id, updatedAt: 1, deleted: false, source: 'phone', calendarId: 'c', eventId: id,
    date, start, end: start === '' ? '' : '23:59', allDay: false, title, joinUrl: '', ...extra });

  it('groups the coming days, leaving out today, hidden and deleted meetings', () => {
    const days = upcomingMeetingDays([
      m('a', '2026-12-14', '09:00', 'Today'),
      m('b', '2026-12-16', '15:00', 'Review', { end: '15:30', joinUrl: 'https://teams.microsoft.com/l/x' }),
      m('c', '2026-12-15', '10:00', 'Plan', { end: '10:30' }),
      m('d', '2026-12-16', '09:00', 'Stand-up', { end: '09:15' }),
      m('e', '2026-12-16', '11:00', 'Gone', { deleted: true }),
      m('f', '2026-12-17', '11:00', 'Hidden', { placement: 'hidden' }),
      m('g', '2026-12-17', '00:00', 'Holiday', { allDay: true })
    ], '2026-12-14');
    expect(days.map((d) => [d.date, d.label, d.items.map((i) => i.title)])).toEqual([
      ['2026-12-15', 'Tue, 15 Dec', ['Plan']],
      ['2026-12-16', 'Wed, 16 Dec', ['Stand-up', 'Review']],
      ['2026-12-17', 'Thu, 17 Dec', ['Holiday']]
    ]);
    expect(days[1].items[1]).toEqual({ id: 'b', title: 'Review', time: '3:00 PM–3:30 PM', joinUrl: 'https://teams.microsoft.com/l/x' });
    expect(days[2].items[0].time).toBe('All day');
  });
});

describe('meetings screen helpers (RT-103)', () => {
  const meeting = { id: 'mt1', updatedAt: 1, deleted: false, source: 'phone', calendarId: 'c1', eventId: 'e1', date: '2026-12-16',
    start: '15:00', end: '15:30', allDay: false, title: 'Design review', joinUrl: 'https://teams.microsoft.com/meet/123?p=abc' };

  it('finds new Teams links too', () => {
    expect(joinLinkOf('Join: https://teams.microsoft.com/meet/2345678?p=XyZ now')).toBe('https://teams.microsoft.com/meet/2345678?p=XyZ');
    expect(joinLinkOf('https://teams.microsoft.com/meeting-notes')).toBe('');
  });

  it('adds a meeting as a task on its day, at its time, only once', async () => {
    const task = await addMeetingTask(store, meeting);
    expect(task).toEqual(expect.objectContaining({ kind: 'task', scope: 'day', scopeKey: '2026-12-16', date: '2026-12-16', text: 'Design review',
      startTime: '15:00', endTime: '15:30', meetingId: 'mt1', joinUrl: meeting.joinUrl, done: false }));
    expect(await addMeetingTask(store, meeting)).toBeNull();
    expect(await store.listItems('day', '2026-12-16')).toHaveLength(1);
    expect([...(await meetingTaskIds(store, '2026-12-14', '2026-12-20'))]).toEqual(['mt1']);
    const allDay = await addMeetingTask(store, { ...meeting, id: 'mt2', allDay: true, start: '00:00', end: '24:00' });
    expect(allDay.allDay).toBe(true);
    expect(allDay.startTime).toBeUndefined();
  });
});
