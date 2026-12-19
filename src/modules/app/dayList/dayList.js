import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import {
  addToPlan, blocksForDate, categoryInfo, dateKey, dayOf, daySeconds, editInPlan, isAddedInPlan, moveInPlan, newTask,
  removeFromPlan, todayKey, fmtClock, fmtMinutes, swapInPlan
} from 'data/model';

/** The form is adding a block rather than changing one (RT-79). */
const NEW_BLOCK = '__new';
/** Ids of today-only block tasks in a row's task list (RT-81), unlike the timetable's objectives. */
const DAY_TASK = 'task:';
import { inARowText, loadOwnStreaks } from 'data/streaks';

const CHIP = { done: 'Done ✓', skipped: 'Skipped' };
/** How far a row slides to show Swap, Skip and Edit (three 84px buttons). */
const OPEN_PX = 252;

/**
 * Every block of today with its status (FR-06), as on the DaySwap screen
 * without swiping: time on the left, a row tinted by category, and a chip for
 * Done, Skipped or Now. A category filter narrows the list. Fires `close`.
 * With `date` it shows that past day instead, read-only, from History (RT-16).
 * Today's blocks can be swapped or skipped for today only (RT-54): swipe a row
 * left, or tap its ⋯ button, for Swap and Skip; a banner offers Undo.
 */
export default class DayList extends LightningElement {
  /** The timetable version in effect today. */
  @api schedule;
  /** Shown inside the Calendar's Day view (RT-108): no back link or view switch, always the hour grid. */
  @api embedded = false;
  /** The day's meetings for the hour grid: { id, title, joinUrl, startMin, endMin }. */
  @api meetings = [];

  /** A past day to show (dateKey), from History; empty for today. */
  @api
  get date() {
    return this._date;
  }
  set date(value) {
    this._date = value || '';
    if (this.connected) this.loadDay();
  }
  _date = '';
  /** The timetable version in effect on `date`. */
  pastSchedule = null;

  _now = new Date();
  /** Today's marks: block key -> 'done' | 'skipped'. */
  statusByKey = {};
  checksByKey = {};
  remarkByKey = {};
  /** Today's marks in full, with remarks and files (RT-82). */
  logByKey = {};
  /** Block key -> times done in a row (RT-15). */
  streakByKey = {};
  loadedFor = '';
  /** 'all' or a category key. */
  filter = 'all';
  /** This day's swaps (RT-54), or null. */
  plan = null;
  /** The row whose actions are showing, the block being swapped, the last change. */
  openKey = '';
  pickKey = '';
  /** List or calendar (RT-79); the calendar is for today only. */
  view = 'list';
  /** The block being changed for today, NEW_BLOCK to add one, or '' with no form open. */
  formKey = '';
  /** Today's tasks added to blocks (RT-78). */
  dayItems = [];
  /** Block keys whose task lists are open (RT-81). */
  tasksOpen = {};

  /** Back (RT-76): stops picking a block to swap with, or closes a row's actions. Returns whether it did. */
  @api back() {
    if (this.formKey) {
      this.formKey = '';
      return true;
    }
    if (this.pickKey || this.openKey) {
      this.pickKey = '';
      this.openKey = '';
      return true;
    }
    return false;
  }
  banner = '';
  undoAction = null;
  drag = null;
  dragKey = '';
  dragOff = 0;
  connected = false;
  unsubscribe;

  /** The current time, updated by the shell every second. */
  @api
  get now() {
    return this._now;
  }
  set now(value) {
    this._now = value;
    if (this.connected && !this._date && todayKey(value) !== this.loadedFor) this.loadMarks();
  }

  connectedCallback() {
    this.connected = true;
    const store = getStore();
    const offs = [
      store.subscribe('blockLogs', () => this.loadMarks()),
      store.subscribe('blockChecks', () => this.loadMarks()),
      store.subscribe('settings', () => this.refreshStreaks()),
      store.subscribe('dayPlans', () => this.loadMarks()),
      store.subscribe('items', () => this.loadItems())
    ];
    this.unsubscribe = () => offs.forEach((off) => off());
    this.loadDay();
  }

  async loadDay() {
    if (this._date) this.pastSchedule = await getStore().getSchedule(this._date);
    this.loadMarks();
  }

  /** Noon on the day shown. */
  get day() {
    if (!this._date) return dayOf(this._now);
    const [y, m, d] = this._date.split('-').map(Number);
    return new Date(y, m - 1, d, 12);
  }

