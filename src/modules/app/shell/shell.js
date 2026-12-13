import { LightningElement } from 'lwc';
import { SEED } from 'data/seed';
import { getStore } from 'data/store';
import { signOut, watchUser } from 'data/auth';
import { dateKey } from 'data/model';

const TABS = [
  { id: 'today', label: 'Today' },
  { id: 'goals', label: 'Goals' },
  { id: 'notes', label: 'Notes' },
  { id: 'stats', label: 'Stats' }
];

export default class Shell extends LightningElement {
  // In LWC OSS every class field is reactive: reassigning it re-renders the template.
  tab = 'today';
  now = new Date();
  /** The timetable version in effect today, from the store. */
  schedule = null;
  /** dateKey() the schedule was loaded for; a new day reloads it. */
  loadedFor = '';
  /** Which view of the Today tab is open: 'today', 'timetable' or 'fullDay'. */
  todayView = 'today';
  /** undefined until Firebase says who is signed in, then a user or null. */
  user = undefined;
  timer;
  unsubscribe;
  stopWatchingUser;

  // Same lifecycle hooks as on the platform.
  connectedCallback() {
    // watchUser points getStore() at the account before calling back, so the
    // data is only loaded, and the screens only built, after that.
    this.stopWatchingUser = watchUser((user) => {
      this.stopData();
      this.user = user;
      if (user) this.startData();
    });
    this.timer = setInterval(() => {
      this.now = new Date(); // a new object -> LWC sees the change -> countdown updates
      if (this.user && dateKey(this.now) !== this.loadedFor) this.load(); // past midnight: today's version
    }, 1000);
  }

  disconnectedCallback() {
    clearInterval(this.timer); // always clean up timers, or they leak
    this.stopData();
    if (this.stopWatchingUser) this.stopWatchingUser();
  }

  startData() {
    const store = getStore();
    // Any saved timetable change re-reads the schedule, so Today updates at once.
    this.unsubscribe = store.subscribe('scheduleVersions', () => this.load());
    this.init(store);
  }

  stopData() {
    if (this.unsubscribe) this.unsubscribe();
    this.unsubscribe = undefined;
    this.schedule = null;
    this.loadedFor = '';
    this.tab = 'today';
    this.todayView = 'today';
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
    this.todayView = 'today';
  }

  handleEditTimetable() {
    this.todayView = 'timetable';
  }

  handleCloseTimetable() {
    this.todayView = 'today';
  }

  handleFullDay() {
    this.todayView = 'fullDay';
  }

  handleCloseFullDay() {
    this.todayView = 'today';
  }

  async handleSignOut() {
    try {
      await signOut();
    } catch (e) {
      console.error(e);
    }
  }

  get isCheckingUser() {
    return this.user === undefined;
  }

  get isSignedOut() {
    return this.user === null;
  }

  get accountLabel() {
    return this.user ? this.user.email || this.user.name : '';
  }

  get todayKey() {
    return dateKey(this.now);
  }

  get isToday() {
    return this.tab === 'today' && this.todayView === 'today';
  }

  get isTimetable() {
    return this.tab === 'today' && this.todayView === 'timetable';
  }

  get isFullDay() {
    return this.tab === 'today' && this.todayView === 'fullDay';
  }

  /** The full day is titled by its date, as on the design. */
  get title() {
    if (this.isTimetable) return 'Timetable';
    if (this.isFullDay) return this.dateLabel;
    return TABS.find((t) => t.id === this.tab).label;
  }

  get dateLabel() {
    return this.now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  /** Today shows the date in its clock card; other views show it above the title. */
  get showDate() {
    return !this.isToday && !this.isFullDay;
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
