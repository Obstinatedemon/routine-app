import { LightningElement } from 'lwc';
import { allowExactReminders, allowFullScreenAlarms, enableReminders, reminderState } from 'data/reminders';
import { getStore } from 'data/store';

const COPY = {
  prompt: {
    title: 'Turn on reminders',
    text: 'Get a notification before each block and when it starts, even with the app closed.',
    action: 'Turn on'
  },
  inexact: {
    title: 'Reminders may come late',
    text: 'Allow “Alarms & reminders” for Routine so they arrive on the minute.',
    action: 'Open settings'
  },
  fullscreen: {
    title: 'Alarms can’t fill the screen',
    text: 'Allow “Full screen notifications” for Routine so block alarms show on the lock screen. They ring either way.',
    action: 'Open settings'
  },
  denied: {
    title: 'Reminders are off',
    text: 'Notifications for Routine are blocked. Allow them in Android settings, under Apps › Routine › Notifications.',
    action: ''
  }
};

/**
 * Asks for reminder permissions on Today, only when something is missing, and
 * only when the user taps. Fires `change` with the new state after a change.
 */
export default class ReminderCard extends LightningElement {
  /** 'unsupported' | 'prompt' | 'denied' | 'inexact' | 'on', or '' while checking. */
  state = '';
  hidden = false;
  busy = false;

  // A permission changed in Android settings only shows when the app is back in front.
  onVisible = async () => {
    if (document.visibilityState !== 'visible' || !this.state) return;
    const before = this.state;
    await this.refresh();
    if (this.state !== before) this.dispatchEvent(new CustomEvent('change', { detail: { state: this.state } }));
  };

  connectedCallback() {
    this.refresh();
    document.addEventListener('visibilitychange', this.onVisible);
  }

  disconnectedCallback() {
    document.removeEventListener('visibilitychange', this.onVisible);
  }

  async refresh() {
    this.state = await reminderState(getStore());
  }

  get copy() {
    return this.hidden ? null : COPY[this.state] || null;
  }

  async handleAction() {
    if (this.busy) return;
    this.busy = true;
    try {
      const store = getStore();
      const act = { inexact: allowExactReminders, fullscreen: allowFullScreenAlarms }[this.state] || enableReminders;
      this.state = await act(store);
      this.dispatchEvent(new CustomEvent('change', { detail: { state: this.state } }));
    } finally {
      this.busy = false;
    }
  }

  handleLater() {
    this.hidden = true;
  }
}
