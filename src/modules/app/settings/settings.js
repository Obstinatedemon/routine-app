import { LightningElement } from 'lwc';
import { getStore } from 'data/store';
import {
  CATEGORY_COLORS, DEFAULT_QUIET_HOURS, MAX_CATEGORY_DESCRIPTION, MAX_CATEGORY_LABEL, categoriesOf, categoryKey, fmtClock, newRecord,
  setCategories, toMin, todayKey
} from 'data/model';
import { MAX_CLOCKS, cityOf, clockInfo, homeZone, searchCities } from 'data/clocks';
import { DEFAULT_STREAK_THRESHOLD, STREAK_THRESHOLDS } from 'data/streaks';
import { deleteAccount } from 'data/auth';
import { allowLaptopReminders, laptopPermission, remindersSupported } from 'data/reminders';
import { backupName, exportData, importData, readBackup, saveBackup } from 'data/backup';
import {
  AI_CATEGORIES, AI_LEVELS, AI_PROVIDERS, aiOf, grantConsent, hasKey, removeKey, revokeConsent, saveKey
} from 'data/ai';
import { allowPhoneCalendars, listPhoneCalendars, phoneCalendarAccess, phoneCalendarsSupported } from 'data/calendars';
import { addCalendarLink, lastReadOf, listCalendarLinks, removeCalendarLink, syncLinkMeetings } from 'data/calendarLinks';
import {
  connectAccount, refreshAccount, removeAccountMeetings, syncWebMeetings, tokenFor, webCalendarsConfigured
} from 'data/webCalendars';

/**
 * Settings: quiet hours for reminders (RT-24) and when a day counts as complete
 * for streaks (RT-15), saved through the store so they reach every device. The
 * shell plans reminders again, and Today counts streaks again, when they change.
 * Fires `close` for the back button.
 */
export default class Settings extends LightningElement {
  /** @type {import('data/model').Settings | null} */
  settings = null;
  error = '';
  /** What the owner typed in the city search. */
  cityQuery = '';
  unsubscribe;

  connectedCallback() {
    this.load();
    this.loadCalendars();
    // Another device, or this screen, saved: show the stored values.
    this.unsubscribe = getStore().subscribe('settings', () => this.load());
  }

  disconnectedCallback() {
    if (this.unsubscribe) this.unsubscribe();
  }

  async load() {
    try {
      this.settings = await getStore().getSettings();
      setCategories(this.settings && this.settings.categories);
      this.error = '';
    } catch (e) {
      console.error('Settings', e);
      this.error = 'Couldn’t load your settings. Check your connection and try again.';
    }
  }

  get quiet() {
    return { ...DEFAULT_QUIET_HOURS, ...(this.settings && this.settings.quietHours) };
  }

  get quietChecked() {
    return String(this.quiet.on);
  }

  get quietSummary() {
    const { from, to } = this.quiet;
    if (from === to) return 'Pick two different times, or no hours are quiet.';
    return `No reminders from ${fmtClock(toMin(from))} to ${fmtClock(toMin(to))}.`;
  }

  /** @param {Partial<import('data/model').Settings>} patch */
  save(patch) {
    const base = this.settings || /** @type {import('data/model').Settings} */ (newRecord({}));
    this.settings = { ...base, ...patch };
    getStore().saveSettings(this.settings);
  }

  handleQuiet() {
    this.save({ quietHours: { ...this.quiet, on: !this.quiet.on } });
  }

  get thresholdOptions() {
    const current = (this.settings && this.settings.streakThreshold) || DEFAULT_STREAK_THRESHOLD;
    return STREAK_THRESHOLDS.map((p) => ({ value: String(p), label: `${p}% of its blocks done`, selected: p === current }));
  }

  handleThreshold(event) {
    this.save({ streakThreshold: Number(event.target.value) });
  }

  handleTime(event) {
    const { name, value } = event.target;
    if (!value) return; // a cleared field keeps the last time
    this.save({ quietHours: { ...this.quiet, [name]: value } });
  }

