import { LightningElement } from 'lwc';
import { getStore } from 'data/store';
import { DEFAULT_QUIET_HOURS, fmtClock, newRecord, toMin } from 'data/model';

/**
 * Settings (RT-24): quiet hours for reminders, saved through the store so they
 * reach every device. The shell plans reminders again when they change.
 * Fires `close` for the back button.
 */
export default class Settings extends LightningElement {
  /** @type {import('data/model').Settings | null} */
  settings = null;
  error = '';
  unsubscribe;

  connectedCallback() {
    this.load();
    // Another device, or this screen, saved: show the stored values.
    this.unsubscribe = getStore().subscribe('settings', () => this.load());
  }

  disconnectedCallback() {
    if (this.unsubscribe) this.unsubscribe();
  }

  async load() {
    try {
      this.settings = await getStore().getSettings();
      this.error = '';
    } catch (e) {
      console.error('Settings', e);
      this.error = 'Couldn’t load your settings. Check your connection and try again.';
    }
  }

  get quiet() {
    return { ...DEFAULT_QUIET_HOURS, ...(this.settings && this.settings.quietHours) };
  }

  get quietChecked() {
    return String(this.quiet.on);
  }

  get quietSummary() {
    const { from, to } = this.quiet;
    if (from === to) return 'Pick two different times, or no hours are quiet.';
    return `No reminders from ${fmtClock(toMin(from))} to ${fmtClock(toMin(to))}.`;
  }

  /** @param {import('data/model').QuietHours} quietHours */
  save(quietHours) {
    const base = this.settings || /** @type {import('data/model').Settings} */ (newRecord({}));
    this.settings = { ...base, quietHours };
    getStore().saveSettings(this.settings);
  }

  handleQuiet() {
    this.save({ ...this.quiet, on: !this.quiet.on });
  }

  handleTime(event) {
    const { name, value } = event.target;
    if (!value) return; // a cleared field keeps the last time
    this.save({ ...this.quiet, [name]: value });
  }

  handleBack() {
    this.dispatchEvent(new CustomEvent('close'));
  }
}
