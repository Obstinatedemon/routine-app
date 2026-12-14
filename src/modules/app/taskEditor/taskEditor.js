import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import {
  CATEGORIES, TASK_REMINDERS, blocksForDate, categoryInfo, checkTaskTimes, dateKey, placeTask
} from 'data/model';

const SCOPES = [
  { value: 'block', label: 'Block' },
  { value: 'day', label: 'Day' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
  { value: 'global', label: 'Anytime' }
];

const pad = (n) => String(n).padStart(2, '0');
const hhmm = (min) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;
const noonOf = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};

/**
 * Create or edit a task (RT-55), from the TaskEditor design: title, category,
 * the level it belongs to (or a block of that day), all day or start and end,
 * a reminder, before and after lists, the remark prompt and remarks. Saves
 * through the store and fires `close`.
 */
export default class TaskEditor extends LightningElement {
  /** The task to edit, or a new one from newTask(). */
  @api task;
  /** True for a task not saved yet. */
  @api isNew = false;
  /** The timetable, for the blocks of the start day. */
  @api schedule;
  /** The day a new task is for. */
  @api now = new Date();

  f = null;
  beforeText = '';
  afterText = '';
  showErrors = false;

  connectedCallback() {
    const t = this.task || {};
    const day = t.date || t.startDate || (t.scope === 'day' && t.scopeKey) || dateKey(this.now);
    // A new task starts on the next half hour, for half an hour.
    const next = Math.min(Math.ceil((this.now.getHours() * 60 + this.now.getMinutes() + 1) / 30) * 30, 23 * 60);
    this.f = {
      text: t.text || '',
      category: t.category || 'personal',
      scope: t.scope || 'day',
      blockKey: t.blockKey || '',
      allDay: this.isNew ? false : Boolean(t.allDay || (t.startDate && !t.startTime)),
      startDate: t.startDate || day,
      startTime: t.startTime || (this.isNew ? hhmm(next) : ''),
      endDate: t.endDate || t.startDate || day,
      endTime: t.endTime || (this.isNew ? hhmm(next + 30) : ''),
      remind: t.remind || 'both',
      before: [...(t.before || [])],
      after: [...(t.after || [])],
      askRemark: Boolean(t.askRemark),
      remark: t.remark || ''
    };
    // An old task with no times: a date is all it has.
    if (!this.isNew && !t.startDate && t.scope !== 'global') this.f.allDay = true;
  }

  get canDelete() {
    return !this.isNew;
  }

  get heading() {
    return this.isNew ? 'New task' : 'Edit task';
  }

  get categories() {
    return CATEGORIES.filter((c) => c !== 'sleep').map((c) => {
      const { label, color } = categoryInfo(c);
      const on = this.f.category === c;
      return { value: c, label, checked: String(on), cls: on ? 'cat on' : 'cat', dot: `background: ${color}` };
    });
  }

  get scopes() {
    return SCOPES.map((s) => ({ ...s, checked: String(this.f.scope === s.value), cls: this.f.scope === s.value ? 'seg on' : 'seg' }));
  }

  get isBlock() {
    return this.f.scope === 'block';
  }

  get hasDates() {
    return this.f.scope !== 'global';
  }

  get timeCols() {
    return this.hasTimes ? 'cols2' : 'cols1';
  }

  get hasTimes() {
    return this.hasDates && !this.f.allDay;
  }

  /** Real blocks on the start day, to add the task to. */
  get blockOptions() {
    if (!this.schedule || !/^\d{4}-\d{2}-\d{2}$/.test(this.f.startDate)) return [];
    return blocksForDate(this.schedule, noonOf(this.f.startDate))
      .filter((b) => b.id)
      .map((b) => ({ value: b.key, label: `${b.title} · ${b.range}`, selected: b.key === this.f.blockKey }));
  }

  get chosenBlock() {
    const options = this.blockOptions;
    return (options.find((o) => o.selected) || options[0] || { value: '' }).value;
  }