  get clocks() {
    return (this.settings && this.settings.clocks) || [];
  }

  get clockRows() {
    const now = new Date();
    return this.clocks.map((tz) => {
      const c = clockInfo(tz, now);
      return { tz, city: c.city, line: `${c.time} · ${c.rel}`, removeLabel: `Remove ${c.city}` };
    });
  }

  get hasClocks() {
    return this.clocks.length > 0;
  }

  get canAddClock() {
    return this.clocks.length < MAX_CLOCKS;
  }

  get clockLimitText() {
    return `Up to ${MAX_CLOCKS} clocks. Remove one to add another.`;
  }

  get homeText() {
    return `Your phone's time zone: ${cityOf(homeZone())}`;
  }

  get cityResults() {
    if (!this.cityQuery.trim()) return [];
    return searchCities(this.cityQuery, this.clocks).slice(0, 6)
      .map((c) => ({ tz: c.tz, city: c.city, addLabel: `Add ${c.city}` }));
  }

  get noCities() {
    return this.cityQuery.trim() !== '' && this.cityResults.length === 0;
  }

  handleCityQuery(event) {
    this.cityQuery = event.target.value;
  }

  handleAddClock(event) {
    const tz = event.currentTarget.dataset.tz;
    if (!this.canAddClock || this.clocks.includes(tz)) return;
    this.save({ clocks: [...this.clocks, tz] });
    this.cityQuery = '';
  }

  handleRemoveClock(event) {
    const tz = event.currentTarget.dataset.tz;
    this.save({ clocks: this.clocks.filter((c) => c !== tz) });
  }

  // ---- Collapsible sections (RT-94) ----

  /** Sections start folded, so Settings fits on a screen; tap a title to open it. */
  openSections = {};

  /** What the owner typed in the settings search (RT-96). */
  settingsQuery = '';

  /** Words each section answers to in the settings search. */
  get settingWords() {
    return {
      profile: 'profile name email phone mobile number birth birthday age gender city time zone weight height photo picture',
      reminders: 'reminders quiet hours notifications alarm silent do not disturb phone laptop device remind',
      calendars: 'calendars calendar meetings events google microsoft outlook teams gmail busy titles disconnect',
      ai: 'ai assistant gemini claude chatgpt openai key consent privacy revoke permission',
      streaks: 'streaks day complete threshold percent goal',
      cat: `categories category colour color description ${this.categories.filter((c) => !c.deleted).map((c) => c.label).join(' ')}`,
      time: 'time extra clocks city time zone world clock',
      account: 'account delete remove erase sign out data export import backup restore file json'
    };
  }

  /** Each section's words as one lower-case string; a search matches when every word typed is in it. */
  matchesSetting(id) {
    const q = this.settingsQuery.trim().toLowerCase();
    if (!q) return true;
    const words = this.settingWords[id].toLowerCase();
    return q.split(/\s+/).every((w) => words.includes(w));
  }

  get searching() {
    return this.settingsQuery.trim().length > 0;
  }

  get sec() {
    const out = {};
    ['reminders', 'calendars', 'ai', 'streaks', 'cat', 'time', 'account'].forEach((id) => {
      // While searching, the sections that match show already open.
      const open = this.searching || Boolean(this.openSections[id]);
      out[id] = { show: this.matchesSetting(id), open, expanded: String(open), chevron: open ? '⌃' : '⌄' };
    });
    return out;
  }

  get showProfile() {
    return this.matchesSetting('profile');
  }

  get noSettingMatch() {
    return this.searching && !Object.keys(this.settingWords).some((id) => this.matchesSetting(id));
  }

  handleSettingsQuery(event) {
    this.settingsQuery = event.target.value;
  }

  handleSection(event) {
    const id = event.currentTarget.dataset.id;
    this.openSections = { ...this.openSections, [id]: !this.openSections[id] };
  }

  // ---- Phone calendars (RT-33) ----

