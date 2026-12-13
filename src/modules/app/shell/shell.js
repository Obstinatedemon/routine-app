import { LightningElement } from 'lwc';
import { SEED } from 'data/seed';
import { blocksForDate, currentAndNext, dayDetails, fmtDuration } from 'data/model';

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
  timer;

  // Same lifecycle hooks as on the platform.
  connectedCallback() {
    this.timer = setInterval(() => {
      this.now = new Date(); // a new object -> LWC sees the change -> countdown updates
    }, 1000);
  }

  disconnectedCallback() {
    clearInterval(this.timer); // always clean up timers, or they leak
  }

  handleTab(event) {
    this.tab = event.currentTarget.dataset.id;
  }

  // Step 1 reads the seed directly. Step 2 swaps this for getStore().getSchedule(today).
  get schedule() {
    return SEED;
  }

  get state() {
    return currentAndNext(blocksForDate(this.schedule, this.now), this.now);
  }

  get isToday() {
    return this.tab === 'today';
  }

  get title() {
    return TABS.find((t) => t.id === this.tab).label;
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
    return dayDetails(this.schedule, this.now);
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
