import { createElement } from 'lwc';
import DayCalendar, { HOLD_MS, PX_PER_MIN } from 'app/dayCalendar';
import { blocksForDay, setDayStart } from 'data/model';

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];

const raw = [
  { id: 'g', key: 'gym', title: 'Gym', start: '08:30', end: '10:30', days: [1], category: 'gym' },
  { id: 'w', key: 'walk', title: 'Walk', start: '09:00', end: '09:30', days: [1], category: 'run' },
  { id: 'l', key: 'lunch', title: 'Lunch', start: '13:45', end: '14:15', days: [1], category: 'meal' },
  { id: 't', key: 'tea', title: 'Tea', start: '14:15', end: '14:25', days: [1], category: 'meal' }
];

function mount(props = {}) {
  const el = createElement('app-day-calendar', { is: DayCalendar });
  Object.assign(el, { blocks: blocksForDay(raw, 1), statusByKey: {}, nowMin: -1 }, props);
  document.body.appendChild(el);
  return el;
}
const ev = (el, key) => $(el, `.event[data-key="${key}"]`);
const style = (el, key) => ev(el, key).getAttribute('style');
const touch = (node, type, y) => {
  const e = new CustomEvent(type, { cancelable: true });
  e.touches = y === undefined ? [] : [{ clientY: y }];
  node.dispatchEvent(e);
  return e;
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  setDayStart(null);
  document.body.replaceChildren();
});

