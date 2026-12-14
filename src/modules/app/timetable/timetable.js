import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import {
  WEEK, DEFAULT_WEEK_START, addDays, dayOf, weekOrder, applyChange, blocksForDay, dateRangeLabel, fmtDayDate, newTask
} from 'data/model';

/** A dateKey() as noon on that day. @param {string} key */
const noonOf = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};
const dayMonth = (key) => noonOf(key).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/**
 * The timetable editor: pick a week and a day, see its blocks in time order,
 * and add, edit or delete blocks. Each change starts on a date the user picks
 * (today, or the first day of a later week), so earlier days never change.
 * Any week can be shown (RT-85): each day shows the version in effect on its
 * date; a past week is view only. A task can be added to a block for one date.
 * Fires `close` when the user goes back.
 */
export default class Timetable extends LightningElement {
  /** The version in effect today. The parent keeps it current. */
  @api schedule;
  /** dateKey() of today: edits take effect from this date. */
  @api today;

  selectedDay = dayOf(new Date()).getDay();
  /** Every version, to find a change planned after today. */
  versions = [];
  /** Weeks away from this one (RT-85). */
  weekOffset = 0;
  /** Tasks added to blocks for the date on show, and the block whose add field is open. */
  dayItems = [];
  addingKey = '';
  /** The first day chip (RT-57). */
  weekStart = DEFAULT_WEEK_START;
  unsubscribe;

  connectedCallback() {
    const store = getStore();
    const offs = [
      store.subscribe('scheduleVersions', () => this.loadVersions()),
      store.subscribe('settings', () => this.loadWeekStart()),
      store.subscribe('items', () => this.loadDayItems())
    ];
    this.unsubscribe = () => offs.forEach((off) => off());
    this.loadVersions();
    this.loadWeekStart();
    this.loadDayItems();
  }

  async loadDayItems() {
    const date = this.selectedDate;
    try {
      const items = await getStore().listBlockItems(date);
      if (date === this.selectedDate) this.dayItems = items;
    } catch (e) {
      console.error('Block tasks', e);
    }
  }

  // ---- Weeks (RT-85) ----

  /** The first day of the week on show. */
  get weekStartKey() {
    const today = noonOf(this.today);
    const back = (today.getDay() - this.weekStart + 7) % 7;
    return addDays(this.today, this.weekOffset * 7 - back);
  }

  get weekEndKey() {
    return addDays(this.weekStartKey, 6);
  }

  /** The date of the chosen day in the week on show. */
  get selectedDate() {
    const i = weekOrder(this.weekStart).findIndex((w) => w.day === this.selectedDay);
    return addDays(this.weekStartKey, Math.max(0, i));
  }