  get noBlocks() {
    return this.isBlock && !this.blockOptions.length;
  }

  get check() {
    return this.hasDates ? checkTaskTimes(this.f) : { ok: true, line1: 'Any time', line2: 'No date or time.' };
  }

  get statusCls() {
    return this.check.ok ? 'status' : 'status invalid';
  }

  get titleMissing() {
    return !this.f.text.trim();
  }

  get invalid() {
    return !this.check.ok || this.titleMissing || this.noBlocks;
  }

  get titleError() {
    return this.showErrors && this.titleMissing ? 'Give the task a title.' : '';
  }

  get reminderOptions() {
    return TASK_REMINDERS.map((r) => ({ ...r, selected: r.value === this.f.remind }));
  }

  get allDayChecked() {
    return String(this.f.allDay);
  }

  get askChecked() {
    return String(this.f.askRemark);
  }

  get beforeRows() {
    return this.f.before.map((text, i) => ({ key: `b${i}`, i, text, label: `Remove ${text}` }));
  }

  get afterRows() {
    return this.f.after.map((text, i) => ({ key: `a${i}`, i, text, label: `Remove ${text}` }));
  }

  set(patch) {
    this.f = { ...this.f, ...patch };
  }

  handleText(event) {
    this.set({ text: event.target.value });
  }

  handleCategory(event) {
    this.set({ category: event.currentTarget.dataset.value });
  }

  handleScope(event) {
    this.set({ scope: event.currentTarget.dataset.value });
  }

  handleBlock(event) {
    this.set({ blockKey: event.target.value });
  }

  handleAllDay() {
    this.set({ allDay: !this.f.allDay });
  }

  handleField(event) {
    const { name, value } = event.target;
    const patch = { [name]: value };
    // Moving the start date takes a same-day end along with it.
    if (name === 'startDate' && this.f.endDate === this.f.startDate) patch.endDate = value;
    this.set(patch);
  }

  handleRemind(event) {
    this.set({ remind: event.target.value });
  }

  handleAsk() {
    this.set({ askRemark: !this.f.askRemark });
  }

  handleRemark(event) {
    this.set({ remark: event.target.value });
  }

  handleListInput(event) {
    this[event.target.name] = event.target.value;
  }

  handleListAdd(event) {
    const list = event.currentTarget.dataset.list;
    const field = `${list}Text`;
    const text = (this[field] || '').trim();
    if (!text) return;
    this.set({ [list]: [...this.f[list], text] });
    this[field] = '';
    const input = this.template.querySelector(`input[name="${field}"]`);
    if (input) input.value = '';
  }

  handleListRemove(event) {
    const { list, i } = event.currentTarget.dataset;
    this.set({ [list]: this.f[list].filter((_, j) => j !== Number(i)) });
  }

  async handleSave(event) {
    if (event) event.preventDefault();
    this.showErrors = true;
    if (this.invalid) return;
    const f = this.f;
    const base = { ...this.task, text: f.text.trim(), category: f.category, remind: f.remind,
      before: f.before, after: f.after, askRemark: f.askRemark, remark: f.remark.trim() };
    if (this.hasDates) {
      Object.assign(base, { allDay: f.allDay, startDate: f.startDate, endDate: f.endDate,
        startTime: f.allDay ? '' : f.startTime, endTime: f.allDay ? '' : f.endTime });
    } else {
      Object.assign(base, { allDay: false, startDate: '', endDate: '', startTime: '', endTime: '' });
    }
    const item = placeTask(base, f.scope, this.now, this.isBlock ? this.chosenBlock : undefined);
    await getStore().saveItem(item);
    this.dispatchEvent(new CustomEvent('close'));
  }

  async handleDelete() {
    await getStore().saveItem({ ...this.task, deleted: true });
    this.dispatchEvent(new CustomEvent('close'));
  }

  handleCancel() {
    this.dispatchEvent(new CustomEvent('close'));
  }
}
