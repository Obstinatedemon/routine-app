import { LightningElement } from 'lwc';
import { SEED } from 'data/seed';
import { getStore } from 'data/store';
import { signOut, watchUser } from 'data/auth';
import { dateKey } from 'data/model';

export default class Shell extends LightningElement {
  // In LWC OSS every class field is reactive: reassigning it re-renders the template.
  now = new Date();
  /** The timetable version in effect today, from the store. */
  schedule = null;
  /** dateKey() the schedule was loaded for; a new day reloads it. */
  loadedFor = '';
  /** The screen on show: 'today', 'fullDay' (opened from Today), 'timetable' or 'tasks'. */
  screen = 'today';
  /** True while the side menu is open. */
  menuOpen = false;
  /** Set when the menu closes, so focus goes back to the menu button. */
  refocusMenuButton = false;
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
    this.screen = 'today';
    this.menuOpen = false;
  }

  renderedCallback() {
    if (!this.refocusMenuButton) return;
    this.refocusMenuButton = false;
    const button = this.template.querySelector('.menu');
    if (button) button.focus();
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

  handleMenu() {
    this.menuOpen = true;
  }

  closeMenu() {
    this.menuOpen = false;
    this.refocusMenuButton = true;
  }

  handleNavigate(event) {
    this.screen = event.detail.screen;
    this.closeMenu();
  }

  handleBackToToday() {
    this.screen = 'today';
  }

  handleFullDay() {
    this.screen = 'fullDay';
  }

  async handleSignOut() {
    this.menuOpen = false;
    try {
      await signOut();
    } catch (e) {
      console.error(e);
    }
  }

  get menuExpanded() {
    return this.menuOpen ? 'true' : 'false';
  }

  get isCheckingUser() {
    return this.user === undefined;
  }

  get isSignedOut() {
    return this.user === null;
  }

  get todayKey() {
    return dateKey(this.now);
  }

  get isToday() {
    return this.screen === 'today';
  }

  get isTimetable() {
    return this.screen === 'timetable';
  }

  get isFullDay() {
    return this.screen === 'fullDay';
  }

  get isTasks() {
    return this.screen === 'tasks';
  }

  /** The menu item to highlight: the full day belongs to Today. */
  get menuCurrent() {
    return this.screen === 'fullDay' ? 'today' : this.screen;
  }

  /** The full day is titled by its date, as on the design. */
  get title() {
    if (this.isTimetable) return 'Week timetable';
    if (this.isTasks) return 'Tasks';
    if (this.isFullDay) return this.dateLabel;
    return 'Today';
  }

  get dateLabel() {
    return this.now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  /** Today shows the date in its clock card; other views show it above the title. */
  get showDate() {
    return !this.isToday && !this.isFullDay;
  }
}