  calendarsSupported = phoneCalendarsSupported();
  /** @type {'granted' | 'denied' | 'prompt' | 'unsupported'} */
  calendarAccess = 'unsupported';
  /** @type {import('data/calendars').CalendarAccountGroup[]} */
  calendarList = [];
  calendarError = '';

  async loadCalendars() {
    if (!this.calendarsSupported) return;
    try {
      this.calendarAccess = await phoneCalendarAccess();
      this.calendarList = this.calendarAccess === 'granted' ? await listPhoneCalendars() : [];
      this.calendarError = '';
    } catch (e) {
      console.error('Calendars', e);
      this.calendarError = 'Couldn’t read the phone’s calendars. Try again.';
    }
  }

  async handleAllowCalendars() {
    this.calendarAccess = await allowPhoneCalendars();
    await this.loadCalendars();
  }

  get canAskCalendars() {
    return this.calendarAccess === 'prompt';
  }

  get calendarText() {
    if (this.calendarAccess === 'granted') {
      return this.calendarList.length
        ? 'Choose the calendars whose meetings show in Routine. Routine only reads them.'
        : 'No calendars on this phone yet.';
    }
    if (this.calendarAccess === 'denied') return 'Calendar access is off. Turn it on in Android Settings › Apps › Routine › Permissions.';
    return 'Allow calendar access to show your meetings in Routine.';
  }

  get calendarGroups() {
    const on = new Set((this.settings && this.settings.phoneCalendars) || []);
    return this.calendarList.map((g) => ({
      key: `${g.kind}|${g.account}`,
      title: `${g.kind} · ${g.account}`,
      ids: g.calendars.map((c) => c.id).join(','),
      anyOn: g.calendars.some((c) => on.has(c.id)),
      disconnectLabel: `Stop reading ${g.account}`,
      calendars: g.calendars.map((c) => ({ id: c.id, name: c.name, on: on.has(c.id), dotStyle: `background: ${c.color}` }))
    }));
  }

  // ---- AI assistant: providers, keys, consent (RT-64, RT-38, RT-39) ----

  /** The provider whose consent card is open, and the categories ticked on it. */
  aiAsking = '';
  aiDraft = [];
  /** Bumped when a key is saved or removed (keys live outside the settings record). */
  keyTick = 0;

  get ai() {
    return aiOf(this.settings);
  }

  get aiLevels() {
    return AI_LEVELS.map((l) => ({ ...l, selected: l.value === this.ai.level }));
  }

  get aiProviderOptions() {
    return Object.entries(AI_PROVIDERS).map(([id, p]) => ({ value: id, label: p.label, selected: id === this.ai.provider }));
  }

  get aiProviders() {
    // eslint-disable-next-line no-unused-expressions
    this.keyTick;
    return Object.entries(AI_PROVIDERS).map(([id, p]) => {
      const consent = this.ai.consents[id];
      const asking = this.aiAsking === id;
      return {
        id,
        label: p.label,
        company: p.company,
        needsKey: p.needsKey,
        hasKey: hasKey(id),
        allowed: !!consent,
        canAllow: !consent && !asking,
        asking,
        allowLabel: `Allow ${p.label}`,
        revokeLabel: `Revoke ${p.label}`,
        keyLabel: `${p.company} API key`,
        status: consent
          ? `Allowed on ${new Date(consent.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}: ${consent.categories.length} kinds of data`
          : 'Not allowed',
        consentText: `Routine will send the data you tick below to ${p.company} (${p.label}), only so it can answer your questions and suggest changes to your routine. Nothing is sent until you agree, and you can revoke this at any time.`,
        categories: AI_CATEGORIES.map((c) => ({ ...c, checked: this.aiDraft.includes(c.id), key: `${id}-${c.id}` }))
      };
    });
  }

  saveAi(ai) {
    this.save({ ai });
  }

  get eveningChecked() {
    return String(this.ai.eveningCheckins !== false);
  }

  get askMissedChecked() {
    return String(this.ai.askMissed !== false);
  }

  handleEveningCheckins() {
    this.saveAi({ ...this.ai, eveningCheckins: this.eveningChecked !== 'true' });
  }

