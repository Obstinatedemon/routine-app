import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import { blocksForDate, categoryInfo, dateKey, fmtClock, fmtMinutes, objectiveSummary } from 'data/model';

const CHIP = { done: 'Done ✓', skipped: 'Skipped' };

/**
 * Every block of today with its status (FR-06), as on the DaySwap screen
 * without swiping: time on the left, a row tinted by category, and a chip for
 * Done, Skipped or Now. A category filter narrows the list. Fires `close`.
 */
export default class DayList extends LightningElement {
  /** The timetable version in effect today. */
  @api schedule;

  _now = new Date();
  /** Today's marks: block key -> 'done' | 'skipped'. */
  statusByKey = {};
  checksByKey = {};
  remarkByKey = {};
  loadedFor = '';
  /** 'all' or a category key. */
  filter = 'all';
  connected = false;
  unsubscribe;

  /** The current time, updated by the shell every second. */
  @api
  get now() {
    return this._now;
  }
  set now(value) {
    this._now = value;
    if (this.connected && dateKey(value) !== this.loadedFor) this.loadMarks();
  }

  connectedCallback() {
    this.connected = true;
    const store = getStore();
    const offs = [store.subscribe('blockLogs', () => this.loadMarks()), store.subscribe('blockChecks', () => this.loadMarks())];
    this.unsubscribe = () => offs.forEach((off) => off());
    this.loadMarks();
  }

  disconnectedCallback() {
    this.connected = false;
    if (this.unsubscribe) this.unsubscribe();
  }

  async loadMarks() {
    const date = dateKey(this._now);
    this.loadedFor = date;
    const [logs, checks] = await Promise.all([getStore().listBlockLogs(date, date), getStore().listBlockChecks(date)]);
    if (date !== this.loadedFor) return;
    this.statusByKey = Object.fromEntries(logs.map((l) => [l.blockKey, l.status]));
    this.remarkByKey = Object.fromEntries(logs.filter((l) => l.remark).map((l) => [l.blockKey, l.remark]));
    this.checksByKey = Object.fromEntries(checks.map((c) => [c.blockKey, c.checked]));
  }

  get blocks() {
    return this.schedule ? blocksForDate(this.schedule, this._now) : [];
  }

  /** Only the categories that appear today, in the order they first appear. */
  get filterOptions() {
    const seen = [...new Set(this.blocks.map((b) => b.category))];
    return [{ value: 'all', label: 'All categories', selected: this.filter === 'all' }].concat(
      seen.map((c) => ({ value: c, label: categoryInfo(c).label, selected: this.filter === c }))
    );
  }

  get rows() {
    const min = this._now.getHours() * 60 + this._now.getMinutes();
    return this.blocks
      .filter((b) => this.filter === 'all' || b.category === this.filter)
      .map((b) => {
        const { label, color, tint } = categoryInfo(b.category);
        const status = this.statusByKey[b.key];
        const isNow = b.startMin <= min && min < b.endMin;
        const length = b.endMin - b.startMin;
        const chip = CHIP[status] || (isNow ? 'Now' : '');
        const cls = ['row', status ? `is-${status}` : '', isNow ? 'is-now' : ''].filter(Boolean).join(' ');
        return {
          id: b.id || b.key,
          time: fmtClock(b.startMin),
          title: b.title,
          meta: [b.range, length > 0 ? fmtMinutes(length) : '', label, b.optional ? 'optional' : '',
            objectiveSummary(b.objectives, this.checksByKey[b.key] || [])]
            .filter(Boolean).join(' · '),
          remark: this.remarkByKey[b.key] ? `Remark: ${this.remarkByKey[b.key]}` : '',
          chip,
          cls,
          style: `--tint: ${tint}; --dot: ${color}`,
          // Screen readers get the status in words with the title.
          srStatus: chip ? `, ${chip === 'Done ✓' ? 'done' : chip.toLowerCase()}` : ''
        };
      });
  }

  get isEmpty() {
    return this.rows.length === 0;
  }

  get emptyText() {
    return this.filter === 'all'
      ? 'No blocks today.'
      : `No ${categoryInfo(this.filter).label.toLowerCase()} blocks today.`;
  }

  handleFilter(event) {
    this.filter = event.target.value;
  }

  handleBack() {
    this.dispatchEvent(new CustomEvent('close'));
  }
}
