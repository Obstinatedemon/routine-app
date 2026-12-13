import { LightningElement } from 'lwc';
import { SEED } from 'data/seed';
import { getStore } from 'data/store';
import { blocksForDate, currentAndNext, dateKey, dayDetails, fmtDuration } from 'data/model';

const TABS = [
  { id: 'today', label: 'Today' },
  { id: 'goals', label: 'Goals' },
  { id: 'notes', label: 'Notes' },
  { id: 'stats', label: 'Stats' }
];

const NO_STATE = { current: null, next: null, secondsLeft: 0, secondsToNext: 0, progress: 0 };

export default class Shell extends LightningElement {
  // In LWC OSS every class field is reactive: reassigning it re-renders the template.
  tab = 'today';
  now = new Date();
  /** The timetable version in effect today, from the store. */
  schedule = null;
  /** dateKey() the schedule was loaded for; a new day reloads it. */
  loadedFor = '';
  /** True while the timetable editor is open. */
  editingTimetable = false;
  timer;
  unsubscribe;

  // Same lifecycle hooks as on the platform.
  connectedCallback() {
    const store = getStore();
    // Any saved timetable change re-reads the schedule, so Today updates at once.
    this.unsubscribe = store.subscribe('scheduleVersions', () => this.load());
    this.init(store);
    this.timer = setInterval(() => {
      this.now = new Date(); // a new object -> LWC sees the change -> countdown updates
      if (dateKey(this.now) !== this.loadedFor) this.load(); // past midnight: today's version
    }, 1000);
  }

  disconnectedCallback() {
    clearInterval(this.timer); // always clean up timers, or they leak
    if (this.unsubscribe) this.unsubscribe();
  }

  /** First run saves the starter timetable; after that it reads what is stored. */
  async init(store) {
    const today = dateKey(new Date());
    this.loadedFor = today;
    this.schedule = await store.ensureSchedule(today, SEED);
  }

  async load() {
    const today = dateKey(new Date());
    this.loadedFor = today;
    this.schedule = await getStore().getSchedule(today);
  }

  handleTab(event) {
    this.tab = event.currentTarget.dataset.id;
    this.editingTimetable = false;
  }

  handleEditTimetable() {
    this.editingTimetable = true;
  }

  handleCloseTimetable() {
    this.editingTimetable = false;
  }

  get todayKey() {
    return dateKey(this.now);
  }

  get state() {
    if (!this.schedule) return NO_STATE;
    return currentAndNext(blocksForDate(this.schedule, this.now), this.now);
  }

  get isToday() {
    return this.tab === 'today' && !this.editingTimetable;
  }

  get isTimetable() {
    return this.tab === 'today' && this.editingTimetable;
  }

  get title() {
    return this.isTimetable ? 'Timetable' : TABS.find((t) => t.id === this.tab).label;
  }

  get dateLabel() {
    return this.now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  get current() {
    return this.state.current;
  }

  get next() {
    return this.state.next;
  }

  get timeLeft() {
    return fmtDuration(this.state.secondsLeft);
  }

  get timeToNext() {
    return fmtDuration(this.state.secondsToNext);
  }

  get barStyle() {
    return `width:${Math.round(this.state.progress * 100)}%`;
  }

  get details() {
    return this.schedule ? dayDetails(this.schedule, this.now) : [];
  }

  // Templates can't evaluate expressions, so derived UI state lives in getters.
  get tabList() {
    return TABS.map((t) => ({
      ...t,
      cls: t.id === this.tab ? 'tab active' : 'tab',
      ariaCurrent: t.id === this.tab ? 'page' : null
    }));
  }
}
