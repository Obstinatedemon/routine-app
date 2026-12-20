import { createElement } from 'lwc';
import Today, { initialsOf } from 'app/today';
import { SEED } from 'data/seed';
import { ensureBlockIds, objectiveSummary } from 'data/model';
import { getStore } from 'data/store';
import { forgetStreakCache } from 'data/streaks';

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

describe('empty timetable (RT-47)', () => {
  it('asks a new account to add its first block, and opens the timetable', async () => {
    const el = createElement('app-today', { is: Today });
    el.schedule = { id: 'v', updatedAt: 0, deleted: false, effectiveFrom: '2026-12-14', blocks: [], dayDetails: {} };
    el.now = new Date(2026, 11, 14, 9, 0);
    document.body.appendChild(el);
    await flush();
    const go = jest.fn();
    el.addEventListener('navigate', go);
    $(el, '.add-first').click();
    expect(go.mock.calls[0][0].detail).toEqual({ screen: 'timetable' });
  });

  it('shows no prompt once there are blocks', async () => {
    const el = mount(new Date(2026, 11, 14, 9, 0));
    await flush();
    expect($(el, '.first-block')).toBeNull();
  });
});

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

  it('starts each Coming up row with a badge of its start time in the block colour', () => {
    const el = mount(new Date(2026, 11, 14, 9, 30));
    expect(all(el, '.up .badge')).toEqual(['10:40', '10:55']);
    const badge = $(el, '.up .badge');
    expect(badge.getAttribute('aria-hidden')).toBe('true');
    expect(badge.getAttribute('style')).toContain('color-mix');
    expect($(el, '.up .dot')).toBeNull();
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

describe('before and after lists', () => {
  const lists = {
    before: [{ id: 'b1', text: 'Banana eaten' }, { id: 'b2', text: 'Gym bag packed' }],
    after: [{ id: 'a1', text: 'Drink water' }, { id: 'a2', text: 'Log the workout' }]
  };
  const withLists = {
    ...schedule,
    blocks: schedule.blocks.map((b) => (b.key === 'gym'
      ? { ...b, ...lists, objectives: [{ id: 'o1', text: 'Warm-up' }] } : b))
  };
  async function at(date) {
    const el = mount(date);
    el.schedule = withLists;
    await flush();
    return el;
  }
  const afterList = (el) => $(el, '.after-box app-checklist');
  const cards = (el) => [...el.shadowRoot.querySelectorAll('.up')];

  it('shows the before list on the card of the block coming up, and its after steps', async () => {
    const el = await at(new Date(2026, 11, 14, 8, 25)); // Monday, gym at 8:30 is up next
    const [next, later] = cards(el);
    expect(next.querySelector('.label').textContent).toBe('Up next');
    expect(next.querySelector('.before strong').textContent).toBe('Before you start');
    expect(next.querySelector('.before span').textContent).toBe('Banana eaten · Gym bag packed');
    expect(next.textContent).toContain('After: Drink water · Log the workout');
    expect(later.querySelector('.before')).toBeNull();
  });

  it('shows the before list on After that too', async () => {
    const el = await at(new Date(2026, 11, 14, 8, 15)); // Leave for gym next, then gym
    const later = cards(el)[1];
    expect(later.querySelector('.label').textContent).toBe('After that');
    expect(later.querySelector('.before span').textContent).toBe('Banana eaten · Gym bag packed');
  });

  it('hints at the after list until done, then turns it into a checklist; Undo hides it', async () => {
    const el = await at(new Date(2026, 11, 14, 9, 30));
    expect(text(el, '.after-hint')).toBe('After you finish: Drink water · Log the workout');
    expect(afterList(el)).toBeNull();
    $(el, '.primary').click();
    await flush();
    expect($(el, '.after-hint')).toBeNull();
    expect(afterList(el).items).toEqual(lists.after);
    expect(afterList(el).heading).toBe('After you finish');
    expect(afterList(el).flat).toBe(true);
    $(el, '.undo').click();
    await flush();
    expect(afterList(el)).toBeNull();
    expect(text(el, '.after-hint')).toBe('After you finish: Drink water · Log the workout');
  });

  it('shows no after list for a skipped block', async () => {
    const el = await at(new Date(2026, 11, 14, 9, 30));
    $(el, '.secondary').click();
    await flush();
    expect(afterList(el)).toBeNull();
    expect($(el, '.after-hint')).toBeNull();
  });

  it('ticks after-steps for today only, without changing the objective count', async () => {
    await getStore().setBlockStatus('2026-12-14', 'gym', 'done');
    const el = await at(new Date(2026, 11, 14, 9, 30));
    afterList(el).dispatchEvent(new CustomEvent('toggle', { detail: { id: 'a1' } }));
    await flush();
    expect(afterList(el).checked).toEqual(['a1']);
    expect((await getStore().listBlockChecks('2026-12-14'))[0].checked).toEqual(['a1']);
    const gymBlock = withLists.blocks.find((b) => b.key === 'gym');
    expect(objectiveSummary(gymBlock.objectives, ['a1'])).toBe('0 of 1 tasks');
    await getStore().setBlockStatus('2026-12-15', 'gym', 'done');
    el.now = new Date(2026, 11, 15, 9, 30);
    await flush();
    expect(afterList(el).checked).toEqual([]);
  });

  it('shows neither list for a block without them', async () => {
    const el = mount(new Date(2026, 11, 14, 8, 25));
    await flush();
    expect($(el, '.before')).toBeNull();
    expect($(el, '.after-hint')).toBeNull();
  });
});

describe('remarks', () => {
  const asking = { ...schedule, blocks: schedule.blocks.map((b) => (b.key === 'gym' ? { ...b, askRemark: true } : b)) };
  async function at(sched, date = new Date(2026, 11, 14, 9, 30)) {
    const el = mount(date);
    el.schedule = sched;
    await flush();
    return el;
  }
  const panel = (el) => $(el, '.remark');
  const logs = () => getStore().listBlockLogs('2026-12-14', '2026-12-14');
  async function markDone(el) {
    $(el, '.primary').click();
    await flush();
  }

  it('asks for a remark after Mark done, with the field focused, and the block already done', async () => {
    const el = await at(asking);
    expect(panel(el)).toBeNull();
    await markDone(el);
    expect(panel(el).querySelector('strong').textContent).toBe('Any remarks?');
    expect(el.shadowRoot.activeElement).toBe($(el, 'textarea[name="remark"]'));
    expect($(el, '.saved')).toBeNull();
    expect((await logs())[0].status).toBe('done');
  });

  it('keeps the block done after Not now, with no remark', async () => {
    const el = await at(asking);
    await markDone(el);
    [...el.shadowRoot.querySelectorAll('.remark button')].find((b) => b.textContent === 'Not now').click();
    await flush();
    expect(panel(el)).toBeNull();
    expect(text(el, '.status')).toBe('Done ✓');
    const [log] = await logs();
    expect(log.status).toBe('done');
    expect(log).not.toHaveProperty('remark');
  });

  it('saves the remark and shows it on the status line', async () => {
    const el = await at(asking);
    await markDone(el);
    $(el, 'textarea[name="remark"]').value = '  Felt strong, add 1 set ';
    [...el.shadowRoot.querySelectorAll('.remark button')].find((b) => b.textContent === 'Save remark').click();
    await flush();
    expect(panel(el)).toBeNull();
    expect(text(el, '.status')).toBe('Done ✓ · Remark: Felt strong, add 1 set');
    expect((await logs())[0]).toMatchObject({ status: 'done', remark: 'Felt strong, add 1 set' });
  });

  it('just closes the panel when the remark is empty', async () => {
    const el = await at(asking);
    await markDone(el);
    const spy = jest.spyOn(getStore(), 'setBlockStatus');
    $(el, '.remark .primary').click();
    await flush();
    expect(panel(el)).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    expect(text(el, '.status')).toBe('Done ✓');
  });

  it('drops the remark on Undo, and asks again on the next Mark done', async () => {
    await getStore().setBlockStatus('2026-12-14', 'gym', 'done', 'Felt strong');
    const el = await at(asking);
    expect(text(el, '.status')).toBe('Done ✓ · Remark: Felt strong');
    $(el, '.undo').click();
    await flush();
    expect(await logs()).toEqual([]);
    await markDone(el);
    expect(panel(el)).not.toBeNull();
  });

  it('does not ask when the switch is off, or when the block is skipped', async () => {
    const off = await at(schedule);
    await markDone(off);
    expect(panel(off)).toBeNull();
    expect(text(off, '.status')).toBe('Done ✓');
    document.body.replaceChildren();
    localStorage.clear();
    const skipped = await at(asking);
    $(skipped, '.secondary').click();
    await flush();
    expect(panel(skipped)).toBeNull();
  });

  it('shows an error when the remark can’t be saved', async () => {
    const el = await at(asking);
    await markDone(el);
    jest.spyOn(getStore(), 'setBlockStatus').mockRejectedValue(new Error('offline'));
    $(el, 'textarea[name="remark"]').value = 'Felt strong';
    $(el, '.remark .primary').click();
    await flush();
    expect(text(el, '.error')).toBe('Couldn’t save that. Try again.');
    expect(text(el, '.status')).toBe('Done ✓');
  });
});

describe('repeat dates', () => {
  it('leaves out a block outside its dates, on Now and in Up next', async () => {
    const ended = { ...schedule, blocks: schedule.blocks.map((b) => (b.key === 'gym' ? { ...b, endDate: '2026-12-13' } : b)) };
    const el = mount(new Date(2026, 11, 14, 8, 25));
    el.schedule = ended;
    await flush();
    expect(all(el, '.up .title')).not.toContain('Gym');
    el.now = new Date(2026, 11, 14, 9, 30);
    await flush();
    expect(text(el, '.now .title')).not.toBe('Gym');
  });
});

describe('app-today: streaks (RT-15)', () => {
  // Counting streaks reads several times through the store: wait for all of it.
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const gym = { id: 'g1', key: 'gym', title: 'Gym', start: '08:30', end: '10:30', days: [1, 2, 3, 4, 5, 6], category: 'gym' };
  const read = { id: 'r1', key: 'read', title: 'Read', start: '21:00', end: '22:00', days: [1, 2, 3, 4, 5, 6], category: 'learning' };
  const mini = (blocks) => ({ id: 'mini', updatedAt: 1, deleted: false, effectiveFrom: '2026-12-01', dayDetails: {}, blocks });

  async function setUp(blocks) {
    forgetStreakCache(getStore()); // earlier tests in this file used the same store
    const v = mini(blocks);
    await getStore().saveSchedule(v);
    // Gym done Thu 10, Fri 11 and Sat 12; Sunday has no blocks.
    for (const d of ['2026-12-10', '2026-12-11', '2026-12-12']) await getStore().setBlockStatus(d, 'gym', 'done');
    const el = createElement('app-today', { is: Today });
    el.schedule = v;
    el.now = new Date(2026, 11, 14, 9, 30);
    document.body.appendChild(el);
    await settle();
    return el;
  }

  it('shows the day streak and the block’s run, and counts today at once when marked', async () => {
    const el = await setUp([gym]);
    expect(text(el, '.streak')).toBe('3-day streak');
    expect(text(el, '.now .when')).toBe('8:30 AM–10:30 AM · Gym · 3 in a row');
    $(el, '.primary').click();
    await settle();
    expect(text(el, '.streak')).toBe('4-day streak');
    expect(text(el, '.now .when')).toBe('8:30 AM–10:30 AM · Gym · 4 in a row');
  });

  it('counts the day again when the threshold changes in settings', async () => {
    const el = await setUp([gym, read]); // past days: 1 of 2 done
    expect($(el, '.streak')).toBeNull();
    await getStore().saveSettings({ id: 's', deleted: false, updatedAt: 0, streakThreshold: 50 });
    await settle();
    expect(text(el, '.streak')).toBe('3-day streak');
  });
});

describe('app-today: one-day swaps (RT-54)', () => {
  it('shows a block swapped for today at its new time, and follows Undo', async () => {
    localStorage.clear();
    forgetStreakCache(getStore());
    const gym = schedule.blocks.find((b) => b.title === 'Gym');
    const lunch = schedule.blocks.find((b) => b.title === 'Lunch' && b.days.includes(1));
    const plan = { id: 'day_2026-12-14', deleted: false, updatedAt: 1, date: '2026-12-14',
      times: { [gym.key]: { start: lunch.start, end: lunch.end }, [lunch.key]: { start: gym.start, end: gym.end } } };
    const el = mount(new Date(2026, 11, 14, 9, 30));
    await flush();
    expect(text(el, '.now .title')).toBe('Gym');
    await getStore().saveDayPlan(plan);
    await flush();
    expect(text(el, '.now .title')).toBe('Lunch');
    await getStore().saveDayPlan({ ...plan, deleted: true });
    await flush();
    expect(text(el, '.now .title')).toBe('Gym');
  });
});

describe('extra clocks (RT-57)', () => {
  it('shows nothing until clocks are added, then each city with its time and day', async () => {
    const el = mount(new Date(2026, 11, 14, 9, 0));
    await flush();
    expect($(el, '.extra-clocks')).toBeNull();
    await getStore().saveSettings({ id: 's', updatedAt: 1, deleted: false, clocks: ['America/New_York', 'Asia/Tokyo'] });
    await flush();
    expect(all(el, '.extra-clocks .city')).toEqual(['New York', 'Tokyo']);
    expect(all(el, '.zone-time')).toEqual(['10:30 PM', '12:30 PM']);
    expect(all(el, '.zone-day')).toEqual(['Yesterday']);
    expect($(el, '.extra-clocks li').getAttribute('aria-label')).toBe('New York 10:30 PM, Yesterday · 10 h 30 min behind');
  });
});

describe('a later day start (RT-75)', () => {
  const { setDayStart } = require('data/model');
  afterEach(() => setDayStart(null));
  it('at 1:15 AM shows yesterday’s 1 AM block as now, and marks it on yesterday', async () => {
    setDayStart('04:00');
    const late = { id: 's', key: 'study', title: 'Late study', start: '01:00', end: '02:00', days: [1], category: 'learning' };
    const el = createElement('app-today', { is: Today });
    el.schedule = { ...schedule, blocks: [...schedule.blocks, late] };
    el.now = new Date(2026, 11, 15, 1, 15);
    document.body.appendChild(el);
    await flush();
    expect(text(el, '.now .title')).toBe('Late study');
    $(el, '.primary').click();
    await flush();
    expect(await getStore().listBlockLogs('2026-12-14', '2026-12-14')).toMatchObject([{ blockKey: 'study', status: 'done' }]);
  });
});

describe('one task checklist in the running block (RT-78)', () => {
  const gymTime = new Date(2026, 11, 14, 9, 30); // Gym runs 8:30–10:30
  const base = { updatedAt: 1, deleted: false, kind: 'task', done: false, scope: 'block', date: '2026-12-14' };
  const list = (el) => $(el, '.now app-checklist');
  it('has no field for adding tasks on the Now card: they are added in the day list (RT-81)', async () => {
    const el = mount(gymTime);
    await flush();
    expect($(el, '.now input[type="text"]')).toBeNull();
    expect($(el, '.now form')).toBeNull();
  });

  it('puts today-only tasks after the timetable’s, and ticks them on the task itself', async () => {
    await getStore().saveItem({ ...base, id: 'i1', scopeKey: '2026-12-14|gym', blockKey: 'gym', category: 'gym', text: 'Foam roll' });
    const el = mount(gymTime);
    await flush();
    const items = list(el).items;
    expect(items[items.length - 1]).toEqual({ id: 'task:i1', text: 'Foam roll' });
    expect(list(el).checked).not.toContain('task:i1');
    list(el).dispatchEvent(new CustomEvent('toggle', { detail: { id: 'task:i1' } }));
    await flush();
    expect(list(el).checked).toContain('task:i1');
    expect((await getStore().listBlockItems('2026-12-14'))[0].done).toBe(true);
    expect(await getStore().listBlockChecks('2026-12-14')).toEqual([]); // not stored as a timetable tick
  });

  const withWarmup = {
    ...schedule,
    blocks: schedule.blocks.map((b) => (b.key === 'gym' ? { ...b, objectives: [{ id: 'o1', text: 'Warm-up' }] } : b))
  };
  const extra = { updatedAt: 1, deleted: false, kind: 'task', done: false, scope: 'day', scopeKey: '2026-12-14', category: 'study', text: 'Call bank' };

});

describe('earlier today, with details, remarks and files (RT-83)', () => {
  const gymTime = new Date(2026, 11, 14, 9, 30); // Gym runs 8:30–10:30; Wake up, Banana and Leave are over
  const head = (el) => $(el, '.earlier-head');
  const row = (el, title) => [...el.shadowRoot.querySelectorAll('.e-item')].find((i) => i.querySelector('.e-title').textContent === title);
  const click = async (node) => { node.click(); await flush(); };
  const file = { id: 'f1', name: 'form.png', type: 'image/png', size: 2048, addedAt: 1 };

  beforeEach(() => forgetStreakCache(getStore()));

  it('has nothing before the first block is over', async () => {
    const el = mount(new Date(2026, 11, 14, 8, 5));
    await flush();
    expect($(el, '.earlier')).toBeNull();
  });

  it('folds the blocks that are over, latest first, without the running one', async () => {
    await getStore().setBlockStatus('2026-12-14', 'wake', 'done');
    await getStore().setBlockStatus('2026-12-14', 'ready', 'skipped');
    const el = mount(gymTime);
    await flush();
    expect(text(el, '.earlier-title')).toBe('Earlier today');
    expect(text(el, '.earlier-sum')).toBe('3 blocks · 1 done');
    expect(text(el, '.open-pill')).toBe('1 open'); // skipped counts as marked (RT-112)
    expect(head(el).getAttribute('aria-expanded')).toBe('false');
    expect($(el, '.earlier-list')).toBeNull();
    await click(head(el));
    expect(head(el).getAttribute('aria-expanded')).toBe('true');
    expect(all(el, '.e-title')).toEqual(['Leave for gym', 'Banana, washroom, get ready', 'Wake up']);
    expect(all(el, '.e-chip')).toEqual(['Not marked', 'Skipped', 'Done ✓']);
    expect(row(el, 'Wake up').querySelector('.e-row').getAttribute('aria-label')).toBe('Wake up, 8:00 AM–8:10 AM, done');
    await click(row(el, 'Banana, washroom, get ready').querySelector('.e-row'));
    const skipped = row(el, 'Banana, washroom, get ready');
    expect(skipped.querySelector('.e-done')).toBeNull();
    expect(skipped.querySelector('app-block-note')).toBeNull(); // no remark or files on a skipped block
    await click(head(el));
    expect($(el, '.earlier-list')).toBeNull();
  });

  it('opens a block to its tasks, and marks a missed one done, late', async () => {
    await getStore().saveItem({ id: 'i1', updatedAt: 1, deleted: false, kind: 'task', done: true, scope: 'block',
      scopeKey: '2026-12-14|leave', date: '2026-12-14', blockKey: 'leave', category: 'routine', text: 'Pack bottle' });
    const el = mount(gymTime);
    await flush();
    await click(head(el));
    expect(row(el, 'Leave for gym').querySelector('.e-meta').textContent).toBe('8:20 AM–8:30 AM · 1 of 1 tasks');
    expect(row(el, 'Leave for gym').querySelector('.e-details')).toBeNull();
    await click(row(el, 'Leave for gym').querySelector('.e-row'));
    expect(row(el, 'Leave for gym').querySelector('.e-row').getAttribute('aria-expanded')).toBe('true');
    expect([...row(el, 'Leave for gym').querySelectorAll('.e-task')].map((t) => t.textContent)).toEqual(['✓Pack bottle']);
    expect(row(el, 'Leave for gym').querySelector('app-block-note')).toBeNull();
    await click(row(el, 'Leave for gym').querySelector('.e-done'));
    expect(await getStore().listBlockLogs('2026-12-14', '2026-12-14')).toMatchObject([{ blockKey: 'leave', status: 'done' }]);
    await flush();
    expect(row(el, 'Leave for gym').querySelector('.e-chip').textContent).toBe('Done ✓');
    expect(row(el, 'Leave for gym').querySelector('.e-done')).toBeNull();
    // Done: no upload buttons, only Undo (RT-107).
    expect(row(el, 'Leave for gym').querySelector('.e-photo')).toBeNull();
    expect(row(el, 'Leave for gym').querySelector('app-block-note')).toBeNull();
    expect(row(el, 'Leave for gym').querySelector('.e-undo')).not.toBeNull();
    expect(text(el, '.sr-only[role="status"]')).toBe('Leave for gym marked done');
  });

  it('shows a done block’s remark and files without editing, and Undo puts it back (RT-107)', async () => {
    await getStore().setBlockStatus('2026-12-14', 'wake', 'done');
    const [log] = await getStore().listBlockLogs('2026-12-14', '2026-12-14');
    await getStore().saveBlockLog({ ...log, remark: 'Slept well', attachments: [file], updatedAt: Date.now() });
    const el = mount(gymTime);
    await flush();
    await click(head(el));
    expect(row(el, 'Wake up').querySelector('.e-meta').textContent).toBe('8:00 AM–8:10 AM · remark · 1 file');
    await click(row(el, 'Wake up').querySelector('.e-row'));
    const note = row(el, 'Wake up').querySelector('app-block-note');
    expect(note.editable).toBeFalsy();
    expect(row(el, 'Wake up').querySelector('.e-photo')).toBeNull();
    await click(row(el, 'Wake up').querySelector('.e-undo'));
    await flush();
    expect(row(el, 'Wake up').querySelector('.e-chip').textContent).toBe('Not marked');
    expect(row(el, 'Wake up').querySelector('.e-photo')).not.toBeNull();
    expect(text(el, '.sr-only[role="status"]')).toBe('Wake up back to not marked');
  });

  it('marks a missed block done with a photo or document as proof (RT-107)', async () => {
    const files = require('data/files');
    const saved = { id: 'p1', name: 'walk.jpg', type: 'image/jpeg', size: 1000, addedAt: 2 };
    const spy = jest.spyOn(files, 'saveFile').mockResolvedValue(saved);
    const el = mount(gymTime);
    await flush();
    await click(head(el));
    await click(row(el, 'Wake up').querySelector('.e-row'));
    const r = row(el, 'Wake up');
    expect(r.querySelector('.e-photo').getAttribute('accept')).toBe('image/*');
    expect(r.querySelector('.e-doc').getAttribute('accept')).not.toContain('image/*');
    const input = r.querySelector('.e-photo');
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'walk.jpg', { type: 'image/jpeg' })], configurable: true });
    input.dispatchEvent(new CustomEvent('change'));
    for (let i = 0; i < 5; i++) await flush();
    expect((await getStore().listBlockLogs('2026-12-14', '2026-12-14'))[0]).toMatchObject({ blockKey: 'wake', status: 'done', attachments: [saved] });
    expect(row(el, 'Wake up').querySelector('.e-chip').textContent).toBe('Done ✓');
    expect(text(el, '.sr-only[role="status"]')).toBe('Wake up marked done with a file');
    spy.mockRestore();
  });

  it('lets Coming up fold away; it starts open (RT-107)', async () => {
    const el = mount(gymTime);
    await flush();
    const upHead = $(el, '.up-head');
    expect(upHead.getAttribute('aria-expanded')).toBe('true');
    expect(all(el, '.up .label')).toEqual(['Up next', 'After that']);
    upHead.click();
    await flush();
    expect(upHead.getAttribute('aria-expanded')).toBe('false');
    expect(all(el, '.up .label')).toEqual([]);
  });

  it('sits above the Now card, folded (RT-107)', async () => {
    const el = mount(gymTime);
    await flush();
    expect($(el, '.earlier').compareDocumentPosition($(el, '.now')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(head(el).getAttribute('aria-expanded')).toBe('false');
  });

  it('says so when marking done fails, and shows the block as it was', async () => {
    const el = mount(gymTime);
    await flush();
    await click(head(el));
    await click(row(el, 'Wake up').querySelector('.e-row'));
    jest.spyOn(getStore(), 'setBlockStatus').mockRejectedValueOnce(new Error('offline'));
    await click(row(el, 'Wake up').querySelector('.e-done'));
    await flush();
    expect(row(el, 'Wake up').querySelector('.e-chip').textContent).toBe('Not marked');
  });
});