  disconnectedCallback() {
    this.connected = false;
    if (this.unsubscribe) this.unsubscribe();
  }

  async loadMarks() {
    const date = dateKey(this.day);
    this.loadedFor = date;
    const [logs, checks, plans] = await Promise.all([
      getStore().listBlockLogs(date, date), getStore().listBlockChecks(date), getStore().listDayPlans(date, date)
    ]);
    if (date !== this.loadedFor) return;
    this.plan = plans[0] || null;
    this.statusByKey = Object.fromEntries(logs.map((l) => [l.blockKey, l.status]));
    this.remarkByKey = Object.fromEntries(logs.filter((l) => l.remark).map((l) => [l.blockKey, l.remark]));
    this.logByKey = Object.fromEntries(logs.map((l) => [l.blockKey, l]));
    this.checksByKey = Object.fromEntries(checks.map((c) => [c.blockKey, c.checked]));
    this.refreshStreaks();
    this.loadItems();
  }

  async loadItems() {
    try {
      this.dayItems = await getStore().listBlockItems(dateKey(this.day));
    } catch (e) {
      console.error('Block tasks', e);
    }
  }

  // ---- Calendar view and today-only changes (RT-79) ----

  get isCalendar() {
    return this.editable && (this.embedded || this.view === 'calendar');
  }

  get isList() {
    return !this.isCalendar;
  }

  get viewTabs() {
    return ['list', 'calendar'].map((v) => ({
      id: v, label: v === 'list' ? 'List' : 'Calendar', pressed: String(this.view === v), cls: this.view === v ? 'tab on' : 'tab'
    }));
  }

  handleView(event) {
    this.view = event.currentTarget.dataset.view;
    this.formKey = '';
  }

  get nowMin() {
    return Math.floor(daySeconds(this._now) / 60);
  }

  get formOpen() {
    return Boolean(this.formKey);
  }

  get formBlock() {
    return this.formKey === NEW_BLOCK ? null : this.blocks.find((b) => b.key === this.formKey) || null;
  }

  get formRemovable() {
    return isAddedInPlan(this.plan, this.formKey);
  }

  /** Whether today differs from the weekly timetable, so it can be reset. */
  get canReset() {
    const p = this.plan;
    return Boolean(this.editable && p && !p.deleted
      && (Object.keys(p.times || {}).length || (p.added || []).length || Object.keys(p.edits || {}).length));
  }

  /** Saves a new plan for today, with Undo back to the one before. */
  async changePlan(after, text) {
    const before = this.plan;
    this.plan = after;
    this.announce(text, () => getStore().saveDayPlan(before && !before.deleted ? before : { ...after, deleted: true }));
    await this.run(() => getStore().saveDayPlan(after));
  }

  async handleCalMove(event) {
    const { key, startMin, endMin } = event.detail;
    const after = moveInPlan(this.plan, dateKey(this.day), key, startMin, endMin);
    await this.changePlan(after, `${this.titleOf(key)} moved to ${fmtClock(startMin)} for ${this.shortDate} only.`);
  }

  handleCalOpen(event) {
    this.formKey = event.detail.key;
  }

  handleCalAdd() {
    this.formKey = NEW_BLOCK;
  }

  handleFormCancel() {
    this.formKey = '';
  }

  async handleFormSave(event) {
    const date = dateKey(this.day);
    const change = event.detail;
    if (this.formKey === NEW_BLOCK) {
      const { plan } = addToPlan(this.plan, date, change);
      this.formKey = '';
      await this.changePlan(plan, `${change.title} added for ${this.shortDate} only.`);
      return;
    }
    const key = this.formKey;
    this.formKey = '';
    await this.changePlan(editInPlan(this.plan, date, key, change), `${change.title} changed for ${this.shortDate} only.`);
  }

  async handleFormRemove() {
    const key = this.formKey;
    const title = this.titleOf(key);
    this.formKey = '';
    await this.changePlan(removeFromPlan(this.plan, key), `${title} removed from ${this.shortDate}.`);
  }

  // ---- Each block's tasks, in the list only (RT-81) ----

  /** The timetable's tasks for the block, then the ones added for this day. */
  tasksOf(b) {
    const checked = this.checksByKey[b.key] || [];
    const own = (b.objectives || []).map((o) => ({ id: o.id, text: o.text, done: checked.includes(o.id), today: false }));
    const added = this.dayItems.filter((i) => i.blockKey === b.key && !i.deleted)
      .map((i) => ({ id: DAY_TASK + i.id, itemId: i.id, text: i.text, done: Boolean(i.done), today: true }));
    return [...own, ...added].map((t) => ({
      ...t,
      cls: t.done ? 'block-task done' : 'block-task',
      removable: t.today && this.editable,
      removeLabel: `Remove ${t.text}`
    }));
  }

