import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import {
  HORIZONS,
  currentProgress,
  isCheckGoal,
  newGoal,
  percentDone,
  progressText,
  stepProgress,
  validateGoal,
  withProgress
} from 'data/goals';

/**
 * Goals (RT-17, RT-18): daily, monthly and long-term goals with a progress bar,
 * − / + counters, or a checkbox for a yes/no goal. Every change saves at once
 * through the store. Fires `close` for the back button.
 */
export default class Goals extends LightningElement {
  /** The shell's clock: which day and month progress counts for. */
  @api now = new Date();

  /** @type {import('data/model').Goal[]} */
  goals = [];
  loaded = false;
  error = '';
  /** The form: null when closed, else the values being edited. */
  form = null;
  formError = '';
  unsubscribe;

  connectedCallback() {
    this.load();
    this.unsubscribe = getStore().subscribe('goals', () => this.load());
  }

  disconnectedCallback() {
    if (this.unsubscribe) this.unsubscribe();
  }

  async load() {
    try {
      const lists = await Promise.all(HORIZONS.map((h) => getStore().listGoals(h.value)));
      this.goals = lists.flat();
      this.error = '';
    } catch (e) {
      console.error('Goals', e);
      this.error = 'Couldn’t load your goals. Check your connection and try again.';
    }
    this.loaded = true;
  }

  get isEmpty() {
    return this.loaded && !this.error && this.goals.length === 0;
  }

  /** One section per horizon that has goals, by name. */
  get sections() {
    const now = this.now;
    return HORIZONS.map((h) => ({
      value: h.value,
      label: h.label,
      headingId: `goals-${h.value}`,
      goals: this.goals
        .filter((g) => g.horizon === h.value)
        .sort((a, b) => (a.title || '').localeCompare(b.title || ''))
        .map((g) => {
          const pct = percentDone(g, now);
          const check = isCheckGoal(g);
          const done = currentProgress(g, now) >= 1;
          return {
            id: g.id,
            title: g.title,
            text: progressText(g, now),
            pct,
            check,
            counter: !check,
            checked: String(done),
            className: `goal${pct >= 100 ? ' reached' : ''}`,
            fillStyle: `width: ${pct}%`,
            lessLabel: `Less: ${g.title}`,
            moreLabel: `More: ${g.title}`,
            editLabel: `Edit ${g.title}`,
            lessDisabled: currentProgress(g, now) <= 0
          };
        })
    })).filter((s) => s.goals.length);
  }

  find(id) {
    return this.goals.find((g) => g.id === id);
  }

  /** Show the change at once, then save it. */
  save(goal) {
    this.goals = this.goals.some((g) => g.id === goal.id)
      ? this.goals.map((g) => (g.id === goal.id ? goal : g)).filter((g) => !g.deleted)
      : [...this.goals, goal];
    getStore()
      .saveGoal(goal)
      .catch((e) => {
        console.error('Goals', e);
        this.error = 'Couldn’t save that change. Check your connection and try again.';
      });
  }

  step(event, by) {
    const goal = this.find(event.currentTarget.dataset.id);
    if (goal) this.save(stepProgress(goal, by, this.now));
  }

  handleLess(event) {
    this.step(event, -1);
  }

  handleMore(event) {
    this.step(event, 1);
  }

  handleCheck(event) {
    const goal = this.find(event.currentTarget.dataset.id);
    if (goal) this.save(withProgress(goal, currentProgress(goal, this.now) >= 1 ? 0 : 1, this.now));
  }

  // ---- Add / edit form ----

  get isEditing() {
    return Boolean(this.form && this.form.id);
  }

  get formTitle() {
    return this.isEditing ? 'Edit goal' : 'New goal';
  }

  get horizonOptions() {
    const current = this.form && this.form.horizon;
    return HORIZONS.map((h) => ({ value: h.value, label: h.option, selected: h.value === current }));
  }

  get progressLabel() {
    const h = this.form && this.form.horizon;
    return h === 'daily' ? 'Done so far today' : h === 'monthly' ? 'Done so far this month' : 'Done so far';
  }

  handleAdd() {
    this.form = { id: '', horizon: 'daily', title: '', target: 1, unit: '', progress: 0 };
    this.formError = '';
  }

  handleEdit(event) {
    const goal = this.find(event.currentTarget.dataset.id);
    if (!goal) return;
    const { id, horizon, title, target, unit } = goal;
    this.form = { id, horizon, title, target, unit, progress: currentProgress(goal, this.now) };
    this.formError = '';
  }

  handleField(event) {
    const { name, value } = event.target;
    this.form = { ...this.form, [name]: name === 'target' || name === 'progress' ? (value === '' ? '' : Number(value)) : value };
  }

  handleSave(event) {
    event.preventDefault();
    const f = this.form;
    this.formError = validateGoal(f);
    if (this.formError) return;
    if (f.id) {
      const old = this.find(f.id);
      const edited = { ...old, horizon: f.horizon, title: f.title.trim(), unit: (f.unit || '').trim(), target: Number(f.target) };
      this.save(withProgress(edited, f.progress, this.now));
    } else {
      this.save(newGoal(f, this.now));
    }
    this.form = null;
  }

  handleCancel() {
    this.form = null;
  }

  handleDelete() {
    const old = this.find(this.form.id);
    if (old) this.save({ ...old, deleted: true });
    this.form = null;
  }

  handleBack() {
    this.dispatchEvent(new CustomEvent('close'));
  }
}
