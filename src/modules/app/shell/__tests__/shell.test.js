import { createElement } from 'lwc';
import Shell from 'app/shell';
import { getStore } from 'data/store';
import { editedVersion, upsertBlock } from 'data/model';

// Store calls and LWC re-renders all settle as microtasks.
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
// The block running now, inside app-today.
const nowTitle = (el) => $(el, 'app-today').shadowRoot.querySelector('.now .title').textContent;

beforeEach(() => {
  localStorage.clear();
  // Monday 14 Dec 2026, 9:00 AM: the gym block is on.
  jest.useFakeTimers({ now: new Date(2026, 11, 14, 9, 0) });
});

afterEach(() => {
  jest.useRealTimers();
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

async function mount() {
  const el = createElement('app-shell', { is: Shell });
  document.body.appendChild(el);
  await flush();
  return el;
}

describe('app-shell', () => {
  it('shows the stored timetable in Today, seeding it on first run', async () => {
    const el = await mount();
    expect(nowTitle(el)).toBe('Gym');
    expect(await getStore().getSchedule('2026-12-14')).not.toBeNull();
  });

  it('shows a saved timetable change in Today straight away', async () => {
    const el = await mount();
    const store = getStore();
    const v = await store.getSchedule('2026-12-14');
    const gym = v.blocks.find((b) => b.key === 'gym');
    await store.saveSchedule(editedVersion(v, upsertBlock(v.blocks, { ...gym, title: 'Weights' }), '2026-12-14'));
    await flush();
    expect(nowTitle(el)).toBe('Weights');
  });

  it('opens the timetable from Today and goes back', async () => {
    const el = await mount();
    $(el, '.edit').click();
    await flush();
    expect($(el, 'h1').textContent).toBe('Timetable');
    expect($(el, 'app-timetable')).not.toBeNull();
    expect($(el, '.edit')).toBeNull();

    $(el, 'app-timetable').dispatchEvent(new CustomEvent('close'));
    await flush();
    expect($(el, 'h1').textContent).toBe('Today');
    expect($(el, 'app-timetable')).toBeNull();
  });
});