describe('meetings on Today (RT-35)', () => {
  it('lists today’s meetings with Join links and clashes, and nothing when there are none', async () => {
    const empty = mount(new Date(2026, 11, 14, 9, 0));
    await flush();
    expect($(empty, '.meetings')).toBeNull();
    document.body.removeChild(empty);

    await getStore().saveMeeting({ id: 'm1', updatedAt: 1, deleted: false, source: 'phone', calendarId: 'c', eventId: 'e',
      date: '2026-12-14', start: '09:30', end: '10:00', allDay: false, title: 'Stand-up', joinUrl: 'https://meet.google.com/a-b-c' });
    await getStore().saveMeeting({ id: 'm2', updatedAt: 1, deleted: false, source: 'phone', calendarId: 'c', eventId: 'f',
      date: '2026-12-15', start: '09:30', end: '10:00', allDay: false, title: 'Tomorrow', joinUrl: '' });
    const el = mount(new Date(2026, 11, 14, 9, 0));
    await flush();
    expect(all(el, '.m-title')).toEqual(['Stand-up']);
    expect(text(el, '.m-time')).toBe('9:30 AM–10:00 AM');
    expect(text(el, '.meetings h2')).toBe('Meetings today');
    expect(text(el, '.m-avatar')).toBe('SU'); // initials, as on the design (RT-112)
    expect($(el, '.m-avatar').getAttribute('aria-hidden')).toBe('true');
    expect(text(el, '.m-clash')).toBe('Clashes with Gym');
    expect($(el, '.m-join').getAttribute('href')).toBe('https://meet.google.com/a-b-c');
  });

  it('never puts a meeting inside a block, and lets one meeting be hidden (RT-58, RT-120)', async () => {
    const sched = ensureBlockIds({ ...SEED, blocks: SEED.blocks.map((b) => (b.key === 'gym' ? { ...b, takesMeetings: true } : b)) });
    await getStore().saveMeeting({ id: 'm1', updatedAt: 1, deleted: false, source: 'phone', calendarId: 'c', eventId: 'e',
      date: '2026-12-14', start: '09:30', end: '10:00', allDay: false, title: 'Coach call', joinUrl: 'https://meet.google.com/a-b-c' });
    const el = createElement('app-today', { is: Today });
    el.schedule = sched;
    el.now = new Date(2026, 11, 14, 9, 0);
    document.body.appendChild(el);
    await flush();
    expect($(el, '.block-meetings')).toBeNull();
    expect(all(el, '.meet .m-title')).toEqual(['Coach call']);
    expect(text(el, '.m-clash')).toMatch(/^Clashes with /);
    expect(all(el, '.m-place option')).toEqual(['Show', 'Hide']);
    const select = $(el, '.m-place');
    select.value = 'hidden';
    select.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect(all(el, '.meet .m-title')).toEqual([]);
    expect(text(el, '.show-hidden')).toBe('Show 1 hidden meeting');
    $(el, '.show-hidden').click();
    await flush();
    expect(all(el, '.meet .m-title')).toEqual(['Coach call']);
  });
});

