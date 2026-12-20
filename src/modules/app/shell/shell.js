import { LightningElement } from 'lwc';
import { getStore } from 'data/store';
import { syncPhoneMeetings } from 'data/meetings';
import { syncWebMeetings } from 'data/webCalendars';
import { syncLinkMeetings } from 'data/calendarLinks';

/** Calendar links (RT-117) are read again this often while the app is open. */
export const LINK_REFRESH_MS = 15 * 60 * 1000;
import { signOut, watchUser } from 'data/auth';
import { dateKey, setCategories, todayKey as dayKeyOf } from 'data/model';
import { checkLaptopReminders, onReminderTap, syncReminders } from 'data/reminders';
import { leaveApp, onBackButton } from 'data/device';

/** The bottom tabs (RT-105), in order. Each opens a main screen. */
const TABS = [
  { id: 'today', label: 'Today', icon: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z' },
  { id: 'timetable', label: 'Calendar', icon: 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4' },
  { id: 'tasks', label: 'Tasks', icon: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2' },
  { id: 'assistant', label: 'Assistant', icon: 'M4 5h16v11H9l-5 4z' },
  { id: 'you', label: 'You', icon: 'M12 4a4 4 0 1 0 0 8 4 4 0 1 0 0-8M4 21c1-4 4-6 8-6s7 2 8 6' }
];
const MAIN = TABS.map((t) => t.id);

export default class Shell extends LightningElement {
  // In LWC OSS every class field is reactive: reassigning it re-renders the template.
  now = new Date();
  /** The timetable version in effect today, from the store. */
  schedule = null;
  /** dateKey() the schedule was loaded for; a new day reloads it. */
  loadedFor = '';
  /** The screen on show: a tab's screen, or one opened from it (fullDay, search, settings...). */
  screen = 'today';
  /** The bottom tab last chosen: Back from a screen opened from it returns there. */
  tab = 'today';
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
      this.tab = 'today';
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
    // Calendar links change without telling the app: read them again now and then.
    clearInterval(this.linkTimer);
    this.linkTimer = setInterval(() => {
      if (document.visibilityState !== 'hidden') this.queueMeetingSync(0);
    }, LINK_REFRESH_MS);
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
    clearInterval(this.linkTimer);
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
    this.tab = 'today';
  }

  renderedCallback() {
    // The browser tab names the screen, as on the web app (RT-29).
    const tab = this.user ? `${this.title} · Routine` : 'Routine';
    if (document.title !== tab) document.title = tab;
    this.runPendingCreate();
    // The Create sheet takes focus when it opens (RT-112).
    if (this.fabOpen && !this.sheetFocused) {
      this.sheetFocused = true;
      const first = this.template.querySelector('.new-task');
      if (first) first.focus();
    } else if (!this.fabOpen) {
      this.sheetFocused = false;
    }
  }

  sheetFocused = false;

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
      syncLinkMeetings(getStore()).catch((e) => console.error('Calendar links', e));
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

  get tabs() {
    const on = this.isMainScreen ? this.screen : this.tab;
    return TABS.map((t) => ({ ...t, cls: t.id === on ? 'tab current' : 'tab', ariaCurrent: t.id === on ? 'page' : null }));
  }

  handleTab(event) {
    this.open(event.currentTarget.dataset.id);
  }

  /** Show a screen; a tab's screen also becomes the tab to come back to. */
  open(screen) {
    if (MAIN.includes(screen)) this.tab = screen;
    if (screen !== this.screen) this.childEditing = false;
    this.screen = screen;
    this.fabOpen = false;
  }

  /* ---- The + button (RT-112): a task or a time block. ---- */
  fabOpen = false;
  /** Calendar or Tasks has an editor open: the + hides. */
  childEditing = false;
  /** What to open once the screen has rendered: 'task' or 'block'. */
  pendingCreate = '';

  get showFab() {
    return (this.isToday || this.isTimetable || this.isTasks) && !this.childEditing && !this.fabOpen;
  }

  get fabLabel() {
    return this.isTasks ? 'New task' : 'Create a task or time block';
  }

  get fabPopup() {
    return this.isTasks ? null : 'dialog';
  }

  get fabExpanded() {
    return this.isTasks ? null : String(this.fabOpen);
  }

  handleFab() {
    if (this.isTasks) this.create('task');
    else this.fabOpen = true;
  }

  handleFabClose() {
    this.fabOpen = false;
  }

  handleSheetKey(event) {
    if (event.key === 'Escape') this.fabOpen = false;
  }

  handleNewTask() {
    this.create('task');
  }

  handleNewBlock() {
    this.create('block');
  }

  /** @param {'task' | 'block'} kind */
  create(kind) {
    const screen = kind === 'task' ? 'tasks' : 'timetable';
    this.pendingCreate = kind;
    if (this.screen === screen) {
      this.fabOpen = false;
      this.runPendingCreate();
    } else {
      this.open(screen);
    }
  }

  handleEditingChange(event) {
    this.childEditing = !!event.detail.editing;
  }

  /** Opens the new task or block once its screen is on show. */
  runPendingCreate() {
    if (!this.pendingCreate) return;
    const el = this.template.querySelector(this.pendingCreate === 'task' ? 'app-task-lists' : 'app-timetable');
    if (!el) return;
    const kind = this.pendingCreate;
    this.pendingCreate = '';
    if (kind === 'task') el.addTask();
    else el.addBlock();
  }

  get isMainScreen() {
    return MAIN.includes(this.screen);
  }

  get isSubScreen() {
    return !this.isMainScreen;
  }

  /** The back arrow, and Back on Android, from a screen that isn't a tab. */
  handleBack() {
    if (this.screen === 'historyDay') this.handleBackToHistory();
    else if (this.screen === 'profile') this.handleProfileClose();
    else this.screen = this.tab;
  }

  /** A question to put in the Assistant box (a check-in's "Open chat"). */
  assistantDraft = '';

  handleNavigate(event) {
    this.assistantDraft = event.detail.draft || '';
    this.open(event.detail.screen);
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
    this.open('today');
  }

  /**
   * Back: closes whatever the screen has open (an editor, a
   * form), then the screen itself. On Today, or the sign-in screen, it leaves the app.
   */
  handleBackButton() {
    if (!this.user || this.screen === 'today') {
      leaveApp();
      return;
    }
    const screen = this.template.querySelector('app-timetable, app-task-lists, app-day-list');
    if (screen && typeof screen.back === 'function' && screen.back()) return;
    if (this.isMainScreen) this.open('today');
    else this.handleBack();
  }

  handleFullDay() {
    this.screen = 'fullDay';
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
    if (this.profileFirst) this.open('today');
    else this.screen = 'settings';
    this.profileFirst = false;
  }

  get isProfile() {
    return this.screen === 'profile';
  }

  /** Search opens from its icon in the top bar (RT-89). */
  handleSearch() {
    this.screen = 'search';
  }

  handleBell() {
    this.screen = 'notifications';
  }

  get isNotifications() {
    return this.screen === 'notifications';
  }

  get isYou() {
    return this.screen === 'you';
  }

  get isInsights() {
    return this.screen === 'insights';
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

  /** The full day is titled by its date, as on the design. */
  get title() {
    if (this.isTimetable) return 'Calendar';
    if (this.isYou) return 'You';
    if (this.isInsights) return 'Insights';
    if (this.isTasks) return 'Tasks';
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

  /** The date sits above the title, as on the design (RT-112); the full day is titled by it. */
  get showDate() {
    return !this.isFullDay && !this.isHistoryDay;
  }
}