  handleAskMissed() {
    this.saveAi({ ...this.ai, askMissed: this.askMissedChecked !== 'true' });
  }

  handleAiLevel(event) {
    this.saveAi({ ...this.ai, level: event.target.value });
  }

  handleAiProvider(event) {
    this.saveAi({ ...this.ai, provider: event.target.value });
  }

  handleAiAllow(event) {
    this.aiAsking = event.currentTarget.dataset.id;
    this.aiDraft = AI_CATEGORIES.filter((c) => c.on).map((c) => c.id);
  }

  handleAiCategory(event) {
    const id = event.target.dataset.category;
    this.aiDraft = event.target.checked ? [...this.aiDraft, id] : this.aiDraft.filter((c) => c !== id);
  }

  handleAiAgree() {
    this.saveAi(grantConsent(this.ai, /** @type {any} */ (this.aiAsking), this.aiDraft));
    this.aiAsking = '';
  }

  handleAiCancel() {
    this.aiAsking = '';
  }

  handleAiRevoke(event) {
    this.saveAi(revokeConsent(this.ai, event.currentTarget.dataset.id));
  }

  handleSaveKey(event) {
    const id = event.currentTarget.dataset.id;
    const input = this.template.querySelector(`.ai-key[data-id="${id}"]`);
    if (!input || !input.value.trim()) return;
    saveKey(id, input.value);
    input.value = '';
    this.keyTick++;
  }

  handleRemoveKey(event) {
    removeKey(event.currentTarget.dataset.id);
    this.keyTick++;
  }

  // ---- Google and Microsoft on the web (RT-34, RT-101) ----

  googleReady = webCalendarsConfigured('google');
  microsoftReady = webCalendarsConfigured('microsoft');
  webCalError = '';
  /** Every calendar of each account signed in this session, by provider|account. */
  webLists = {};
  /** Bumped after a sign-in, so "Refresh" hides at once. */
  tokenTick = 0;

  get noWebProviders() {
    return !this.googleReady && !this.microsoftReady;
  }

  get webAccounts() {
    return (this.settings && this.settings.webCalendars) || [];
  }

  get webGroups() {
    // eslint-disable-next-line no-unused-expressions
    this.tokenTick;
    return this.webAccounts.map((a) => {
      const key = `${a.provider}|${a.account}`;
      const chosen = new Set(a.calendars.map((c) => c.id));
      const all = this.webLists[key] || a.calendars;
      return {
        key,
        provider: a.provider,
        account: a.account,
        title: `${a.provider === 'google' ? 'Google' : 'Microsoft'} · ${a.account}`,
        needsSignIn: !tokenFor(a.provider, a.account),
        disconnectLabel: `Disconnect ${a.account}`,
        refreshLabel: `Sign in again to ${a.account}`,
        calendars: all.map((c) => ({ id: c.id, name: c.name, on: chosen.has(c.id), dotStyle: `background: ${c.color || '#888888'}` }))
      };
    });
  }

  /** Save the accounts, then read their meetings now. */
  saveWebAccounts(accounts) {
    this.save({ webCalendars: accounts });
    syncWebMeetings(getStore()).catch((e) => console.error('Web meetings', e));
  }

  async handleConnect(event) {
    const provider = event.currentTarget.dataset.provider;
    this.webCalError = '';
    try {
      const info = await connectAccount(provider);
      this.webLists = { ...this.webLists, [`${provider}|${info.account}`]: info.calendars };
      this.tokenTick++;
      const others = this.webAccounts.filter((a) => !(a.provider === provider && a.account === info.account));
      const was = this.webAccounts.find((a) => a.provider === provider && a.account === info.account);
      const first = info.calendars.filter((c) => c.primary).map(({ id, name }) => ({ id, name }));
      this.saveWebAccounts([...others, { provider, account: info.account, calendars: was ? was.calendars : first }]);
    } catch (e) {
      this.webCalError = e.message;
    }
  }