describe('app-day-calendar (RT-79)', () => {
  it('draws the hours from the first block to the last, and each block at its time', async () => {
    const el = mount();
    await flush();
    expect($$(el, '.hour span').map((h) => h.textContent)).toEqual(['8 AM', '9 AM', '10 AM', '11 AM', '12 PM', '1 PM', '2 PM', '3 PM']);
    expect($(el, '.grid').getAttribute('style')).toBe(`height: ${7 * 60 * PX_PER_MIN}px`);
    expect(style(el, 'gym')).toContain(`top: ${30 * PX_PER_MIN}px; height: ${120 * PX_PER_MIN}px`);
    expect(ev(el, 'gym').getAttribute('aria-label')).toBe('Gym, 8:30 AM–10:30 AM. Tap to change it for today, or hold and drag to move it.');
  });

  it('puts overlapping blocks side by side, and back-to-back ones in one column', async () => {
    const el = mount();
    await flush();
    expect(style(el, 'gym')).toContain('left: 0%; width: calc(50% - 4px)');
    expect(style(el, 'walk')).toContain('left: 50%; width: calc(50% - 4px)');
    expect(style(el, 'lunch')).toContain('left: 0%; width: calc(100% - 4px)');
    expect(style(el, 'tea')).toContain('left: 0%; width: calc(100% - 4px)');
    expect(ev(el, 'tea').classList.contains('short')).toBe(true);
    expect(ev(el, 'gym').classList.contains('short')).toBe(false);
  });

  it('marks done and skipped blocks, shows the now line, and says when the day is empty', async () => {
    const el = mount({ statusByKey: { gym: 'done', walk: 'skipped' }, nowMin: 9 * 60 });
    await flush();
    expect(ev(el, 'gym').classList.contains('is-done')).toBe(true);
    expect(ev(el, 'walk').classList.contains('is-skipped')).toBe(true);
    expect(ev(el, 'gym').getAttribute('aria-label')).toContain(', done.');
    expect($(el, '.now').getAttribute('style')).toBe(`top: ${60 * PX_PER_MIN}px`);
    const empty = mount({ blocks: [] });
    await flush();
    expect($(empty, '.empty').textContent).toBe('Nothing planned today.');
  });

  it('after a hold, drags a block in 15-minute steps and keeps its length', async () => {
    const el = mount();
    const move = jest.fn();
    el.addEventListener('move', move);
    await flush();
    touch(ev(el, 'gym'), 'touchstart', 300);
    jest.advanceTimersByTime(HOLD_MS);
    await flush();
    expect(ev(el, 'gym').classList.contains('is-moving')).toBe(true);
    const e = touch(ev(el, 'gym'), 'touchmove', 300 + 50 * PX_PER_MIN); // 50 minutes down -> 45
    await flush();
    expect(e.defaultPrevented).toBe(true);
    expect(ev(el, 'gym').querySelector('.range').textContent).toBe('9:15 AM–11:15 AM');
    touch(ev(el, 'gym'), 'touchend');
    await flush();
    expect(move).toHaveBeenCalledWith(expect.objectContaining({ detail: { key: 'gym', startMin: 9 * 60 + 15, endMin: 11 * 60 + 15 } }));
    expect(ev(el, 'gym').classList.contains('is-moving')).toBe(false);
  });

  it('does not drag when the finger moves before the hold ends: that is a scroll', async () => {
    const el = mount();
    const move = jest.fn();
    el.addEventListener('move', move);
    await flush();
    touch(ev(el, 'gym'), 'touchstart', 300);
    const e = touch(ev(el, 'gym'), 'touchmove', 330);
    jest.advanceTimersByTime(HOLD_MS);
    touch(ev(el, 'gym'), 'touchmove', 400);
    touch(ev(el, 'gym'), 'touchend');
    await flush();
    expect(e.defaultPrevented).toBe(false);
    expect(move).not.toHaveBeenCalled();
  });

  it('keeps a moved block inside the day', async () => {
    setDayStart('04:00');
    const el = mount();
    const move = jest.fn();
    el.addEventListener('move', move);
    await flush();
    touch(ev(el, 'gym'), 'touchstart', 300);
    jest.advanceTimersByTime(HOLD_MS);
    touch(ev(el, 'gym'), 'touchmove', 300 - 10 * 60 * PX_PER_MIN); // ten hours up
    touch(ev(el, 'gym'), 'touchend');
    expect(move.mock.calls[0][0].detail).toEqual({ key: 'gym', startMin: 4 * 60, endMin: 6 * 60 });
  });

  it('a held block let go in place moves nothing and is not a tap; a plain tap opens it', async () => {
    const el = mount();
    const move = jest.fn();
    const open = jest.fn();
    el.addEventListener('move', move);
    el.addEventListener('open', open);
    await flush();
    touch(ev(el, 'gym'), 'touchstart', 300);
    jest.advanceTimersByTime(HOLD_MS);
    touch(ev(el, 'gym'), 'touchend');
    ev(el, 'gym').click();
    expect(move).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    ev(el, 'gym').click();
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ detail: { key: 'gym' } }));
  });

  it('asks to add a block', async () => {
    const el = mount();
    const add = jest.fn();
    el.addEventListener('add', add);
    await flush();
    $(el, '.add').click();
    expect(add).toHaveBeenCalled();
  });
});

describe('meetings and view only (RT-108)', () => {
  it('draws meetings as links that cannot be moved, and hides today’s tools when view only', async () => {
    const el = createElement('app-day-calendar', { is: DayCalendar });
    el.blocks = [];
    el.meetings = [{ id: 'm1', title: 'Stand-up', joinUrl: 'https://meet.google.com/x', startMin: 570, endMin: 600 }];
    el.viewOnly = true;
    document.body.appendChild(el);
    await Promise.resolve();
    await Promise.resolve();
    const m = el.shadowRoot.querySelector('a.event.meeting');
    expect(m.getAttribute('href')).toBe('https://meet.google.com/x');
    expect(m.getAttribute('aria-label')).toBe('Meeting: Stand-up, 9:30 AM–10:00 AM. Tap to join.');
    expect(el.shadowRoot.querySelector('.add')).toBeNull();
    expect(el.shadowRoot.querySelector('.hint')).toBeNull();
    expect(el.shadowRoot.querySelector('.empty')).toBeNull();
    document.body.removeChild(el);
  });
});