describe('check-ins (RT-69)', () => {
  it('shows the evening check-in and opens the chat with its question, changing nothing', async () => {
    await getStore().saveSchedule({ ...schedule, effectiveFrom: '2026-12-01' });
    await getStore().saveSettings({ id: 's', updatedAt: 1, deleted: false, ai: { level: 'suggest' } });
    const el = mount(new Date(2026, 11, 14, 19, 30));
    await flush();
    await flush();
    expect(text(el, '.checkin .c-title')).toBe('How did today go?');
    const go = jest.fn();
    el.addEventListener('navigate', go);
    $(el, '.checkin .open-chat').click();
    expect(go.mock.calls[0][0].detail).toEqual({ screen: 'assistant', draft: expect.stringMatching(/^I missed /) });
    expect(await getStore().listBlockLogs('2026-12-14', '2026-12-14')).toEqual([]);
  });

  it('shows none while the assistant is off', async () => {
    const el = mount(new Date(2026, 11, 14, 19, 30));
    await flush();
    expect($(el, '.checkin')).toBeNull();
  });
});

describe('upcoming meetings (RT-102)', () => {
  it('folds the next 7 days of meetings under a count, even with none today', async () => {
    const meet = (id, date, start, title) => getStore().saveMeeting({ id, updatedAt: 1, deleted: false, source: 'phone', calendarId: 'c', eventId: id,
      date, start, end: '07:30', allDay: false, title, joinUrl: 'https://teams.microsoft.com/l/' + id });
    await meet('u1', '2026-12-16', '07:00', 'Team sync');
    await meet('u2', '2026-12-15', '07:00', 'Daily');
    await meet('u3', '2026-12-30', '07:00', 'Too far');
    const el = mount(new Date(2026, 11, 14, 9, 0));
    await flush();
    await flush();
    expect($(el, '.meetings')).toBeNull();
    expect(text(el, '.up-toggle')).toMatch(/^Upcoming meetings \(2\)/);
    expect($(el, '.up-day')).toBeNull();
    $(el, '.up-toggle').click();
    await flush();
    expect($(el, '.up-toggle').getAttribute('aria-expanded')).toBe('true');
    expect(all(el, '.up-date')).toEqual(['Tue, 15 Dec', 'Wed, 16 Dec']);
    expect(all(el, '.up-day .m-title')).toEqual(['Daily', 'Team sync']);
    expect($(el, '.up-day .m-join').getAttribute('href')).toBe('https://teams.microsoft.com/l/u2');
  });

  it('shows nothing when no meetings are coming up', async () => {
    const el = mount(new Date(2026, 11, 14, 9, 0));
    await flush();
    expect($(el, '.up-meetings')).toBeNull();
  });
});

describe('initialsOf (RT-112)', () => {
  it('takes the first letters of two words, or two letters of one', () => {
    expect(initialsOf('Design review')).toBe('DR');
    expect(initialsOf('one-to-one with Priya')).toBe('OT');
    expect(initialsOf('Stand-up')).toBe('SU');
    expect(initialsOf('Sync')).toBe('SY');
    expect(initialsOf('')).toBe('?');
    expect(initialsOf(undefined)).toBe('?');
  });
});