  async handleRefresh(event) {
    const { provider, account } = event.currentTarget.dataset;
    this.webCalError = '';
    try {
      const info = await refreshAccount(provider, account);
      this.webLists = { ...this.webLists, [`${provider}|${info.account}`]: info.calendars };
      this.tokenTick++;
      syncWebMeetings(getStore()).catch((e) => console.error('Web meetings', e));
    } catch (e) {
      this.webCalError = e.message;
    }
  }

  handleWebCalendarToggle(event) {
    const { key, id } = event.target.dataset;
    const accounts = this.webAccounts.map((a) => {
      if (`${a.provider}|${a.account}` !== key) return a;
      const all = this.webLists[key] || a.calendars;
      const on = new Set(a.calendars.map((c) => c.id));
      if (event.target.checked) on.add(id);
      else on.delete(id);
      return { ...a, calendars: all.filter((c) => on.has(c.id)).map(({ id: cid, name }) => ({ id: cid, name })) };
    });
    this.saveWebAccounts(accounts);
  }

  async handleWebDisconnect(event) {
    const { provider, account } = event.currentTarget.dataset;
    await removeAccountMeetings(getStore(), provider, account);
    this.save({ webCalendars: this.webAccounts.filter((a) => !(a.provider === provider && a.account === account)) });
  }

  /** Meeting titles show unless switched off (RT-37). */
  get titlesChecked() {
    return String(!(this.settings && this.settings.meetingTitles === false));
  }

  handleMeetingTitles() {
    this.save({ meetingTitles: this.titlesChecked !== 'true' });
  }

  /** Stop reading every calendar of one account (RT-36); its meetings go from every device. */
  handleDisconnect(event) {
    const ids = new Set(event.currentTarget.dataset.ids.split(','));
    const on = ((this.settings && this.settings.phoneCalendars) || []).filter((id) => !ids.has(id));
    this.save({ phoneCalendars: on });
  }

  handleCalendarToggle(event) {
    const id = event.target.dataset.id;
    const on = new Set((this.settings && this.settings.phoneCalendars) || []);
    if (event.target.checked) on.add(id);
    else on.delete(id);
    this.save({ phoneCalendars: [...on] });
  }

  // ---- Calendar links (RT-117): a secret iCal address, kept on this phone ----

  /** @type {import('data/calendarLinks').CalendarLink[]} */
  links = listCalendarLinks();
  linkError = '';
  linkBusy = false;
  /** Bumped after a read so each link's last result shows. */
  linkReads = 0;

  get linkRows() {
    // eslint-disable-next-line no-unused-expressions
    this.linkReads;
    return this.links.map((l) => {
      const r = lastReadOf(l.id);
      let status = 'Not read yet';
      if (r && r.error) status = r.error;
      else if (r) status = r.count === 1 ? '1 meeting read' : `${r.count} meetings read`;
      return { ...l, status, failed: !!(r && r.error), statusCls: r && r.error ? 'link-status error' : 'link-status', removeLabel: `Remove ${l.name}` };
    });
  }

  get hasLinks() {
    return this.links.length > 0;
  }

  async handleAddLink(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = form.querySelector('.link-name');
    const url = form.querySelector('.link-url');
    try {
      addCalendarLink(name.value, url.value);
    } catch (e) {
      this.linkError = e instanceof Error ? e.message : String(e);
      return;
    }
    this.linkError = '';
    name.value = '';
    url.value = '';
    this.links = listCalendarLinks();
    await this.readLinks();
  }

  async handleRemoveLink(event) {
    await removeCalendarLink(getStore(), event.currentTarget.dataset.id);
    this.links = listCalendarLinks();
  }

  async readLinks() {
    this.linkBusy = true;
    try {
      await syncLinkMeetings(getStore());
    } catch (e) {
      console.error('Calendar links', e);
    }
    this.linkBusy = false;
    this.linkReads++;
  }

  handleReadLinks() {
    this.readLinks();
  }

  // ---- Which devices remind (RT-32), laptop permission (RT-31) ----

  /** The browser's answer, read again after asking. */
  laptopState = laptopPermission();

