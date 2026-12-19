import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import { upcomingMeetingDays } from 'data/meetings';
import { exportTimetable, importTimetable, readTimetable, saveBackup, timetableName, timetablePreview } from 'data/backup';
import {
  WEEK, DEFAULT_WEEK_START, addDays, dayOf, weekOrder, applyChange, blocksForDay, categoryInfo, dateRangeLabel, fmtClock, fmtDayDate, newTask
} from 'data/model';

/** A dateKey() as noon on that day. @param {string} key */
const noonOf = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};
const dayMonth = (key) => noonOf(key).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
/** "HH:MM" as minutes. @param {string} t */
const toMin = (t) => {
  const [hh, mm] = String(t || '0:0').split(':').map(Number);
  return hh * 60 + mm;
};
/** "30 min", "1 h", "1 h 30 min". @param {number} m */
const lengthText = (m) => {
  if (!(m > 0)) return '';
  const hrs = Math.floor(m / 60);
  const min = m % 60;
  return [hrs ? `${hrs} h` : '', min ? `${min} min` : ''].filter(Boolean).join(' ');
};
/** A sideways move this long changes the day (RT-108). */
const SWIPE_PX = 60;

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
  /** The time now, for the Day view of today (RT-108). */
  @api now;

  /** Agenda (a list by time) or Day (an hour grid), as in Teams (RT-108). */
  view = 'agenda';
  /** all | routine | meetings */
  filter = 'all';
  /** Where a swipe started. */
  swipeStart = null;

  selectedDay = dayOf(new Date()).getDay();
  /** Every version, to find a change planned after today. */
  versions = [];
  /** Weeks away from this one (RT-85). */
  weekOffset = 0;
  /** Tasks added to blocks for the date on show. */
  dayItems = [];
  /** The first day chip (RT-57). */
  weekStart = DEFAULT_WEEK_START;
  unsubscribe;

  connectedCallback() {
    const store = getStore();
    const offs = [
      store.subscribe('scheduleVersions', () => this.loadVersions()),
      store.subscribe('items', () => this.loadDayItems()),
      store.subscribe('meetings', () => this.loadWeekMeetings())
    ];
    this.unsubscribe = () => offs.forEach((off) => off());
    this.loadVersions();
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
    return this.weekRange;
  }

  get weekRange() {
    const [s, e] = [this.weekStartKey, this.weekEndKey];
    const [ys, ye] = [s.slice(0, 4), e.slice(0, 4)];
    if (ys !== ye) return `${dayMonth(s)} ${ys} – ${dayMonth(e)} ${ye}`;
    const year = ye === this.today.slice(0, 4) ? '' : ` ${ye}`;
    const sameMonth = s.slice(0, 7) === e.slice(0, 7);
    return (sameMonth ? `${noonOf(s).getDate()}–${dayMonth(e)}` : `${dayMonth(s)} – ${dayMonth(e)}`) + year;
  }

  /** This, next and last week have a name; other weeks are shown by their dates. */
  get isNamedWeek() {
    return Math.abs(this.weekOffset) <= 1;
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

  handleGoToPick(event) {
    try { event.target.showPicker?.(); } catch { /* not supported: the tap opens it */ }
  }

  handleGoTo(event) {
    if (event.target.value) this.goTo(event.target.value);
  }

  // ---- Tasks for one date (RT-85) ----

  /** "Mon 14 Dec" for the block editor when tasks for that date can be added there (RT-87). */
  get editingDayLabel() {
    return this.editing && this.editing.key && this.canAddTasks ? fmtDayDate(this.selectedDate) : '';
  }

  get editingDayTasks() {
    const key = this.editing && this.editing.key;
    return this.dayItems.filter((i) => i.blockKey === key).map((i) => ({ id: i.id, text: i.text, removeLabel: `Remove ${i.text}` }));
  }

  async handleDayTaskAdd(event) {
    const text = event.detail.text;
    const block = this.editing;
    const item = newTask({ scope: 'block', d: noonOf(this.selectedDate), text, category: block.category, blockKey: block.key });
    this.dayItems = [...this.dayItems, item];
    try {
      await getStore().saveItem(item);
      this.message = `Added “${text}” to ${block.title} on ${fmtDayDate(this.selectedDate)} only.`;
    } catch (e) {
      this.message = 'Could not save. Try again.';
      this.loadDayItems();
    }
  }

  async handleDayTaskRemove(event) {
    const id = event.detail.id;
    this.dayItems = this.dayItems.filter((i) => i.id !== id);
    try {
      await getStore().remove('items', id);
    } catch (e) {
      this.message = 'Could not save. Try again.';
      this.loadDayItems();
    }
  }

  // ---- Meetings in the week (RT-104): shown, never part of the timetable ----

  /** The week's meetings, and the first day of the week they were read for. */
  weekMeetings = [];
  meetingsWeek = '';

  renderedCallback() {
    if (this.meetingsWeek !== this.weekStartKey) this.loadWeekMeetings();
    // The app's + button hides while the block form is open (RT-112).
    const editing = !!this.editing;
    if (editing !== this.wasEditing) {
      this.wasEditing = editing;
      this.dispatchEvent(new CustomEvent('editingchange', { detail: { editing } }));
    }
  }

  wasEditing = false;

  /** The app's + button (RT-112): a new block on the day on show, when the week can change. */
  @api addBlock() {
    if (this.canEdit) this.handleAdd();
    else this.message = 'A past week is view only. Pick this week or a later one to add a block.';
  }

  /** "Today" or "Tomorrow" before the day's name, as on the design (RT-112). */
  get selectedRel() {
    if (this.selectedDate === this.today) return 'Today';
    if (this.selectedDate === addDays(this.today, 1)) return 'Tomorrow';
    return '';
  }

  get dayCardCls() {
    return this.selectedDate === this.today ? 'card day-card is-today' : 'card day-card';
  }

  async loadWeekMeetings() {
    const [from, to] = [this.weekStartKey, this.weekEndKey];
    this.meetingsWeek = from;
    try {
      const list = (await getStore().listMeetings(from, to)).filter((m) => !m.deleted && m.placement !== 'hidden');
      if (from === this.weekStartKey) this.weekMeetings = list;
    } catch (e) {
      console.error('Week meetings', e);
    }
  }

  /** The chosen day's meetings, as on Today, by time. */
  get dayMeetings() {
    const date = this.selectedDate;
    const day = upcomingMeetingDays(this.weekMeetings.filter((m) => m.date === date), addDays(date, -1))[0];
    return day ? day.items : [];
  }

  get hasDayMeetings() {
    return this.dayMeetings.length > 0;
  }

  get dayMeetingsLabel() {
    const n = this.dayMeetings.length;
    return n === 1 ? '1 meeting' : `${n} meetings`;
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
        letter: w.long.charAt(0),
        dotCls: this.weekMeetings.some((m) => m.date === key) ? 'm-dot' : 'm-dot none',
        num: String(noonOf(key).getDate()),
        label: `${w.long} ${dayMonth(key)}${today ? ', today' : ''}${this.weekMeetings.some((m) => m.date === key) ? ', has meetings' : ''}`,
        pressed: String(on),
        hasMeeting: this.weekMeetings.some((m) => m.date === key),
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
    const tag = when.slice(4);
    return blocksForDay(this.shown.blocks, this.selectedDay).map((b) => {
      const dayTasks = this.dayItems.filter((i) => i.blockKey === b.key)
        .map((i) => ({ id: i.id, text: i.text, tag, cls: i.done ? 'day-task done' : 'day-task' }));
      return {
        ...b,
        meta: [b.range, b.category, b.optional ? 'optional' : null, dateRangeLabel(b, this.today)]
          .filter(Boolean).join(' · '),
        dayTasks,
        hasDayTasks: dayTasks.length > 0,
        dayTasksLabel: `Tasks for ${b.title} on ${when} only`
      };
    });
  }

  get allBlocks() {
    return this.shown ? this.shown.blocks : [];
  }

  handleDay(event) {
    this.selectedDay = Number(event.currentTarget.dataset.day);
    this.message = '';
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

  // ---- Calendar (RT-108) ----

  get monthTitle() {
    return noonOf(this.selectedDate).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  }

  get showTodayButton() {
    return this.selectedDate !== this.today;
  }

  get viewTabs() {
    return [['agenda', 'Agenda'], ['day', 'Day']].map(([id, label]) => ({
      id, label, pressed: String(this.view === id), cls: this.view === id ? 'seg-btn on' : 'seg-btn'
    }));
  }

  get filterTabs() {
    return [['all', 'All'], ['routine', 'Routine'], ['meetings', 'Meetings']].map(([id, label]) => ({
      id, label, pressed: String(this.filter === id), cls: this.filter === id ? 'filter-btn on' : 'filter-btn'
    }));
  }

  handleView(event) {
    this.view = event.currentTarget.dataset.view;
  }

  handleFilter(event) {
    this.filter = event.currentTarget.dataset.filter;
  }

  get isAgenda() {
    return this.view === 'agenda';
  }

  get isTodaySelected() {
    return this.selectedDate === this.today;
  }

  get nowDate() {
    return this.now || noonOf(this.today);
  }

  /** Blocks and meetings of the chosen day in one list, by time. */
  get agenda() {
    const showBlocks = this.filter !== 'meetings';
    const showMeetings = this.filter !== 'routine';
    const blocks = showBlocks ? this.blocks.map((b) => {
      const { color } = categoryInfo(b.category);
      const objectives = (b.objectives || []).map((o) => ({ id: o.id, text: o.text }));
      return {
        ...b,
        key: `b-${b.id}`,
        isMeeting: false,
        cls: 'entry',
        start: fmtClock(b.startMin),
        length: lengthText(b.endMin - b.startMin),
        barStyle: `background: ${color}`,
        objectives,
        hasObjectives: objectives.length > 0,
        objectivesLabel: `Tasks in ${b.title}`,
        at: b.startMin
      };
    }) : [];
    const meetings = showMeetings ? this.dayMeetings.map((m) => {
      const raw = this.rawMeeting(m);
      const at = raw.allDay ? -1 : toMin(raw.start);
      return {
        key: `m-${m.id}`,
        isMeeting: true,
        cls: 'entry meeting tt-meet',
        title: m.title,
        time: m.time,
        joinUrl: m.joinUrl,
        start: raw.allDay ? 'All day' : fmtClock(at),
        length: raw.allDay ? '' : lengthText(toMin(raw.end) - at),
        barStyle: 'background: var(--meeting, #6366f1)',
        at
      };
    }) : [];
    return [...blocks, ...meetings].sort((a, b) => a.at - b.at);
  }

  /** The stored meeting behind a row of dayMeetings, with its raw times. */
  rawMeeting(m) {
    return this.weekMeetings.find((x) => x.id === m.id) || m;
  }

  get isEmpty() {
    return this.agenda.length === 0;
  }

  /** The Day view's blocks for another day: view only, tap to edit the week plan. */
  get gridBlocks() {
    return this.filter === 'meetings' ? [] : this.blocks;
  }

  get gridMeetings() {
    if (this.filter === 'routine') return [];
    return this.dayMeetings.map((m) => this.rawMeeting(m)).filter((m) => !m.allDay).map((m) => ({
      id: m.id, title: m.title, joinUrl: m.joinUrl, startMin: toMin(m.start), endMin: toMin(m.end)
    }));
  }

  handleGridOpen(event) {
    if (!this.canEdit) return;
    const b = this.blocks.find((x) => x.key === event.detail.key);
    if (b) this.editing = this.shown.blocks.find((x) => x.id === b.id) || null;
  }

  /** A swipe left shows the next day, right the day before; past the week's edge, the week moves too. */
  handleSwipeStart(event) {
    const t = event.touches && event.touches[0];
    this.swipeStart = t ? { x: t.clientX, y: t.clientY } : null;
  }

  handleSwipeEnd(event) {
    const s = this.swipeStart;
    this.swipeStart = null;
    const t = event.changedTouches && event.changedTouches[0];
    if (!s || !t) return;
    const dx = t.clientX - s.x;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(t.clientY - s.y) * 1.5) return;
    this.goTo(addDays(this.selectedDate, dx < 0 ? 1 : -1));
  }

  // ---- Timetable file (RT-72) ----

  fileError = '';
  /** A read file waiting for Import: { file, summary, byDay, changes }. */
  importTt = null;
  importFrom = '';

  /** The ⋮ menu beside Add block holds the timetable file actions (RT-98). */
  moreOpen = false;

  get moreExpanded() {
    return this.moreOpen ? 'true' : 'false';
  }

  get showFileCard() {
    return !!(this.fileError || this.importTt);
  }

  handleMore() {
    this.moreOpen = !this.moreOpen;
  }

  handleLoadPick() {
    this.moreOpen = false;
    this.template.querySelector('.import-tt').click();
  }

  async handleExportTimetable() {
    this.moreOpen = false;
    this.fileError = '';
    try {
      const now = new Date();
      const where = await saveBackup(timetableName(this.today), await exportTimetable(getStore(), now));
      this.message = `Timetable saved to ${where}.`;
    } catch (e) {
      console.error('Export timetable', e);
      this.fileError = 'Couldn’t save the timetable. Try again.';
    }
  }

  async handleImportTimetableFile(event) {
    const picked = event.target.files && event.target.files[0];
    event.target.value = '';
    this.fileError = '';
    this.importTt = null;
    if (!picked) return;
    try {
      const file = readTimetable(await picked.text());
      const current = await getStore().getSchedule(this.today);
      const p = timetablePreview(file.blocks, current ? current.blocks : []);
      const list = (label, names) => (names.length ? `${label}: ${names.join(', ')}.` : '');
      this.importTt = {
        file,
        summary: `${p.count} blocks in this timetable.`,
        byDay: p.byDay,
        changes: [list('New', p.added), list('Changed', p.changed), list('Removed', p.removed)].filter(Boolean).join(' ')
      };
      this.importFrom = this.today;
    } catch (e) {
      this.fileError = e.message;
    }
  }

  handleImportFrom(event) {
    if (event.target.value) this.importFrom = event.target.value < this.today ? this.today : event.target.value;
  }

  handleImportCancel() {
    this.importTt = null;
  }

  async handleImportTimetable() {
    const { file } = this.importTt;
    const from = this.importFrom;
    this.importTt = null;
    try {
      await importTimetable(getStore(), file, from);
      this.message = from === this.today ? 'Timetable imported.' : `Timetable imported, from ${fmtDayDate(from)}.`;
      await this.loadVersions();
    } catch (e) {
      console.error('Import timetable', e);
      this.fileError = 'Couldn’t import. Nothing was changed; try again.';
    }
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
