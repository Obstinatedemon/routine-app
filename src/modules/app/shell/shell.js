import { LightningElement } from 'lwc';
import { getStore } from 'data/store';
import { syncPhoneMeetings } from 'data/meetings';
import { syncWebMeetings } from 'data/webCalendars';
import { signOut, watchUser } from 'data/auth';
import { dateKey, setCategories, todayKey as dayKeyOf } from 'data/model';
import { checkLaptopReminders, onReminderTap, syncReminders } from 'data/reminders';
import { leaveApp, onBackButton } from 'data/device';

/** A swipe right from the left edge this far opens the menu (RT-77). */
const EDGE_OPEN_PX = 40;
/** How far from the left edge such a swipe may start. */
const EDGE_START_PX = 72;

export default class Shell extends LightningElement {
  // In LWC OSS every class field is reactive: reassigning it re-renders the template.
  now = new Date();
  /** The timetable version in effect today, from the store. */
  schedule = null;
  /** dateKey() the schedule was loaded for; a new day reloads it. */
  loadedFor = '';
  /** The screen on show: 'today', 'fullDay' (opened from Today), 'timetable', 'tasks', 'goals', 'history', 'historyDay' or 'settings'. */
  screen = 'today';
  /** True while the side menu is open. */
  menuOpen = false;
  /** Set when the menu closes, so focus goes back to the menu button. */
  refocusMenuButton = false;
  /** undefined until Firebase says who is signed in, then a user or null. */
  user = undefined;
  timer;
  unsubscribe;
  unsubscribeLogs;
  unsubscribeSettings;
  unsubscribePlans;
  unsubscribeItems;
  unsubscribeNotes;
  /** Unread notifications (RT-71), for the bell on Today. */
  unreadCount = 0;
  /** The past day opened from History (dateKey). */
  historyDate = '';
  syncTimer;
  stopReminderTap;
  stopBackButton;
  stopWatchingUser;
  // Back in front (from Android settings or after a while away): plan again.
  onVisible = () => {
    if (document.visibilityState === 'visible' && this.user) {
      this.queueReminderSync();
      this.queueMeetingSync();
    }
  };

  // Same lifecycle hooks as on the platform.
  connectedCallback() {
    // watchUser points getStore() at the account before calling back, so the
    // data is only loaded, and the screens only built, after that.
    this.stopWatchingUser = watchUser((user) => {
      this.stopData();
      this.user = user;
      if (user) this.startData();
    });
    // Tapping a reminder opens Today.
    // Android's Back button steps back through the app instead of closing it (RT-76).
    this.stopBackButton = onBackButton(() => this.handleBackButton());
    this.stopReminderTap = onReminderTap(() => {
      this.screen = 'today';
      this.menuOpen = false;
    });
    document.addEventListener('visibilitychange', this.onVisible);
    this.timer = setInterval(() => {
      this.now = new Date(); // a new object -> LWC sees the change -> countdown updates
      if (this.user && dayKeyOf(this.now) !== this.loadedFor) this.load(); // past midnight: today's version
      // Laptop reminders (RT-31): a check every half minute while the web app runs.
      if (this.user && this.now.getSeconds() % 30 === 0) checkLaptopReminders(getStore(), this.now).catch((e) => console.error('Laptop reminders', e));
    }, 1000);
  }

  disconnectedCallback() {
    clearInterval(this.timer); // always clean up timers, or they leak
    document.removeEventListener('visibilitychange', this.onVisible);
    clearTimeout(this.syncTimer);
    if (this.stopReminderTap) this.stopReminderTap();
    if (this.stopBackButton) this.stopBackButton();
    this.stopData();
    if (this.stopWatchingUser) this.stopWatchingUser();
  }

  startData() {
    const store = getStore();
    // Any saved timetable change re-reads the schedule, so Today updates at once.
    this.unsubscribe = store.subscribe('scheduleVersions', () => this.load());
    // Marking a block done or skipped cancels its remaining reminder.
    this.unsubscribeLogs = store.subscribe('blockLogs', () => this.queueReminderSync());
    // New quiet hours apply at once.
    // Quiet hours may have changed: plan reminders again.
    this.unsubscribeSettings = store.subscribe('settings', () => { this.applyCategories(); this.queueReminderSync(); this.queueMeetingSync(); });
    this.applyCategories();
    this.askProfile();
    this.queueReminderSync();
    this.queueMeetingSync(0);
    // A block swapped for one day (RT-54) reminds at its new time.
    this.unsubscribePlans = store.subscribe('dayPlans', () => this.queueReminderSync());
    // A task with times (RT-55) reminds too: plan again when tasks change.
    this.unsubscribeItems = store.subscribe('items', () => this.queueReminderSync());
    // Reminders that fired are recorded on sync: the bell counts the unread ones.
    this.unsubscribeNotes = store.subscribe('notifications', () => this.loadUnread());
    this.loadUnread();
    this.init(store);
  }