  get remindOnOptions() {
    const current = (this.settings && this.settings.remindOn) || 'both';
    return [['both', 'Phone and laptop'], ['phone', 'Phone only'], ['laptop', 'Laptop only']]
      .map(([value, label]) => ({ value, label, selected: value === current }));
  }

  handleRemindOn(event) {
    this.save({ remindOn: event.target.value });
  }

  /** Only in a browser, and only when this laptop reminds. */
  get showLaptopPermission() {
    return !remindersSupported() && ((this.settings && this.settings.remindOn) || 'both') !== 'phone';
  }

  get canAskLaptop() {
    return this.laptopState === 'default';
  }

  get laptopText() {
    if (this.laptopState === 'granted') return 'This laptop shows reminders while Routine is open, or installed and running.';
    if (this.laptopState === 'denied') return 'Notifications are blocked for Routine in this browser. Allow them in the browser’s site settings.';
    if (this.laptopState === 'unsupported') return 'This browser can’t show notifications.';
    return 'Allow notifications to get block reminders on this laptop.';
  }

  async handleAllowLaptop() {
    this.laptopState = await allowLaptopReminders();
  }

  // ---- Export and import (RT-27) ----

  exporting = false;
  dataMessage = '';
  dataError = '';
  /** A read export waiting for Import: { data, counts, total }. */
  importing = null;

  async handleExport() {
    this.exporting = true;
    this.dataMessage = '';
    this.dataError = '';
    try {
      const now = new Date();
      const backup = await exportData(getStore(), now);
      const where = await saveBackup(backupName(todayKey(now)), backup);
      this.dataMessage = `Saved to ${where}.`;
    } catch (e) {
      console.error('Export', e);
      this.dataError = 'Couldn’t export. Check your connection and try again.';
    }
    this.exporting = false;
  }

  async handleImportFile(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    this.dataMessage = '';
    this.dataError = '';
    this.importing = null;
    if (!file) return;
    try {
      this.importing = readBackup(await file.text());
    } catch (e) {
      this.dataError = e.message;
    }
  }

  get importPreview() {
    const c = this.importing.counts;
    const n = (k) => c[k] || 0;
    return `This file has ${n('scheduleVersions')} timetable versions, ${n('items')} tasks, ${n('goals')} goals, `
      + `${n('blockLogs')} done or skipped marks and ${this.importing.total} records in all. `
      + 'Importing adds them to this account and replaces any with the same id.';
  }

  handleImportCancel() {
    this.importing = null;
  }

  async handleImportConfirm() {
    const { data, total } = this.importing;
    this.importing = null;
    try {
      await importData(getStore(), data);
      this.dataMessage = `Imported ${total} records.`;
      await this.load();
    } catch (e) {
      console.error('Import', e);
      this.dataError = 'Couldn’t import. Nothing was changed; try again.';
    }
  }

  // ---- Delete the account (RT-28) ----

  confirmingDelete = false;
  deleteText = '';
  deleting = false;
  deleteError = '';

  get deleteBlocked() {
    return this.deleting || this.deleteText.trim() !== 'DELETE';
  }

  get deleteLabel() {
    return this.deleting ? 'Deleting…' : 'Delete my account for good';
  }

  handleDeleteStart() {
    this.confirmingDelete = true;
    this.deleteText = '';
    this.deleteError = '';
  }

  handleDeleteCancel() {
    this.confirmingDelete = false;
  }

  handleDeleteInput(event) {
    this.deleteText = event.target.value;
  }

  /** Once gone, the app signs out by itself and shows the sign-in screen. */
  async handleDeleteAccount() {
    this.deleting = true;
    this.deleteError = '';
    try {
      await deleteAccount();
    } catch (e) {
      console.error('Delete account', e);
      this.deleteError = 'Your account wasn’t deleted. Check your connection, confirm with Google, and try again.';
    }
    this.deleting = false;
  }

  handleBack() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  // ---- Profile (RT-93) ----

  get profile() {
    return (this.settings && this.settings.profile) || {};
  }

