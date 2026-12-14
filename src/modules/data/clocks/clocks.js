/**
 * Extra clocks (RT-57): other cities' local time on Today, with "Yesterday"
 * or "Tomorrow" when their date differs from home. Home is the phone's own
 * time zone; blocks always follow it.
 */

/** Most clocks Today shows besides home, as on the design. */
export const MAX_CLOCKS = 4;

/** Cities to pick from, by IANA time zone. */
export const CITIES = /** @type {const} */ ([
  { tz: 'Europe/London', city: 'London' },
  { tz: 'Europe/Dublin', city: 'Dublin' },
  { tz: 'Europe/Paris', city: 'Paris' },
  { tz: 'Europe/Berlin', city: 'Berlin' },
  { tz: 'Europe/Amsterdam', city: 'Amsterdam' },
  { tz: 'Europe/Moscow', city: 'Moscow' },
  { tz: 'Africa/Cairo', city: 'Cairo' },
  { tz: 'Africa/Johannesburg', city: 'Johannesburg' },
  { tz: 'Africa/Lagos', city: 'Lagos' },
  { tz: 'Asia/Dubai', city: 'Dubai' },
  { tz: 'Asia/Riyadh', city: 'Riyadh' },
  { tz: 'Asia/Karachi', city: 'Karachi' },
  { tz: 'Asia/Kolkata', city: 'India' },
  { tz: 'Asia/Kathmandu', city: 'Kathmandu' },
  { tz: 'Asia/Dhaka', city: 'Dhaka' },
  { tz: 'Asia/Bangkok', city: 'Bangkok' },
  { tz: 'Asia/Singapore', city: 'Singapore' },
  { tz: 'Asia/Hong_Kong', city: 'Hong Kong' },
  { tz: 'Asia/Shanghai', city: 'Shanghai' },
  { tz: 'Asia/Tokyo', city: 'Tokyo' },
  { tz: 'Asia/Seoul', city: 'Seoul' },
  { tz: 'Australia/Perth', city: 'Perth' },
  { tz: 'Australia/Sydney', city: 'Sydney' },
  { tz: 'Pacific/Auckland', city: 'Auckland' },
  { tz: 'America/Sao_Paulo', city: 'São Paulo' },
  { tz: 'America/New_York', city: 'New York' },
  { tz: 'America/Toronto', city: 'Toronto' },
  { tz: 'America/Chicago', city: 'Chicago' },
  { tz: 'America/Denver', city: 'Denver' },
  { tz: 'America/Los_Angeles', city: 'San Francisco' },
  { tz: 'America/Mexico_City', city: 'Mexico City' },
  { tz: 'Pacific/Honolulu', city: 'Honolulu' }
]);

/** The phone's time zone. */
export const homeZone = () => canonicalZone(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');

/** Old zone names some phones still report, and the names the city list uses. */
const ALIASES = {
  'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Rangoon': 'Asia/Yangon', 'Europe/Kiev': 'Europe/Kyiv', 'America/Buenos_Aires': 'America/Argentina/Buenos_Aires'
};

/** The current name for a time zone. @param {string} tz */
export const canonicalZone = (tz) => ALIASES[tz] || tz;

/** The city name for a time zone: from the list, else its last part. @param {string} tz */
export function cityOf(tz) {
  const known = CITIES.find((c) => c.tz === tz);
  return known ? known.city : tz.split('/').pop().replace(/_/g, ' ');
}

/** Minutes since 1970 on the wall clock of tz at d. @param {string} tz @param {Date} d */
function wallMinutes(tz, d) {
  const parts = {};
  new Intl.DateTimeFormat('en-US', {
    timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23'
  }).formatToParts(d).forEach((p) => { parts[p.type] = p.value; });
  return Math.round(Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute) / 60000);
}

/**
 * Local time in tz, and how it stands against home: "Today · 5 h 30 min behind",
 * "Tomorrow · 3 h 30 min ahead", "Today · same time".
 * @param {string} tz
 * @param {Date} d
 * @param {string} [home]
 * @returns {{ tz: string, city: string, time: string, day: 'Yesterday' | 'Today' | 'Tomorrow', rel: string }}
 */
export function clockInfo(tz, d, home = homeZone()) {
  const time = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }).format(d)
    .replace(/\s/g, ' '); // some engines put a narrow space before AM/PM
  const h = wallMinutes(home, d);
  const z = wallMinutes(tz, d);
  const diff = z - h;
  const hd = Math.floor(h / 1440);
  const zd = Math.floor(z / 1440);
  const day = zd < hd ? 'Yesterday' : zd > hd ? 'Tomorrow' : 'Today';
  const a = Math.abs(diff);
  const span = [a >= 60 ? `${Math.floor(a / 60)} h` : '', a % 60 ? `${a % 60} min` : ''].filter(Boolean).join(' ');
  const rel = diff === 0 ? `${day} · same time` : `${day} · ${span} ${diff < 0 ? 'behind' : 'ahead'}`;
  return { tz, city: cityOf(tz), time, day, rel };
}

/**
 * Cities matching a search, leaving out home and those already added.
 * @param {string} query
 * @param {string[]} added
 * @param {string} [home]
 */
export function searchCities(query, added, home = homeZone()) {
  const q = query.trim().toLowerCase();
  return CITIES.filter((c) => c.tz !== home && !added.includes(c.tz))
    .filter((c) => !q || c.city.toLowerCase().includes(q) || c.tz.toLowerCase().includes(q));
}