  stopData() {
    if (this.unsubscribe) this.unsubscribe();
    this.unsubscribe = undefined;
    if (this.unsubscribeLogs) this.unsubscribeLogs();
    this.unsubscribeLogs = undefined;
    if (this.unsubscribeSettings) this.unsubscribeSettings();
    this.unsubscribeSettings = undefined;
    if (this.unsubscribePlans) this.unsubscribePlans();
    this.unsubscribePlans = undefined;
    if (this.unsubscribeItems) this.unsubscribeItems();
    this.unsubscribeItems = undefined;
    if (this.unsubscribeNotes) this.unsubscribeNotes();
    this.unsubscribeNotes = undefined;
    clearTimeout(this.syncTimer);
    this.schedule = null;
    this.loadedFor = '';
    this.screen = 'today';
    this.menuOpen = false;
  }

  renderedCallback() {
    // The browser tab names the screen, as on the web app (RT-29).
    const tab = this.user ? `${this.title} · Routine` : 'Routine';
    if (document.title !== tab) document.title = tab;
    if (!this.refocusMenuButton) return;
    this.refocusMenuButton = false;
    const button = this.template.querySelector('.menu');
    if (button) button.focus();
  }

  /** First run saves an empty timetable (RT-47); after that it reads what is stored. */
  async init(store) {
    const today = dayKeyOf(new Date());
    this.loadedFor = today;
    this.schedule = await store.ensureSchedule(today);
    this.queueReminderSync();
  }

  async load() {
    const today = dayKeyOf(new Date());
    this.loadedFor = today;
    this.schedule = await getStore().getSchedule(today);
    this.queueReminderSync();
  }

  /**
   * Read the phone's chosen calendars again shortly (RT-35); only the Android
   * app does, other devices see the stored meetings.
   * @param {number} [delay]
   */
  queueMeetingSync(delay = 2000) {
    clearTimeout(this.meetingTimer);
    this.meetingTimer = setTimeout(() => {
      syncPhoneMeetings(getStore()).catch((e) => console.error('Meetings', e));
      syncWebMeetings(getStore()).catch((e) => console.error('Web meetings', e));
    }, delay);
  }