  handleTasksToggle(event) {
    const key = event.currentTarget.dataset.key;
    this.tasksOpen = { ...this.tasksOpen, [key]: !this.tasksOpen[key] };
  }

  /** Ticks a task: a timetable task is checked for the day; a today-only one is itself done. */
  async handleTaskCheck(event) {
    const { key, id } = event.currentTarget.dataset;
    if (!this.editable) return;
    if (id.startsWith(DAY_TASK)) {
      const itemId = id.slice(DAY_TASK.length);
      const item = this.dayItems.find((i) => i.id === itemId);
      if (!item) return;
      const changed = { ...item, done: !item.done, updatedAt: Date.now() };
      this.dayItems = this.dayItems.map((i) => (i.id === itemId ? changed : i));
      await this.run(() => getStore().saveItem(changed));
      return;
    }
    const was = this.checksByKey[key] || [];
    const checked = was.includes(id) ? was.filter((x) => x !== id) : [...was, id];
    this.checksByKey = { ...this.checksByKey, [key]: checked };
    await this.run(() => getStore().setBlockChecks(dateKey(this.day), key, checked));
  }

  /** Adds a task to one block for this day only; the timetable stays as it is. */
  async handleTaskAdd(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = form.querySelector('input');
    const text = input.value.trim();
    const b = this.blocks.find((x) => x.key === form.dataset.key);
    if (!b || !text) return;
    input.value = '';
    const item = newTask({ scope: 'block', d: this.day, text, category: b.category, blockKey: b.key });
    this.dayItems = [...this.dayItems, item];
    await this.run(() => getStore().saveItem(item));
  }

  async handleTaskRemove(event) {
    const id = event.currentTarget.dataset.id;
    this.dayItems = this.dayItems.filter((i) => i.id !== id);
    await this.run(() => getStore().remove('items', id));
  }

  // ---- Remarks, photos and documents on a done block (RT-82) ----

  /** Marks a block done from its details, with Undo; then a remark and files can be added. */
  async handleMarkDone(event) {
    const key = event.currentTarget.dataset.key;
    const date = dateKey(this.day);
    this.statusByKey = { ...this.statusByKey, [key]: 'done' };
    this.announce(`${this.titleOf(key)} marked done.`, () => getStore().setBlockStatus(date, key, null));
    await this.run(() => getStore().setBlockStatus(date, key, 'done'));
  }

  /** Saves the remark and file references on the block's mark. */
  async handleNoteSave(event) {
    const key = event.currentTarget.dataset.key;
    const log = this.logByKey[key];
    if (!log) return;
    const { remark, attachments } = event.detail;
    const next = { ...log, remark, attachments, updatedAt: Date.now() };
    if (!remark) delete next.remark;
    this.logByKey = { ...this.logByKey, [key]: next };
    const { [key]: _old, ...rest } = this.remarkByKey;
    this.remarkByKey = remark ? { ...rest, [key]: remark } : rest;
    await this.run(() => getStore().saveBlockLog(next));
  }

  /** Edit from a row's actions opens the same form as the calendar. */
  handleEdit(event) {
    this.formKey = event.currentTarget.dataset.key;
    this.openKey = '';
  }

  get canAdd() {
    return this.editable && !this.pickKey;
  }

