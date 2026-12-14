import { LightningElement, api } from 'lwc';
import { DEFAULT_REMIND_BEFORE, REMIND_OPTIONS } from 'data/reminders';
import {
  CATEGORIES, WEEK, categoryInfo, findOverlaps, validateBlock, toTimeInput, fromTimeInput,
  resolveRepeat, repeatMode, fmtDayDate
} from 'data/model';

/**
 * Form to add or edit one time block. It never saves anything itself: it fires
 * `save` (detail: the block), `delete` (detail: { id }) or `cancel`, and the
 * parent decides how to store it.
 */
export default class BlockForm extends LightningElement {
  /** Every block in the timetable, used to flag overlaps before saving. */
  @api blocks = [];
  /** dateKey() of today: a change can't start before it. */
  @api today = '';
  /** The date the change starts on unless the user picks another. */
  @api applyFrom = '';

  /** "Mon 14 Dec" when tasks can be added for that date only; empty hides the section (RT-87). */
  @api dayLabel = '';
  /** The block's tasks for that date: [{ id, text }]. */
  @api dayTasks = [];

  get hasDayTasks() {
    return this.dayTasks.length > 0;
  }

  get dayTasksLabel() {
    return `Tasks for ${this.dayLabel} only`;
  }

  get dayAddLabel() {
    return `Add a task for ${this.dayLabel} only`;
  }