  /**
   * Plan reminders again shortly. Several changes in a row (an edit that saves
   * two versions, a sync burst) lead to one plan.
   * @param {number} [delay]
   */
  queueReminderSync(delay = 1500) {
    clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      syncReminders(getStore()).catch((e) => console.error('Reminders', e));
    }, delay);
  }

  handleRemindersChanged() {
    this.queueReminderSync(0);
  }

  handleMenu() {
    this.menuOpen = true;
  }

  // ---- Swipe right from the left edge opens the menu (RT-77) ----

  /** Where an edge swipe started, while one is under way. */
  edgeStart = null;

  /**
   * Only a touch that starts near the left edge can open the menu. Android keeps
   * the outermost strip for its Back gesture, so this reaches a little further in;
   * taps there still reach the buttons underneath.
   */
  handleEdgeDown(event) {
    this.edgeStart = !this.menuOpen && event.clientX <= EDGE_START_PX ? { x: event.clientX, y: event.clientY } : null;
  }

  handleEdgeMove(event) {
    const s = this.edgeStart;
    if (!s) return;
    const dx = event.clientX - s.x;
    if (dx >= EDGE_OPEN_PX && dx > Math.abs(event.clientY - s.y)) {
      this.edgeStart = null;
      this.handleMenu();
    }
  }

  handleEdgeEnd() {
    this.edgeStart = null;
  }

  closeMenu() {
    this.menuOpen = false;
    this.refocusMenuButton = true;
  }

  /** A question to put in the Assistant box (a check-in's "Open chat"). */
  assistantDraft = '';

  handleNavigate(event) {
    this.assistantDraft = event.detail.draft || '';
    this.screen = event.detail.screen;
    this.closeMenu();
  }

  /** History: a tapped day opens its blocks. */
  handleOpenDay(event) {
    this.historyDate = event.detail.date;
    this.screen = 'historyDay';
  }

  handleBackToHistory() {
    this.screen = 'history';
  }

  get historyDateLabel() {
    const [y, m, d] = this.historyDate.split('-').map(Number);
    return new Date(y, m - 1, d, 12).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  handleBackToToday() {
    this.screen = 'today';
  }

  /**
   * Back: closes the menu, then whatever the screen has open (an editor, a
   * form), then the screen itself. On Today, or the sign-in screen, it leaves the app.
   */
  handleBackButton() {
    if (this.menuOpen) {
      this.closeMenu();
      return;
    }
    if (this.user && this.screen !== 'today') {
      const screen = this.template.querySelector('app-timetable, app-task-lists, app-goals, app-day-list');
      if (screen && typeof screen.back === 'function' && screen.back()) return;
      if (this.screen === 'historyDay') this.handleBackToHistory();
      else if (this.screen === 'profile') this.handleProfileClose();
      else this.handleBackToToday();
      return;
    }
    leaveApp();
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
    return dayKeyOf(this.now);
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

  /** Unread in the last 30 days: older ones aren't worth a badge. */
  async loadUnread() {
    try {
      const d = this.now;
      const from = dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 30, 12));
      const list = await getStore().listNotifications(from, dateKey(d));
      this.unreadCount = list.filter((n) => !n.read).length;
    } catch (e) {
      console.error('Notifications', e);
    }
  }

  get hasUnread() {
    return this.unreadCount > 0;
  }

  get unreadBadge() {
    return this.unreadCount > 9 ? '9+' : String(this.unreadCount);
  }

  get bellLabel() {
    return this.unreadCount ? `Notifications, ${this.unreadCount} unread` : 'Notifications';
  }

  /** The owner's categories from Settings, for every screen (RT-90). */
  async applyCategories() {
    try {
      const settings = await getStore().getSettings();
      setCategories(settings && settings.categories);
    } catch (e) {
      console.error('Categories', e);
    }
  }

  /** Shown once after signing in, until saved or skipped (RT-93). */
  profileFirst = false;

  async askProfile() {
    try {
      const settings = await getStore().getSettings();
      if (settings && (settings.profile || settings.profileAsked)) return;
      this.profileFirst = true;
      this.screen = 'profile';
    } catch (e) {
      console.error('Profile', e);
    }
  }

  handleProfile() {
    this.profileFirst = false;
    this.screen = 'profile';
  }

  /** Saved, skipped or left: the first time goes on to Today, otherwise back to Settings. */
  handleProfileClose() {
    this.screen = this.profileFirst ? 'today' : 'settings';
    this.profileFirst = false;
  }

  get isProfile() {
    return this.screen === 'profile';
  }

  /** Search opens from its icon on Today (RT-89). */
  handleSearch() {
    this.screen = 'search';
  }

  handleBell() {
    this.screen = 'notifications';
  }

  get isNotifications() {
    return this.screen === 'notifications';
  }

  get isGoals() {
    return this.screen === 'goals';
  }

  get isHistory() {
    return this.screen === 'history';
  }

  get isHistoryDay() {
    return this.screen === 'historyDay';
  }

  get isSearch() {
    return this.screen === 'search';
  }

  get isMeetings() {
    return this.screen === 'meetings';
  }

  get isAssistant() {
    return this.screen === 'assistant';
  }

  get isSettings() {
    return this.screen === 'settings';
  }

  /** The menu item to highlight: the full day belongs to Today. */
  get menuCurrent() {
    if (this.screen === 'fullDay') return 'today';
    if (this.screen === 'profile') return 'settings';
    return this.screen === 'historyDay' ? 'history' : this.screen;
  }

  /** The full day is titled by its date, as on the design. */
  get title() {
    if (this.isTimetable) return 'Week timetable';
    if (this.isTasks) return 'Tasks';
    if (this.isGoals) return 'Goals';
    if (this.isNotifications) return 'Notifications';
    if (this.isMeetings) return 'Meetings';
    if (this.isAssistant) return 'Assistant';
    if (this.isSettings) return 'Settings';
    if (this.isProfile) return 'Profile';
    if (this.isSearch) return 'Search';
    if (this.isHistory) return 'History';
    if (this.isHistoryDay) return this.historyDateLabel;
    if (this.isFullDay) return this.dateLabel;
    return 'Today';
  }

  get dateLabel() {
    return this.now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  /** Today shows the date in its clock card; other views show it above the title. */
  get showDate() {
    return !this.isToday && !this.isFullDay && !this.isHistoryDay;
  }
}