  get profileName() {
    return this.profile.name || 'Add your profile';
  }

  get profilePhoto() {
    return this.profile.photo || '';
  }

  get profileInitial() {
    return (this.profile.name || '?').charAt(0).toUpperCase();
  }

  handleProfile() {
    this.dispatchEvent(new CustomEvent('profile'));
  }

  // ---- Categories (RT-90) ----

  /** The category open in the editor: { key, label, color, description, isNew }, or null. */
  catDraft = null;
  catError = '';
  catMessage = '';

  get categories() {
    return categoriesOf(this.settings && this.settings.categories);
  }

  get categoryRows() {
    return this.categories.filter((c) => !c.deleted).map((c) => ({
      ...c,
      dot: `background:${c.color}`,
      note: c.description || 'No description yet',
      noteCls: c.description ? 'cat-note' : 'cat-note empty',
      editLabel: `Edit ${c.label}`,
      editing: Boolean(this.catDraft && this.catDraft.key === c.key)
    }));
  }

  get addingCategory() {
    return Boolean(this.catDraft && this.catDraft.isNew);
  }

  get catColors() {
    const current = this.catDraft && this.catDraft.color;
    return CATEGORY_COLORS.map((color, i) => ({
      color, style: `background:${color}`, label: `Colour ${i + 1}`,
      checked: color === current, cls: color === current ? 'swatch on' : 'swatch'
    }));
  }

  get canRemoveCategory() {
    return Boolean(this.catDraft && !this.catDraft.isNew) && this.categoryRows.length > 1;
  }

  get maxCatLabel() {
    return MAX_CATEGORY_LABEL;
  }

  get maxCatDescription() {
    return MAX_CATEGORY_DESCRIPTION;
  }

  handleCatOpen(event) {
    const c = this.categories.find((x) => x.key === event.currentTarget.dataset.key);
    this.catDraft = { key: c.key, label: c.label, color: c.color, description: c.description || '', isNew: false };
    this.catError = '';
    this.catMessage = '';
  }

  handleCatAdd() {
    this.catDraft = { key: '', label: '', color: CATEGORY_COLORS[1], description: '', isNew: true };
    this.catError = '';
    this.catMessage = '';
  }

  handleCatInput(event) {
    this.catDraft = { ...this.catDraft, [event.target.name]: event.target.value };
  }

  handleCatColor(event) {
    this.catDraft = { ...this.catDraft, color: event.currentTarget.dataset.color };
  }

  handleCatCancel() {
    this.catDraft = null;
    this.catError = '';
  }

  /** Saves the open category, with a unique name. */
  handleCatSave(event) {
    event.preventDefault();
    const d = this.catDraft;
    const label = d.label.trim().slice(0, MAX_CATEGORY_LABEL);
    if (!label) {
      this.catError = 'Give the category a name.';
      return;
    }
    const list = this.categories;
    if (list.some((c) => !c.deleted && c.key !== d.key && c.label.toLowerCase() === label.toLowerCase())) {
      this.catError = 'You already have a category with that name.';
      return;
    }
    const description = d.description.trim().slice(0, MAX_CATEGORY_DESCRIPTION);
    const next = d.isNew
      ? [...list, { key: categoryKey(label, list.map((c) => c.key)), label, color: d.color, description }]
      : list.map((c) => (c.key === d.key ? { ...c, label, color: d.color, description } : c));
    this.saveCategories(next);
    this.catMessage = d.isNew ? `Added ${label}.` : `Saved ${label}.`;
  }

  /** A removed category leaves the editors; what already uses it keeps its name and colour. */
  handleCatRemove() {
    const d = this.catDraft;
    const c = this.categories.find((x) => x.key === d.key);
    this.saveCategories(this.categories.map((x) => (x.key === d.key ? { ...x, deleted: true } : x)));
    this.catMessage = `Removed ${c.label}. Blocks and tasks that use it keep it.`;
  }

  saveCategories(list) {
    this.save({ categories: list });
    setCategories(list);
    this.catDraft = null;
    this.catError = '';
  }
}
