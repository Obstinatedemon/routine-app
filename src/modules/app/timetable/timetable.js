import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import { WEEK, DEFAULT_WEEK_START, dayOf, weekOrder, applyChange, blocksForDay, dateRangeLabel, fmtDayDate } from 'data/model';

/**
 * The timetable editor: pick a weekday, see its blocks in time order, and add,
 * edit or delete blocks. Each change starts on a date the user picks (today by
 * default), so earlier days never change. A change already planned for a later
 * date can be viewed and edited too. Fires `close` when the user goes back.
 */
export default class Timetable extends LightningElement {
  /** The version in effect today. The parent keeps it current. */
  @api schedule;
  /** dateKey() of today: edits take effect from this date. */
  @api today;

  selectedDay = dayOf(new Date()).getDay();
  /** Every version, to find a change planned after today. */
  versions = [];
  /** Showing the next planned change instead of today's timetable. */
  viewingNext = false;
  /** The first day chip (RT-57). */
  weekStart = DEFAULT_WEEK_START;
  unsubscribe;

  connectedCallback() {
    const store = getStore();
    const offs = [
      store.subscribe('scheduleVersions', () => this.loadVersions()),
      store.subscribe('settings', () => this.loadWeekStart())
    ];
    this.unsubscribe = () => offs.forEach((off) => off());
    this.loadVersions();
    this.loadWeekStart();
  }

  async loadWeekStart() {
    try {
      const settings = await getStore().getSettings();
      this.weekStart = settings && settings.weekStart != null ? settings.weekStart : DEFAULT_WEEK_START;
    } catch (e) {
      console.error('Week start', e);
    }
  }

  disconnectedCallback() {
    if (this.unsubscribe) this.unsubscribe();
  }

  async loadVersions() {
    this.versions = await getStore().listSchedules();
  }

  /** The next version that starts after today, if any. */
  get nextVersion() {
    return this.versions.find((v) => v.effectiveFrom > this.today) || null;
  }

  /** The timetable on screen: today's, or the planned change's. */
  get shown() {
    return this.viewingNext && this.nextVersion ? this.nextVersion : this.schedule;
  }

  /** The date a change made on this screen starts on, unless the user picks another. */
  get applyFrom() {
    return this.viewingNext && this.nextVersion ? this.nextVersion.effectiveFrom : this.today;
  }

  get planned() {
    const next = this.nextVersion;
    if (!next) return null;
    const when = fmtDayDate(next.effectiveFrom);
    return this.viewingNext
      ? { text: `Showing the timetable from ${when}.`, action: 'Back to today' }
      : { text: `A change starts on ${when}.`, action: 'View' };
  }

  handleTogglePlanned() {
    this.viewingNext = !this.viewingNext;
    this.message = '';
  }
  /** The block open in the form, or null for the list. */
  editing = null;
  saving = false;

  /** Back (RT-76): closes the block editor, or the next version's view. Returns whether it did. */
  @api back() {
    if (this.editing) {
      this.editing = null;
      return true;
    }
    if (this.viewingNext) {
      this.viewingNext = false;
      return true;
    }
    return false;
  }
  message = '';

  get days() {
    return weekOrder(this.weekStart).map((w) => {
      const on = w.day === this.selectedDay;
      return { ...w, pressed: String(on), cls: on ? 'chip on' : 'chip' };
    });
  }

  get selectedLabel() {
    return WEEK.find((w) => w.day === this.selectedDay).long;
  }

  get blocks() {
    if (!this.shown) return [];
    return blocksForDay(this.shown.blocks, this.selectedDay).map((b) => ({
      ...b,
      meta: [b.range, b.category, b.optional ? 'optional' : null, dateRangeLabel(b, this.today)]
        .filter(Boolean).join(' · ')
    }));
  }

  get isEmpty() {
    return this.blocks.length === 0;
  }

  get allBlocks() {
    return this.shown ? this.shown.blocks : [];
  }

  handleDay(event) {
    this.selectedDay = Number(event.currentTarget.dataset.day);
    this.message = '';
  }

  handleAdd() {
    this.message = '';
    this.editing = {
      title: '', start: '', end: null, days: [this.selectedDay],
      category: 'routine', optional: false, detail: '', startDate: this.applyFrom
    };
  }

  handleOpen(event) {
    this.message = '';
    const id = event.currentTarget.dataset.id;
    this.editing = this.shown.blocks.find((b) => b.id === id) || null;
  }

  handleCancel() {
    this.editing = null;
  }

  handleBack() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  async handleSave(event) {
    const { applyFrom, ...block } = event.detail;
    await this.save(applyFrom, { type: 'upsert', block }, `Saved “${block.title}”`);
  }

  async handleDelete(event) {
    const { id, applyFrom } = event.detail;
    const block = this.shown.blocks.find((b) => b.id === id);
    await this.save(applyFrom, { type: 'remove', id }, `Deleted “${block ? block.title : 'block'}”`);
  }

  /**
   * Save one change from a date, with every version it touches.
   * @param {string} from
   * @param {Parameters<typeof applyChange>[2]} change
   * @param {string} done
   */
  async save(from, change, done) {
    if (this.saving) return;
    this.saving = true;
    try {
      const store = getStore();
      const versions = await store.listSchedules();
      for (const v of applyChange(versions, from, change)) await store.saveSchedule(v);
      this.editing = null;
      this.message = from === this.today ? `${done}.` : `${done}, from ${fmtDayDate(from)}.`;
      await this.loadVersions();
    } catch (e) {
      this.message = 'Could not save. Try again.';
    } finally {
      this.saving = false;
    }
  }
}
