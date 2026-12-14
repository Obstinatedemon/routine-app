import { CITIES, MAX_CLOCKS, canonicalZone, cityOf, clockInfo, homeZone, searchCities } from 'data/clocks';

const HOME = 'Asia/Kolkata';
// Mon 14 Dec 2026, 9:00 AM in India (03:30 UTC).
const morning = new Date(Date.UTC(2026, 11, 14, 3, 30));
// Mon 14 Dec 2026, 11:00 PM in India (17:30 UTC).
const night = new Date(Date.UTC(2026, 11, 14, 17, 30));

describe('clockInfo (RT-57)', () => {
  it('shows a city behind home on the day before', () => {
    expect(clockInfo('America/New_York', morning, HOME)).toEqual({
      tz: 'America/New_York', city: 'New York', time: '10:30 PM', day: 'Yesterday', rel: 'Yesterday · 10 h 30 min behind'
    });
  });

  it('shows a city ahead of home, and the next day once it is past midnight there', () => {
    expect(clockInfo('Asia/Tokyo', morning, HOME)).toMatchObject({ time: '12:30 PM', day: 'Today', rel: 'Today · 3 h 30 min ahead' });
    expect(clockInfo('Asia/Tokyo', night, HOME)).toMatchObject({ time: '2:30 AM', day: 'Tomorrow', rel: 'Tomorrow · 3 h 30 min ahead' });
  });

  it('says whole hours without minutes, and same time for home', () => {
    expect(clockInfo('Asia/Dubai', morning, HOME).rel).toBe('Today · 1 h 30 min behind');
    expect(clockInfo('Asia/Kathmandu', morning, HOME).rel).toBe('Today · 15 min ahead');
    expect(clockInfo('Europe/London', morning, 'Europe/Lisbon').rel).toBe('Today · same time');
    expect(clockInfo('Asia/Tokyo', morning, 'Asia/Seoul').rel).toBe('Today · same time');
    expect(clockInfo('Asia/Singapore', morning, 'Asia/Tokyo').rel).toBe('Today · 1 h behind');
  });
});

describe('cityOf and searchCities (RT-57)', () => {
  it('names listed zones from the list and others from the zone id', () => {
    expect(cityOf('Asia/Tokyo')).toBe('Tokyo');
    expect(cityOf('America/Argentina/Buenos_Aires')).toBe('Buenos Aires');
  });

  it('finds cities by name or zone, leaving out home and those added', () => {
    expect(searchCities('tok', [], HOME).map((c) => c.city)).toEqual(['Tokyo']);
    expect(searchCities('tok', ['Asia/Tokyo'], HOME)).toEqual([]);
    expect(searchCities('kolkata', [], HOME)).toEqual([]);
    expect(searchCities('  ', [], HOME)).toHaveLength(CITIES.filter((c) => c.tz !== HOME).length);
    expect(searchCities('EUROPE', [], HOME).every((c) => c.tz.startsWith('Europe/'))).toBe(true);
  });

  it('treats the old Calcutta zone some phones report as Kolkata, so it is left out as home', () => {
    jest.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'Asia/Calcutta' });
    expect(homeZone()).toBe('Asia/Kolkata');
    expect(searchCities('kolkata', [])).toEqual([]);
    jest.restoreAllMocks();
    expect(canonicalZone('Asia/Tokyo')).toBe('Asia/Tokyo');
  });

  it('allows four extra clocks', () => {
    expect(MAX_CLOCKS).toBe(4);
  });
});
