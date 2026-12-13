import { createElement } from 'lwc';
import Today from 'app/today';
import { SEED } from 'data/seed';
import { ensureBlockIds } from 'data/model';

// Stored timetables always have row ids; the seed gets them on first save.
const schedule = ensureBlockIds(SEED);
const flush = () => Promise.resolve();

function mount(now) {
  const el = createElement('app-today', { is: Today });
  el.schedule = schedule;
  el.now = now;
  document.body.appendChild(el);
  return el;
}

const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const text = (el, sel) => $(el, sel).textContent.trim();
const all = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)].map((n) => n.textContent.trim());

afterEach(() => {
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('app-today', () => {
  it('shows the clock with seconds and the date', () => {
    const el = mount(new Date(2026, 11, 14, 9, 5, 7));
    expect(text(el, '.hm')).toBe('9:05');
    expect(text(el, '.sec')).toBe(':07');
    expect(text(el, '.period')).toBe('AM');
    expect(text(el, '.date')).toBe('Monday 14 December');
  });

  it('shows the block running now with time left, progress and its notes', () => {
    const el = mount(new Date(2026, 11, 14, 9, 30)); // Monday, gym 8:30–10:30
    expect(text(el, '.now .title')).toBe('Gym');
    expect(text(el, '.now .when')).toBe('8:30 AM–10:30 AM · Gym');
    expect(text(el, '.now .left')).toBe('1 h left');
    expect($(el, '[role="progressbar"]').getAttribute('aria-valuenow')).toBe('50');
    expect(text(el, '.notes')).toContain('Chest + Triceps');
  });

  it('marks an optional block as optional', () => {
    const el = mount(new Date(2026, 11, 14, 11, 0)); // Temple time
    expect(text(el, '.now .when')).toBe('10:55 AM–11:15 AM · Routine · optional');
  });

  it('shows Up next and After that with the time until each', () => {
    const el = mount(new Date(2026, 11, 14, 9, 30));
    expect(all(el, '.up .label')).toEqual(['Up next', 'After that']);
    expect(all(el, '.up .title')).toEqual(['Shower and morning skin care', 'Temple time']);
    expect(all(el, '.up .in')).toEqual(['in 1 h 10 min', 'in 1 h 25 min']);
    expect(all(el, '.up .task')[0]).toBe('Skin care · Cetaphil, Vitamin C, CeraVe, sunscreen; Triclenz on wash days · Hair wash: Triclenz');
  });

  it('shows free time between blocks, with no progress bar', () => {
    const el = mount(new Date(2026, 11, 14, 10, 35)); // gym ended 10:30, shower at 10:40
    expect(text(el, '.now .title')).toBe('Free time');
    expect(text(el, '.now .when')).toBe('Until Shower and morning skin care at 10:40 AM');
    expect(text(el, '.now .left')).toBe('5 min free');
    expect($(el, '[role="progressbar"]')).toBeNull();
  });

  it('shows sleep before the first block of the day', () => {
    const el = mount(new Date(2026, 11, 14, 6, 0));
    expect(text(el, '.now .title')).toBe('Sleep');
    expect(text(el, '.now .when')).toBe('Until Wake up at 8:00 AM');
    expect(text(el, '.now .left')).toBe('2 h to go');
  });

  it('runs Up next into tomorrow late at night', () => {
    const el = mount(new Date(2026, 11, 14, 23, 50));
    expect(all(el, '.up .in')).toEqual(['in 10 min', 'Tomorrow · 8:00 AM']);
  });

  it('updates when the shell passes a new time', async () => {
    const el = mount(new Date(2026, 11, 14, 10, 29));
    expect(text(el, '.now .title')).toBe('Gym');
    el.now = new Date(2026, 11, 14, 10, 31);
    await flush();
    expect(text(el, '.now .title')).toBe('Free time');
  });
});
