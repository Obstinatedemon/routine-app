import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import { DEFAULT_WEEK_START, addDays, blocksForDate, dateKey, plansByDate } from 'data/model';
import { addMeetingTask, meetingRows, meetingTaskIds, setPlacement } from 'data/meetings';

const noonOf = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};
const dayFmt = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'short' });
const shortFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });

/**
 * All meetings, a week at a time (RT-103): earlier and coming weeks, by day,
 * with Join, where each one shows, and "Add as task". Read-only: calendars
 * are never changed.
 */
export default class Meetings extends LightningElement {
  @api now;

  weekOffset = 0;
  weekStart = DEFAULT_WEEK_START;
  meetings = [];
  versions = [];
  plans = new Map();
  withTask = new Set();
  loaded = false;
  error = '';
  announcement = '';
  unsubscribe;

  connectedCallback() {
    const store = getStore();
    const offs = [
      store.subscribe('meetings', () => this.load()),
      store.subscribe('items', () => this.load()),
      store.subscribe('scheduleVersions', () => this.load())
    ];
    this.unsubscribe = () => offs.forEach((off) => off());
    this.load();
  }

  disconnectedCallback() {
    if (this.unsubscribe) this.unsubscribe();
  }

  get today() {
    return dateKey(this.now || new Date());
  }

  get firstDay() {
    const back = (noonOf(this.today).getDay() - this.weekStart + 7) % 7;
    return addDays(this.today, this.weekOffset * 7 - back);
  }

  get lastDay() {
    return addDays(this.firstDay, 6);
  }

  async load() {
    const store = getStore();
    const [from, to] = [this.firstDay, this.lastDay];
    try {
      const settings = await store.getSettings();
      const start = settings && Number.isInteger(settings.weekStart) ? settings.weekStart : DEFAULT_WEEK_START;
      if (start !== this.weekStart) {
        this.weekStart = start;
        return this.load();
      }
      const [meetings, versions, plans, withTask] = await Promise.all([
        store.listMeetings(from, to),
        store.listSchedules(),
        store.listDayPlans(from, to),
        meetingTaskIds(store, from, to)
      ]);
      if (from !== this.firstDay) return undefined;
      this.meetings = meetings.filter((m) => !m.deleted);
      this.versions = versions.filter((v) => !v.deleted);
      this.plans = plansByDate(plans);
      this.withTask = withTask;
      this.error = '';
    } catch (e) {
      console.error('Meetings', e);
      this.error = 'Couldn’t load your meetings. Check your connection and try again.';
    }
    this.loaded = true;
    return undefined;
  }

  // ---- Week navigation ----

  get weekLabel() {
    if (this.weekOffset === 0) return 'This week';
    if (this.weekOffset === 1) return 'Next week';
    if (this.weekOffset === -1) return 'Last week';
    return `${shortFmt.format(noonOf(this.firstDay))} – ${shortFmt.format(noonOf(this.lastDay))}`;
  }

  get rangeLabel() {
    return `${shortFmt.format(noonOf(this.firstDay))} – ${shortFmt.format(noonOf(this.lastDay))}`;
  }

  get notThisWeek() {
    return this.weekOffset !== 0;
  }

  handlePrev() {
    this.weekOffset -= 1;
    this.load();
  }

  handleNext() {
    this.weekOffset += 1;
    this.load();
  }

  handleThisWeek() {
    this.weekOffset = 0;
    this.load();
  }

  // ---- Days ----

  get count() {
    return this.meetings.length;
  }

  get countLabel() {
    const n = this.count;
    return n === 1 ? '1 meeting' : `${n} meetings`;
  }

  get isEmpty() {
    return this.loaded && !this.error && this.count === 0;
  }

  blocksOn(key) {
    const version = this.versions.filter((v) => v.effectiveFrom <= key).pop();
    return version ? blocksForDate(version, noonOf(key), this.plans.get(key) || null) : [];
  }

  get days() {
    const out = [];
    for (let i = 0; i < 7; i++) {
      const key = addDays(this.firstDay, i);
      const list = this.meetings.filter((m) => m.date === key);
      if (!list.length) continue;
      const rows = meetingRows(list, this.blocksOn(key));
      const byId = new Map(list.map((m) => [m.id, m]));
      out.push({
        key,
        label: key === this.today ? `Today · ${shortFmt.format(noonOf(key))}` : dayFmt.format(noonOf(key)),
        cls: key === this.today ? 'day today' : key < this.today ? 'day past' : 'day',
        items: rows.map((r) => {
          const m = byId.get(r.id);
          const added = this.withTask.has(r.id);
          return {
            ...r,
            account: m.account || '',
            cls: r.hidden ? 'meet hidden' : 'meet',
            added,
            canAdd: !added,
            addLabel: `Add “${r.title}” as a task`
          };
        })
      });
    }
    return out;
  }

  async handleAddTask(event) {
    const m = this.meetings.find((x) => x.id === event.currentTarget.dataset.id);
    if (!m) return;
    try {
      await addMeetingTask(getStore(), m);
      this.withTask = new Set([...this.withTask, m.id]);
      this.announcement = `Added “${m.title}” to your tasks.`;
    } catch (e) {
      console.error('Meeting task', e);
      this.error = 'Couldn’t add that task. Try again.';
    }
  }

  async handlePlacement(event) {
    const m = this.meetings.find((x) => x.id === event.target.dataset.id);
    if (m) await setPlacement(getStore(), m, event.target.value);
  }
}