  /** Enter in the field adds the task, not the whole block form. */
  handleDayTaskKey(event) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    this.handleDayTaskAdd();
  }

  handleDayTaskAdd() {
    const input = this.template.querySelector('.day-task-input');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    this.dispatchEvent(new CustomEvent('daytaskadd', { detail: { text } }));
  }

  handleDayTaskRemove(event) {
    this.dispatchEvent(new CustomEvent('daytaskremove', { detail: { id: event.currentTarget.dataset.id } }));
  }

  _block = {};
  draft = { days: [] };
  errors = {};
  confirmDelete = false;

  /** The block to edit. A block without an id is a new one. */
  @api
  get block() {
    return this._block;
  }
  set block(value) {
    this._block = value || {};
    this.draft = { ...this._block, days: [...(this._block.days || [])], objectives: [...(this._block.objectives || [])],
      before: [...(this._block.before || [])], after: [...(this._block.after || [])],
      endMode: repeatMode(this._block), repeatCount: this._block.repeatCount || '' };
    this.errors = {};
    this.confirmDelete = false;
  }

  get isNew() {
    return !this._block.id;
  }

  get heading() {
    return this.isNew ? 'New block' : 'Edit block';
  }

  /** aria-invalid per field: 'true' when the field has an error, otherwise absent. */
  get invalid() {
    const out = {};
    for (const k of ['title', 'start', 'end', 'days', 'category', 'applyFrom']) out[k] = this.errors[k] ? 'true' : null;
    return out;
  }

  /** The repeat choice, checked and turned into block fields. */
  get repeat() {
    return resolveRepeat({ ...this.draft, mode: this.draft.endMode });
  }

  get repeatStatusCls() {
    // Red as soon as the choice can't be saved, as on the design.
    return this.repeat.invalid ? 'repeat-status invalid' : 'repeat-status';
  }

  get endOptions() {
    const opt = (mode) => ({ on: this.draft.endMode === mode, off: this.draft.endMode !== mode,
      cls: this.draft.endMode === mode ? 'end-opt on' : 'end-opt' });
    return { date: opt('date'), count: opt('count'), never: opt('never') };
  }

  /** The block as it would be saved, repeat fields resolved. */
  get candidate() {
    const { endMode, startDate, endDate, repeatCount, applyFrom, ...rest } = this.draft;
    return { ...rest, ...this.repeat.fields };
  }

  get applyFromValue() {
    return this.draft.applyFrom || this.applyFrom || this.today || '';
  }

  get applyFromError() {
    const from = this.applyFromValue;
    if (!from) return 'Pick the date the change starts on.';
    if (this.today && from < this.today) return 'Pick today or a later date.';
    return '';
  }

  get blockName() {
    return (this.draft.title || '').trim() || 'this block';
  }

  get startValue() {
    return toTimeInput(this.draft.start);
  }

  get endValue() {
    return toTimeInput(this.draft.end);
  }

  get dayOptions() {
    return WEEK.map((w) => {
      const on = this.draft.days.includes(w.day);
      return { ...w, pressed: String(on), cls: on ? 'chip on' : 'chip' };
    });
  }

  get categoryOptions() {
    const list = [...CATEGORIES];
    if (this.draft.category && !list.includes(this.draft.category)) list.push(this.draft.category);
    return list.map((c) => {
      const { label, color } = categoryInfo(c);
      const selected = c === this.draft.category;
      return { value: c, label, selected, cls: selected ? 'cat on' : 'cat', dotStyle: `background: ${color}` };
    });
  }

  /** Text the inputs show: an unset field is an empty box, not "undefined". */
  get shown() {
    const d = this.draft;
    const text = (/** @type {unknown} */ v) => (v === undefined || v === null ? '' : String(v));
    return { title: text(d.title), detail: text(d.detail), startDate: text(d.startDate), endDate: text(d.endDate), repeatCount: text(d.repeatCount) };
  }

  get askRemarkChecked() {
    return String(!!this.draft.askRemark);
  }

  handleAskRemark() {
    this.draft = { ...this.draft, askRemark: !this.draft.askRemark };
    this.confirmDelete = false;
  }

  /** Reminders are on unless the block says remind: false. */
  get remindOn() {
    return this.draft.remind !== false;
  }

  get remindChecked() {
    return String(this.remindOn);
  }

  handleRemind() {
    this.draft = { ...this.draft, remind: !this.remindOn };
    this.confirmDelete = false;
  }

  /**
   * The Reminder choice: minutes before, or 'alarm'. A choice made in this
   * form wins; otherwise the block's alarm, then its lead time, then 5 minutes.
   * @returns {number | 'alarm'}
   */
  get remindChoice() {
    const v = this.draft.remindBefore;
    if (v === 'alarm') return 'alarm';
    if (v !== undefined && v !== '') return Number(v);
    return this.draft.alarm ? 'alarm' : DEFAULT_REMIND_BEFORE;
  }

  get remindHint() {
    return this.remindChoice === 'alarm'
      ? 'It rings until you dismiss or snooze it, even in quiet hours.'
      : 'A second reminder comes when the block starts.';
  }

  get remindOptions() {
    const current = this.remindChoice;
    return REMIND_OPTIONS.map((o) => ({ ...o, selected: o.value === current }));
  }

  get optionalChecked() {
    return String(!!this.draft.optional);
  }

  /** Overlaps are worked out live, so the warning shows before Save is tapped. */
  get overlaps() {
    if (validateBlock(this.draft).start) return [];
    const short = (d) => WEEK.find((w) => w.day === d).short;
    return findOverlaps(this.blocks || [], this.candidate).map((o) => ({
      ...o,
      text: `${o.title} (${o.range}) on ${o.days.map(short).join(', ')}`
    }));
  }

  get hasOverlaps() {
    return this.overlaps.length > 0;
  }

  get saveLabel() {
    return this.hasOverlaps ? 'Save anyway' : 'Save';
  }

  get deleteLabel() {
    if (!this.confirmDelete) return 'Delete block';
    const from = this.applyFromValue;
    return from && from !== this.today ? `Tap again to delete from ${fmtDayDate(from)}` : 'Tap again to delete';
  }

  handleInput(event) {
    const { name, type } = event.target;
    let value = type === 'checkbox' ? event.target.checked : event.target.value;
    if (name === 'start' || name === 'end') value = fromTimeInput(value, name, this._block[name]);
    this.draft = { ...this.draft, [name]: value };
    if (this.errors[name]) this.errors = { ...this.errors, [name]: undefined };
    this.confirmDelete = false;
  }

  get meetingsChecked() {
    return String(!!this.draft.takesMeetings);
  }

  /** Meetings inside this block become its sub-tasks (RT-58). */
  handleTakesMeetings() {
    this.draft = { ...this.draft, takesMeetings: !this.draft.takesMeetings };
    this.confirmDelete = false;
  }

  handleOptional() {
    this.draft = { ...this.draft, optional: !this.draft.optional };
    this.confirmDelete = false;
  }

  /** Objectives, before and after lists: data-list names which one changed. */
  handleList(event) {
    this.draft = { ...this.draft, [event.currentTarget.dataset.list]: event.detail.items };
    this.confirmDelete = false;
  }

  handleDay(event) {
    const day = Number(event.currentTarget.dataset.day);
    const days = this.draft.days.includes(day)
      ? this.draft.days.filter((d) => d !== day)
      : [...this.draft.days, day].sort((a, b) => a - b);
    this.draft = { ...this.draft, days };
    if (this.errors.days) this.errors = { ...this.errors, days: undefined };
  }

  handleSave(event) {
    event.preventDefault();
    const errors = validateBlock(this.draft);
    if (this.repeat.invalid && !errors.days) errors.repeat = this.repeat.line1;
    if (this.applyFromError) errors.applyFrom = this.applyFromError;
    this.errors = errors;
    if (Object.keys(errors).length) return;
    const block = { ...this.candidate, title: this.draft.title.trim(), optional: !!this.draft.optional };
    if (!block.end) block.end = null;
    if (!block.detail || !block.detail.trim()) delete block.detail;
    for (const k of ['objectives', 'before', 'after']) if (!block[k].length) delete block[k];
    if (!block.askRemark) delete block.askRemark;
    if (!block.takesMeetings) delete block.takesMeetings;
    // Only "off" is stored; the lead time is kept, so switching back restores it.
    if (block.remind !== false) delete block.remind;
    // Only a choice other than the default is stored: alarm: true, or the minutes.
    const choice = this.remindChoice;
    delete block.alarm;
    delete block.remindBefore;
    if (choice === 'alarm') block.alarm = true;
    else if (choice !== DEFAULT_REMIND_BEFORE) block.remindBefore = choice;
    delete block.applyFrom;
    this.dispatchEvent(new CustomEvent('save', { detail: { ...block, applyFrom: this.applyFromValue } }));
  }

  handleDelete() {
    if (!this.confirmDelete) {
      this.confirmDelete = true;
      return;
    }
    if (this.applyFromError) {
      this.errors = { ...this.errors, applyFrom: this.applyFromError };
      this.confirmDelete = false;
      return;
    }
    this.dispatchEvent(new CustomEvent('delete', { detail: { id: this._block.id, applyFrom: this.applyFromValue } }));
  }

  handleCancel() {
    this.dispatchEvent(new CustomEvent('cancel'));
  }
}
