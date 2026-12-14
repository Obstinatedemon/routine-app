import { createElement } from 'lwc';
import Today from 'app/today';
import { SEED } from 'data/seed';
import { ensureBlockIds } from 'data/model';
import { getStore } from 'data/store';

// Stored timetables always have row ids; the seed gets them on first save.
const schedule = ensureBlockIds(SEED);
// Store calls and LWC re-renders all settle as microtasks.
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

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

beforeEach(() => localStorage.clear());

afterEach(() => {
  jest.restoreAllMocks();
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

  describe('done, skip and undo', () => {
    const gymTime = new Date(2026, 11, 14, 9, 30);
    const marks = () => getStore().listBlockLogs('2026-12-14', '2026-12-14');

    it('offers Skip and Mark done for the block running now', async () => {
      const el = mount(gymTime);
      await flush();
      expect(all(el, '.actions button')).toEqual(['Skip', 'Mark done']);
      expect($(el, '.saved')).toBeNull();
    });

    it('marks the block done with one tap, then undoes it', async () => {
      const el = mount(gymTime);
      await flush();
      $(el, '.primary').click();
      await flush();
      expect(text(el, '.status')).toBe('Done ✓');
      expect($(el, '.actions')).toBeNull();
      expect(text(el, '[role="status"]')).toBe('Gym marked done');
      expect(await marks()).toMatchObject([{ blockKey: 'gym', status: 'done' }]);

      $(el, '.undo').click();
      await flush();
      expect(all(el, '.actions button')).toEqual(['Skip', 'Mark done']);
      expect(await marks()).toEqual([]);
    });

    it('skips the block', async () => {
      const el = mount(gymTime);
      await flush();
      $(el, '.secondary').click();
      await flush();
      expect(text(el, '.status')).toBe('Skipped');
      expect(await marks()).toMatchObject([{ blockKey: 'gym', status: 'skipped' }]);
    });

    it('shows a mark already stored for today', async () => {
      await getStore().setBlockStatus('2026-12-14', 'gym', 'skipped');
      const el = mount(gymTime);
      await flush();
      expect(text(el, '.status')).toBe('Skipped');
    });

    it('starts the next day with no marks', async () => {
      await getStore().setBlockStatus('2026-12-14', 'gym', 'done');
      const el = mount(gymTime);
      await flush();
      el.now = new Date(2026, 11, 15, 9, 30); // Tuesday, gym again
      await flush();
      expect(all(el, '.actions button')).toEqual(['Skip', 'Mark done']);
    });

    it('goes back to the stored status and says so when saving fails', async () => {
      jest.spyOn(getStore(), 'setBlockStatus').mockRejectedValueOnce(new Error('offline'));
      const el = mount(gymTime);
      await flush();
      $(el, '.primary').click();
      await flush();
      expect(text(el, '.error')).toBe('Couldn’t save that. Try again.');
      expect(all(el, '.actions button')).toEqual(['Skip', 'Mark done']);
    });

    it('has no buttons during free time', async () => {
      const el = mount(new Date(2026, 11, 14, 10, 35));
      await flush();
      expect($(el, '.actions')).toBeNull();
      expect($(el, '.saved')).toBeNull();
    });
  });
});

describe('objectives on the Now card', () => {
  const withObjectives = {
    ...schedule,
    blocks: schedule.blocks.map((b) => (b.key === 'gym' ? { ...b, objectives: [
  { id: 'o1', text: 'Warm-up' },
  { id: 'o2', text: 'Lifting', subs: [{ id: 's1', text: 'Squats' }] }
] } : b))
  };
  const list = (el) => $(el, 'app-checklist');

  it('shows the running block’s objectives with today’s ticks', async () => {
    await getStore().setBlockChecks('2026-12-14', 'gym', ['o1']);
    const el = mount(new Date(2026, 11, 14, 9, 30));
    el.schedule = withObjectives;
    await flush();
    expect(list(el).items.map((o) => o.text)).toEqual(['Warm-up', 'Lifting']);
    expect(list(el).checked).toEqual(['o1']);
    expect(list(el).maxVisible).toBe('4');
  });

  it('saves a tick for today only, so tomorrow starts unticked', async () => {
    const el = mount(new Date(2026, 11, 14, 9, 30));
    el.schedule = withObjectives;
    await flush();
    list(el).dispatchEvent(new CustomEvent('toggle', { detail: { id: 's1' } }));
    await flush();
    expect(list(el).checked).toEqual(['s1']);
    expect((await getStore().listBlockChecks('2026-12-14'))[0].checked).toEqual(['s1']);
    list(el).dispatchEvent(new CustomEvent('toggle', { detail: { id: 's1' } }));
    await flush();
    expect(list(el).checked).toEqual([]);
    el.now = new Date(2026, 11, 15, 9, 30);
    await flush();
    expect(list(el).checked).toEqual([]);
    expect(await getStore().listBlockChecks('2026-12-15')).toEqual([]);
  });

  it('shows an error and reloads when a tick can’t be saved', async () => {
    const el = mount(new Date(2026, 11, 14, 9, 30));
    el.schedule = withObjectives;
    await flush();
    jest.spyOn(getStore(), 'setBlockChecks').mockRejectedValue(new Error('offline'));
    list(el).dispatchEvent(new CustomEvent('toggle', { detail: { id: 'o1' } }));
    await flush();
    expect(text(el, '.error')).toBe('Couldn’t save that. Try again.');
    expect(list(el).checked).toEqual([]);
  });

  it('shows no checklist for a block without objectives', () => {
    const el = mount(new Date(2026, 11, 14, 9, 30));
    expect(list(el)).toBeNull();
  });
});
