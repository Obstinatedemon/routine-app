import { createElement } from 'lwc';
import ReminderCard from 'app/reminderCard';
import { allowExactReminders, allowFullScreenAlarms, enableReminders, reminderState } from 'data/reminders';
import { getStore } from 'data/store';

jest.mock('data/reminders', () => ({
  reminderState: jest.fn(),
  enableReminders: jest.fn(),
  allowExactReminders: jest.fn(),
  allowFullScreenAlarms: jest.fn()
}));

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);

async function mount(state) {
  reminderState.mockResolvedValue(state);
  const el = createElement('app-reminder-card', { is: ReminderCard });
  document.body.appendChild(el);
  await flush();
  return el;
}

beforeEach(() => jest.clearAllMocks());
afterEach(() => document.body.replaceChildren());

describe('app-reminder-card', () => {
  it('shows nothing on the web or when reminders are on', async () => {
    expect($(await mount('unsupported'), '.card')).toBeNull();
    expect($(await mount('on'), '.card')).toBeNull();
  });

  it('asks only on a tap, then tells the app', async () => {
    const el = await mount('prompt');
    expect($(el, 'h2').textContent).toBe('Turn on reminders');
    expect(enableReminders).not.toHaveBeenCalled();
    enableReminders.mockResolvedValue('on');
    const onChange = jest.fn();
    el.addEventListener('change', onChange);
    $(el, '.primary').click();
    await flush();
    expect(enableReminders).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].detail).toEqual({ state: 'on' });
    expect($(el, '.card')).toBeNull();
  });

  it('offers the exact-timing setting when reminders may be late', async () => {
    const el = await mount('inexact');
    expect($(el, 'h2').textContent).toBe('Reminders may come late');
    expect($(el, '.primary').textContent).toBe('Open settings');
    allowExactReminders.mockResolvedValue('on');
    $(el, '.primary').click();
    await flush();
    expect(allowExactReminders).toHaveBeenCalledTimes(1);
    expect(enableReminders).not.toHaveBeenCalled();
  });

  it('explains where to allow blocked notifications, with no button that can’t help', async () => {
    const el = await mount('denied');
    expect($(el, 'h2').textContent).toBe('Reminders are off');
    expect($(el, 'p').textContent).toContain('Apps › Routine › Notifications');
    expect($(el, '.primary')).toBeNull();
  });

  it('asks for full-screen alarms when a block rings as one, checking against the store', async () => {
    const el = await mount('fullscreen');
    expect(reminderState).toHaveBeenCalledWith(getStore());
    expect($(el, 'h2').textContent).toBe('Alarms can’t fill the screen');
    allowFullScreenAlarms.mockResolvedValue('on');
    $(el, '.primary').click();
    await flush();
    expect(allowFullScreenAlarms).toHaveBeenCalledWith(getStore());
    expect(enableReminders).not.toHaveBeenCalled();
    expect($(el, '.card')).toBeNull();
  });

  it('hides for now on Not now', async () => {
    const el = await mount('prompt');
    $(el, '.secondary').click();
    await flush();
    expect($(el, '.card')).toBeNull();
  });

  it('checks again when the app is back from Android settings, and tells the app', async () => {
    const el = await mount('inexact');
    const onChange = jest.fn();
    el.addEventListener('change', onChange);
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(onChange).not.toHaveBeenCalled(); // nothing changed yet
    reminderState.mockResolvedValue('on');
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(onChange.mock.calls[0][0].detail).toEqual({ state: 'on' });
    expect($(el, '.card')).toBeNull();
  });
});