  get selectedDateText() {
    return noonOf(this.selectedDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  get weekTitle() {
    const n = this.weekOffset;
    if (n === 0) return 'This week';
    if (n === 1) return 'Next week';
    if (n === -1) return 'Last week';
    return n > 0 ? `In ${n} weeks` : `${-n} weeks ago`;
  }

  get weekRange() {
    const [s, e] = [this.weekStartKey, this.weekEndKey];
    const sameMonth = s.slice(0, 7) === e.slice(0, 7);
    return sameMonth ? `${noonOf(s).getDate()}–${dayMonth(e)}` : `${dayMonth(s)} – ${dayMonth(e)}`;
  }

  get notThisWeek() {
    return this.weekOffset !== 0;
  }

  /** A week that ended before today can only be looked at. */
  get isPastWeek() {
    return this.weekEndKey < this.today;
  }

  get canEdit() {
    return !this.isPastWeek;
  }

  /** Tasks for one date go on today or later. */
  get canAddTasks() {
    return this.selectedDate >= this.today;
  }

  moveWeek(offset) {
    this.weekOffset = offset;
    this.message = '';
    this.addingKey = '';
    this.loadDayItems();
  }

  handlePrevWeek() {
    this.moveWeek(this.weekOffset - 1);
  }

  handleNextWeek() {
    this.moveWeek(this.weekOffset + 1);
  }

  handleThisWeek() {
    this.selectedDay = noonOf(this.today).getDay();
    this.moveWeek(0);
  }

  /** Shows the week and day of a date. @param {string} key */
  goTo(key) {
    const start = noonOf(this.weekStartKey).getTime() - this.weekOffset * 7 * 86400000;
    const days = Math.round((noonOf(key).getTime() - start) / 86400000);
    this.selectedDay = noonOf(key).getDay();
    this.moveWeek(Math.floor(days / 7));
  }

  handleGoTo(event) {
    if (event.target.value) this.goTo(event.target.value);
  }

  // ---- Tasks for one date (RT-85) ----

  handleDayTaskOpen(event) {
    this.addingKey = event.currentTarget.dataset.key;
  }

  async handleDayTaskAdd(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = form.querySelector('input');
    const text = input.value.trim();
    const block = this.shown && this.shown.blocks.find((x) => x.key === form.dataset.key);
    if (!block || !text) return;
    input.value = '';
    const item = newTask({ scope: 'block', d: noonOf(this.selectedDate), text, category: block.category, blockKey: block.key });
    this.dayItems = [...this.dayItems, item];
    this.addingKey = '';
    try {
      await getStore().saveItem(item);
      this.message = `Added “${text}” to ${block.title} on ${fmtDayDate(this.selectedDate)} only.`;
    } catch (e) {
      this.message = 'Could not save. Try again.';
      this.loadDayItems();
    }
  }

  async handleDayTaskRemove(event) {
    const id = event.currentTarget.dataset.id;
    this.dayItems = this.dayItems.filter((i) => i.id !== id);
    try {
      await getStore().remove('items', id);
    } catch (e) {
      this.message = 'Could not save. Try again.';
      this.loadDayItems();
    }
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

  /** The timetable on screen: the version in effect on the date shown. */
  get shown() {
    const date = this.selectedDate;
    const inEffect = this.versions.filter((v) => v.effectiveFrom <= date)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
    // Today's version comes from the parent, which keeps it current.
    if (!inEffect || (this.schedule && inEffect.id === this.schedule.id)) return this.schedule || inEffect || null;
    return inEffect;
  }

  /** Whether the planned change is the one on show. */
  get viewingNext() {
    const next = this.nextVersion;
    return Boolean(next && this.selectedDate >= next.effectiveFrom);
  }

  /** A change made here starts today, or on the first day of a later week, unless the user picks another date. */
  get applyFrom() {
    return this.weekStartKey > this.today ? this.weekStartKey : this.today;
  }

  get planned() {
    const next = this.nextVersion;
    if (!next) return null;
    const when = fmtDayDate(next.effectiveFrom);
    return this.viewingNext
      ? { text: `Showing the timetable from ${when}.`, action: 'Back to today' }
      : { text: `A change starts on ${when}.`, action: 'View' };
  }

  /** View jumps to the week the planned change starts; Back to today returns. */
  handleTogglePlanned() {
    if (this.viewingNext) this.handleThisWeek();
    else this.goTo(this.nextVersion.effectiveFrom);
  }
  /** The block open in the form, or null for the list. */
  editing = null;
  saving = false;

  /** Back (RT-76): closes the block editor or a task field, or returns to this week. Returns whether it did. */
  @api back() {
    if (this.editing) {
      this.editing = null;
      return true;
    }
    if (this.addingKey) {
      this.addingKey = '';
      return true;
    }
    if (this.weekOffset !== 0) {
      this.handleThisWeek();
      return true;
    }
    return false;
  }
  message = '';

  get days() {
    return weekOrder(this.weekStart).map((w, i) => {
      const on = w.day === this.selectedDay;
      const key = addDays(this.weekStartKey, i);
      const today = key === this.today;
      return {
        ...w,
        num: String(noonOf(key).getDate()),
        label: `${w.long} ${dayMonth(key)}${today ? ', today' : ''}`,
        pressed: String(on),
        cls: ['chip', on ? 'on' : '', today ? 'today' : ''].filter(Boolean).join(' ')
      };
    });
  }

  get selectedLabel() {
    return WEEK.find((w) => w.day === this.selectedDay).long;
  }

  get blocks() {
    if (!this.shown) return [];
    const when = fmtDayDate(this.selectedDate);
    return blocksForDay(this.shown.blocks, this.selectedDay).map((b) => {
      const dayTasks = this.dayItems.filter((i) => i.blockKey === b.key)
        .map((i) => ({ id: i.id, text: i.text, cls: i.done ? 'day-task done' : 'day-task', removeLabel: `Remove ${i.text}` }));
      return {
        ...b,
        meta: [b.range, b.category, b.optional ? 'optional' : null, dateRangeLabel(b, this.today)]
          .filter(Boolean).join(' · '),
        dayTasks,
        hasDayTasks: dayTasks.length > 0,
        dayTasksLabel: `Tasks for ${b.title} on ${when}`,
        adding: this.addingKey === b.key,
        addLabel: `Task for ${b.title} on ${when} only`,
        openLabel: `+ Task for ${when} only`
      };
    });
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
    this.addingKey = '';
    this.loadDayItems();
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
