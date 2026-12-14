import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import { dateKey, fmtDayDate, DEFAULT_WEEK_START, weekOrder } from 'data/model';
import { loadOwnDayScores, loadOwnStreaks } from 'data/streaks';

/**
 * History (RT-16, FR-10): the day streak and a 5-week heatmap, shaded by the
 * share of each day's required blocks done. Fires `openday` with { date } and
 * `close`.
 */
export default class History extends LightningElement {
  /** The current time, from the shell. */
  @api now = new Date();

  /** @type {import('data/streaks').DayScore[]} */
  days = [];
  dayStreak = 0;
  /** The first day of the week, for the column heads (RT-57). */
  weekStart = DEFAULT_WEEK_START;
  error = '';
  unsubscribe;
  loadedFor = '';

  connectedCallback() {
    const store = getStore();
    const offs = [store.subscribe('blockLogs', () => this.load()), store.subscribe('settings', () => this.load())];
    this.unsubscribe = () => offs.forEach((off) => off());
    this.load();
  }

  disconnectedCallback() {
    if (this.unsubscribe) this.unsubscribe();
  }

  renderedCallback() {
    // Past midnight while open: the grid moves on a day.
    if (this.loadedFor && dateKey(this.now) !== this.loadedFor) this.load();
  }

  async load() {
    const now = this.now;
    this.loadedFor = dateKey(now);
    try {
      const store = getStore();
      const [days, streaks, settings] = await Promise.all([loadOwnDayScores(store, now), loadOwnStreaks(store, now), store.getSettings()]);
      this.days = days;
      this.weekStart = settings && typeof settings.weekStart === 'number' ? settings.weekStart : DEFAULT_WEEK_START;
      this.dayStreak = streaks.day;
      this.error = '';
    } catch (e) {
      console.error('History', e);
      this.error = 'Couldn’t load your history. Check your connection and try again.';
    }
  }

  /** Column heads from the owner's first day of the week (RT-57). */
  get weekdays() {
    return weekOrder(this.weekStart).map((w) => ({ key: w.day, letter: w.short[0] }));
  }

  get streakText() {
    return this.dayStreak > 0 ? `${this.dayStreak}-day streak` : 'No day streak yet';
  }

  /** Days so far that had blocks to count, and how many were complete. */
  get completeText() {
    const counted = this.days.filter((d) => !d.future && d.required > 0);
    const complete = counted.filter((d) => d.complete).length;
    return `${complete} of ${counted.length} days complete`;
  }

  get cells() {
    const today = dateKey(this.now);
    return this.days.map((d) => {
      const level = d.future || !d.required ? '' : d.complete ? 'l3' : d.done === 0 ? 'l0' : d.done * 2 < d.required ? 'l1' : 'l2';
      const cls = ['cell', level || (d.future ? 'future' : 'none'), d.date === today ? 'today' : ''].filter(Boolean).join(' ');
      let label = fmtDayDate(d.date);
      if (d.future) label += ': still to come';
      else if (!d.required) label += ': no blocks to count';
      else label += `: ${d.done} of ${d.required} blocks done${d.complete ? ', complete' : ''}`;
      return { date: d.date, day: d.day, future: d.future, cls, label };
    });
  }

  handleDay(event) {
    this.dispatchEvent(new CustomEvent('openday', { detail: { date: event.currentTarget.dataset.date } }));
  }

  handleBack() {
    this.dispatchEvent(new CustomEvent('close'));
  }
}