  renderedCallback() {
    // A form opened from far down the list comes into view.
    if (this.formKey && this.formKey !== this.shownForm) {
      const form = this.template.querySelector('app-day-block-form');
      if (form && form.scrollIntoView) form.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    this.shownForm = this.formKey;
  }
  shownForm = '';

  async handleReset() {
    const before = this.plan;
    if (!before) return;
    this.plan = null;
    this.announce(`${this.shortDate} is back to your weekly timetable.`, () => getStore().saveDayPlan({ ...before, updatedAt: Date.now() }));
    await this.run(() => getStore().saveDayPlan({ ...before, deleted: true, updatedAt: Date.now() }));
  }

  /** Block streaks (RT-15) are extra: if counting fails, the list carries on without them. */
  async refreshStreaks() {
    if (this._date) return; // streaks are as of today, not that day
    try {
      this.streakByKey = (await loadOwnStreaks(getStore(), this._now)).blocks;
    } catch (e) {
      console.error('Streaks', e);
    }
  }

  get blocks() {
    const version = this._date ? this.pastSchedule : this.schedule;
    return version ? blocksForDate(version, this.day, this.plan) : [];
  }

  /** Only the categories that appear today, in the order they first appear. */
  get filterOptions() {
    const seen = [...new Set(this.blocks.map((b) => b.category))];
    return [{ value: 'all', label: 'All categories', selected: this.filter === 'all' }].concat(
      seen.map((c) => ({ value: c, label: categoryInfo(c).label, selected: this.filter === c }))
    );
  }

  get rows() {
    // Only today has a block running now.
    const min = this._date ? -1 : Math.floor(daySeconds(this._now) / 60);
    return this.blocks
      .filter((b) => this.filter === 'all' || b.category === this.filter)
      .map((b) => {
        const { label, color, tint } = categoryInfo(b.category);
        const status = this.statusByKey[b.key];
        const isNow = b.startMin <= min && min < b.endMin;
        const length = b.endMin - b.startMin;
        const swapped = Boolean(this.plan && this.plan.times && this.plan.times[b.key]);
        const chip = CHIP[status] || (isNow ? 'Now' : swapped ? (this._date ? 'Swapped' : 'Swapped today') : '');
        const open = this.openKey === b.key;
        const off = this.dragKey === b.key ? this.dragOff : open ? -OPEN_PX : 0;
        const cls = ['row', status ? `is-${status}` : '', isNow ? 'is-now' : '', this.pickKey === b.key ? 'is-source' : '']
          .filter(Boolean).join(' ');
        const tasks = this.tasksOf(b);
        const tasksOpen = Boolean(this.tasksOpen[b.key]);
        const doneCount = tasks.filter((t) => t.done).length;
        const log = status === 'done' ? this.logByKey[b.key] || null : null;
        const files = (log && log.attachments) || [];
        const hasNote = Boolean(log && (log.remark || files.length));
        const fileText = files.length ? `${files.length} ${files.length === 1 ? 'file' : 'files'}` : '';
        return {
          id: b.id || b.key,
          time: fmtClock(b.startMin),
          title: b.title,
          meta: [b.range, length > 0 ? fmtMinutes(length) : '', label, b.optional ? 'optional' : '',
            tasks.length ? `${doneCount} of ${tasks.length} tasks` : '', fileText, inARowText(this.streakByKey[b.key])]
            .filter(Boolean).join(' · '),
          remark: this.remarkByKey[b.key] ? `Remark: ${this.remarkByKey[b.key]}` : '',
          chip,
          cls,
          key: b.key,
          style: `--tint: ${tint}; --dot: ${color}; transform: translateX(${off}px)${this.dragKey === b.key ? '; transition: none' : ''}`,
          editable: this.editable && !this.pickKey,
          open: String(open),
          // Hidden at rest, so they don't peek round the row's rounded corners.
          actionsCls: open || this.dragKey === b.key ? 'actions' : 'actions hidden',
          actTab: open ? '0' : '-1',
          moreLabel: `Actions for ${b.title}`,
          skipLabel: status === 'skipped' ? 'Restore' : 'Skip today',
          canPick: Boolean(this.pickKey) && this.pickKey !== b.key && status !== 'skipped',
          swapHereLabel: `Swap here: ${b.title}`,
          tasks,
          canExpand: tasks.length > 0 || this.editable || hasNote,
          expandLabel: `Tasks and notes for ${b.title}`,
          log,
          showNote: Boolean(log) && (this.editable || hasNote),
          canMarkDone: this.editable && !status,
          showTasks: tasksOpen,
          tasksOpen: String(tasksOpen),
          tasksListLabel: `Tasks for ${b.title}`,
          chevronCls: tasksOpen ? 'chevron open' : 'chevron',
          readOnly: !this.editable,
          addTaskLabel: `Add a task to ${b.title} for today`,
          // Screen readers get the status in words with the title.
          srStatus: chip ? `, ${chip === 'Done ✓' ? 'done' : chip.toLowerCase()}` : ''
        };
      });
  }

  /** Only today can be changed; a past day from History is read-only. */
  get editable() {
    return !this._date;
  }

  get picking() {
    return Boolean(this.pickKey);
  }

  get pickTitle() {
    const b = this.blocks.find((x) => x.key === this.pickKey);
    return b ? b.title : '';
  }

  get showBanner() {
    return Boolean(this.banner) && !this.pickKey;
  }

  get shortDate() {
    return this.day.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  }

  titleOf(key) {
    const b = this.blocks.find((x) => x.key === key);
    return b ? b.title : '';
  }

  handleMore(event) {
    const key = event.currentTarget.dataset.key;
    this.openKey = this.openKey === key ? '' : key;
  }

  handleStartSwap(event) {
    this.pickKey = event.currentTarget.dataset.key;
    this.openKey = '';
  }

  handleCancelPick() {
    this.pickKey = '';
  }

  /** Swap the picked block with this one, for this date only. */
  async handleSwapHere(event) {
    const other = event.currentTarget.dataset.key;
    const src = this.pickKey;
    const date = dateKey(this.day);
    const before = this.plan;
    const after = swapInPlan(before, this.blocks, date, src, other);
    const text = `${this.titleOf(src)} ⇄ ${this.titleOf(other)} swapped for ${this.shortDate} only.`;
    this.pickKey = '';
    this.plan = after;
    this.announce(text, () => getStore().saveDayPlan(before && !before.deleted ? before : { ...after, deleted: true }));
    await this.run(() => getStore().saveDayPlan(after));
  }

  /** Skip for today (the same mark as Skip on Today), or put it back. */
  async handleSkip(event) {
    const key = event.currentTarget.dataset.key;
    const date = dateKey(this.day);
    const was = this.statusByKey[key] || null;
    const remark = this.remarkByKey[key];
    const title = this.titleOf(key);
    this.openKey = '';
    const next = was === 'skipped' ? null : 'skipped';
    this.announce(next ? `${title} skipped for ${this.shortDate} only.` : `${title} is back on for ${this.shortDate}.`,
      () => getStore().setBlockStatus(date, key, was, remark));
    await this.run(() => getStore().setBlockStatus(date, key, next));
  }

  announce(text, undo) {
    this.banner = text;
    this.undoAction = undo;
  }

  async handleUndo() {
    const undo = this.undoAction;
    this.banner = '';
    this.undoAction = null;
    if (undo) await this.run(undo);
  }

  async run(fn) {
    try {
      await fn();
    } catch (e) {
      console.error('Day change', e);
      this.banner = 'Couldn’t save that change. Check your connection and try again.';
      this.undoAction = null;
    }
  }

  // Swipe left to show Swap and Skip; a tap elsewhere closes them.
  handleDown(event) {
    if (!this.editable || this.pickKey) return;
    const key = event.currentTarget.dataset.key;
    const onButton = Boolean(event.target && event.target.closest && event.target.closest('button'));
    this.drag = { key, x0: event.clientX, y0: event.clientY, base: this.openKey === key ? -OPEN_PX : 0, moved: false, scrolled: false, onButton };
  }

  handleMove(event) {
    const d = this.drag;
    if (!d) return;
    const dx = event.clientX - d.x0;
    // A finger that travels up or down is scrolling the list, not tapping the row.
    if (Math.abs((event.clientY || 0) - (d.y0 || 0)) > 6 && !d.moved) d.scrolled = true;
    if (Math.abs(dx) > 6 && !d.scrolled) d.moved = true;
    if (!d.moved) return;
    this.dragKey = d.key;
    this.dragOff = Math.max(-OPEN_PX, Math.min(0, d.base + dx));
  }

  /** The browser took the gesture over (a scroll): the row springs back and nothing opens. */
  handleCancel() {
    this.drag = null;
    this.dragKey = '';
    this.dragOff = 0;
  }

  handleUp() {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.moved) this.openKey = this.dragOff < -OPEN_PX / 2 ? d.key : '';
    else if (this.openKey) this.openKey = this.openKey === d.key ? d.key : '';
    else if (!d.onButton && !d.scrolled) this.tasksOpen = { ...this.tasksOpen, [d.key]: !this.tasksOpen[d.key] };
    this.dragKey = '';
    this.dragOff = 0;
  }

  get isEmpty() {
    return this.rows.length === 0;
  }

  get emptyText() {
    return this.filter === 'all'
      ? (this._date ? 'No blocks on this day.' : 'No blocks today.')
      : `No ${categoryInfo(this.filter).label.toLowerCase()} blocks today.`;
  }

  handleFilter(event) {
    this.filter = event.target.value;
  }

  get showChrome() {
    return !this.embedded;
  }

  get showTabs() {
    return this.editable && !this.embedded;
  }

  get backLabel() {
    return this._date ? '‹ History' : '‹ Today';
  }

  handleBack() {
    this.dispatchEvent(new CustomEvent('close'));
  }
}
