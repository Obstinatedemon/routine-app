import { LightningElement } from 'lwc';
import { getStore } from 'data/store';
import { DAY_STARTS, DEFAULT_DAY_START, DEFAULT_QUIET_HOURS, DEFAULT_WEEK_START, WEEK, fmtClock, newRecord, toMin } from 'data/model';
import { MAX_CLOCKS, cityOf, clockInfo, homeZone, searchCities } from 'data/clocks';
import { DEFAULT_STREAK_THRESHOLD, STREAK_THRESHOLDS } from 'data/streaks';

/**
 * Settings: quiet hours for reminders (RT-24) and when a day counts as complete
 * for streaks (RT-15), saved through the store so they reach every device. The
 * shell plans reminders again, and Today counts streaks again, when they change.
 * Fires `close` for the back button.
 */
export default class Settings extends LightningElement {
  /** @type {import('data/model').Settings | null} */
  settings = null;
  error = '';
  /** What the owner typed in the city search. */
  cityQuery = '';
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

  /** @param {Partial<import('data/model').Settings>} patch */
  save(patch) {
    const base = this.settings || /** @type {import('data/model').Settings} */ (newRecord({}));
    this.settings = { ...base, ...patch };
    getStore().saveSettings(this.settings);
  }

  handleQuiet() {
    this.save({ quietHours: { ...this.quiet, on: !this.quiet.on } });
  }

  get thresholdOptions() {
    const current = (this.settings && this.settings.streakThreshold) || DEFAULT_STREAK_THRESHOLD;
    return STREAK_THRESHOLDS.map((p) => ({ value: String(p), label: `${p}% of its blocks done`, selected: p === current }));
  }

  handleThreshold(event) {
    this.save({ streakThreshold: Number(event.target.value) });
  }

  handleTime(event) {
    const { name, value } = event.target;
    if (!value) return; // a cleared field keeps the last time
    this.save({ quietHours: { ...this.quiet, [name]: value } });
  }

  get weekStartOptions() {
    const current = this.settings && this.settings.weekStart != null ? this.settings.weekStart : DEFAULT_WEEK_START;
    return WEEK.map((w) => ({ value: String(w.day), label: w.long, selected: w.day === current }));
  }

  get dayStartOptions() {
    const current = (this.settings && this.settings.dayStart) || DEFAULT_DAY_START;
    return DAY_STARTS.map((t) => ({ value: t, label: t === '00:00' ? 'Midnight' : fmtClock(toMin(t)), selected: t === current }));
  }

  handleDayStart(event) {
    this.save({ dayStart: event.target.value });
  }

  handleWeekStart(event) {
    this.save({ weekStart: Number(event.target.value) });
  }

  get clocks() {
    return (this.settings && this.settings.clocks) || [];
  }

  get clockRows() {
    const now = new Date();
    return this.clocks.map((tz) => {
      const c = clockInfo(tz, now);
      return { tz, city: c.city, line: `${c.time} · ${c.rel}`, removeLabel: `Remove ${c.city}` };
    });
  }

  get hasClocks() {
    return this.clocks.length > 0;
  }

  get canAddClock() {
    return this.clocks.length < MAX_CLOCKS;
  }

  get clockLimitText() {
    return `Up to ${MAX_CLOCKS} clocks. Remove one to add another.`;
  }

  get homeText() {
    return `Your phone's time zone: ${cityOf(homeZone())}`;
  }

  get cityResults() {
    if (!this.cityQuery.trim()) return [];
    return searchCities(this.cityQuery, this.clocks).slice(0, 6)
      .map((c) => ({ tz: c.tz, city: c.city, addLabel: `Add ${c.city}` }));
  }

  get noCities() {
    return this.cityQuery.trim() !== '' && this.cityResults.length === 0;
  }

  handleCityQuery(event) {
    this.cityQuery = event.target.value;
  }

  handleAddClock(event) {
    const tz = event.currentTarget.dataset.tz;
    if (!this.canAddClock || this.clocks.includes(tz)) return;
    this.save({ clocks: [...this.clocks, tz] });
    this.cityQuery = '';
  }

  handleRemoveClock(event) {
    const tz = event.currentTarget.dataset.tz;
    this.save({ clocks: this.clocks.filter((c) => c !== tz) });
  }

  handleBack() {
    this.dispatchEvent(new CustomEvent('close'));
  }
}
