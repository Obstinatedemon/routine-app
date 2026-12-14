import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import { dateKey } from 'data/model';
import { AI_PROVIDERS, CHAT_CACHE, aiOf } from 'data/ai';
import { applyProposal, ask, describe, listLog, reportReply, undoChange } from 'data/aiActions';

const REASONS = ['Wrong or made up', 'Harmful or unsafe', 'Medical or diet advice', 'Offensive', 'Something else'];
let seq = 0;
const nextId = () => `m${Date.now()}-${seq++}`;

/**
 * The AI assistant (RT-40 to RT-43): chat with the chosen AI, approve, edit or
 * reject each proposal, see the activity log, undo changes, report replies.
 */
export default class Assistant extends LightningElement {
  @api now;

  tab = 'chat';
  messages = [];
  provider = 'gemini';
  level = 'off';
  busy = false;
  error = '';
  log = [];
  reportFor = '';
  reportReason = REASONS[0];
  consented = [];

  connectedCallback() {
    this.load();
    try {
      this.messages = JSON.parse(sessionStorage.getItem(CHAT_CACHE) || '[]');
    } catch {
      this.messages = [];
    }
  }

  async load() {
    const ai = aiOf(await getStore().getSettings());
    this.provider = ai.provider;
    this.level = ai.level;
    this.consented = Object.keys(ai.consents);
  }

  keep() {
    try {
      sessionStorage.setItem(CHAT_CACHE, JSON.stringify(this.messages));
    } catch { /* full or unavailable: the chat just isn't kept */ }
  }

  // ---- Tabs ----

  get isChat() {
    return this.tab === 'chat';
  }

  get chatTabClass() {
    return this.tab === 'chat' ? 'tab on' : 'tab';
  }

  get logTabClass() {
    return this.tab === 'log' ? 'tab on' : 'tab';
  }

  get chatSelected() {
    return String(this.tab === 'chat');
  }

  get logSelected() {
    return String(this.tab === 'log');
  }

  handleTab(event) {
    this.tab = event.currentTarget.dataset.tab;
    if (this.tab === 'log') this.loadLog();
  }

  // ---- Chat ----

  get isOff() {
    return this.level === 'off';
  }

  get providerOptions() {
    return Object.entries(AI_PROVIDERS).map(([value, p]) => ({
      value,
      label: this.consented.includes(value) ? p.label : `${p.label} (not allowed)`,
      selected: value === this.provider
    }));
  }

  /** Switch AI for this chat only (AI-10); the default stays in Settings. */
  handleProvider(event) {
    this.provider = event.target.value;
  }

  get hasMessages() {
    return this.messages.length > 0;
  }

  get shownMessages() {
    return this.messages.map((m) => ({
      ...m,
      cls: m.role === 'user' ? 'msg user' : 'msg ai',
      who: m.role === 'user' ? 'You' : (AI_PROVIDERS[m.provider] || AI_PROVIDERS.gemini).label,
      canReport: m.role === 'assistant' && !m.reported && !m.local,
      reporting: this.reportFor === m.id,
      proposals: (m.proposals || []).map((p) => ({
        ...p,
        open: p.state === 'open',
        stateText: p.state === 'approved' ? 'Approved' : p.state === 'rejected' ? 'Rejected' : '',
        isBlock: p.p.type === 'editBlock',
        mainValue: p.p.text || p.p.title || (p.p.changes && p.p.changes.title) || '',
        startValue: (p.p.changes && p.p.changes.start) || '',
        endValue: (p.p.changes && p.p.changes.end) || '',
        hasMain: p.p.type !== 'editBlock' || !!(p.p.changes && p.p.changes.title)
      })),
      hasApplied: (m.applied || []).length > 0
    }));
  }

  get reasons() {
    return REASONS.map((r) => ({ value: r, label: r, selected: r === this.reportReason }));
  }

  async handleAsk(event) {
    event.preventDefault();
    const input = this.template.querySelector('.ask-input');
    const text = input.value.trim();
    if (!text || this.busy) return;
    input.value = '';
    this.error = '';
    const history = this.messages.slice(-6).map((m) => ({ role: m.role, text: m.text }));
    this.messages = [...this.messages, { id: nextId(), role: 'user', text }];
    this.busy = true;
    try {
      const store = getStore();
      const r = await ask(store, { text, provider: this.provider, history }, this.now || new Date());
      const version = await store.getSchedule(this.today);
      this.messages = [...this.messages, {
        id: nextId(),
        role: 'assistant',
        provider: this.provider,
        text: r.reply,
        local: !!r.blocked,
        applied: r.applied.map((e) => e.summary),
        proposals: r.proposals.map((p, i) => ({ id: `p${i}`, p, state: 'open', ...describe(p, version) }))
      }];
      this.keep();
    } catch (e) {
      this.error = e.message || 'The assistant couldn’t answer. Try again.';
    } finally {
      this.busy = false;
    }
  }

  get today() {
    return dateKey(this.now || new Date());
  }

  /** Change one proposal in one message. */
  updateProposal(msgId, propId, fn) {
    this.messages = this.messages.map((m) => (m.id !== msgId ? m : {
      ...m, proposals: m.proposals.map((p) => (p.id === propId ? fn(p) : p))
    }));
    this.keep();
  }

  /** Approve, with any edits typed into the card first (AI-03). */
  async handleApprove(event) {
    const { msg, prop } = event.currentTarget.dataset;
    const card = this.template.querySelector(`.proposal[data-key="${msg}"][data-prop="${prop}"]`);
    const m = this.messages.find((x) => x.id === msg);
    const item = m.proposals.find((x) => x.id === prop);
    const p = { ...item.p, ...(item.p.changes ? { changes: { ...item.p.changes } } : {}) };
    const main = card && card.querySelector('.prop-main');
    if (main && main.value.trim()) {
      if (p.type === 'addTask' || p.type === 'completeTask') p.text = main.value.trim();
      else if (p.type === 'addGoal') p.title = main.value.trim();
      else p.changes.title = main.value.trim();
    }
    const start = card && card.querySelector('.prop-start');
    const end = card && card.querySelector('.prop-end');
    if (p.type === 'editBlock') {
      if (start && start.value) p.changes.start = start.value;
      if (end && end.value) p.changes.end = end.value;
    }
    try {
      await applyProposal(getStore(), p, m.provider, this.now || new Date());
      this.updateProposal(msg, prop, (x) => ({ ...x, p, state: 'approved' }));
    } catch (e) {
      this.error = e.message;
    }
  }

  handleReject(event) {
    const { msg, prop } = event.currentTarget.dataset;
    this.updateProposal(msg, prop, (x) => ({ ...x, state: 'rejected' }));
  }

  handleReport(event) {
    this.reportFor = event.currentTarget.dataset.msg;
    this.reportReason = REASONS[0];
  }

  handleReason(event) {
    this.reportReason = event.target.value;
  }

  handleReportCancel() {
    this.reportFor = '';
  }

  async handleReportSend() {
    const m = this.messages.find((x) => x.id === this.reportFor);
    await reportReply(getStore(), { provider: m.provider, reply: m.text, reason: this.reportReason });
    this.messages = this.messages.map((x) => (x.id === m.id ? { ...x, reported: true } : x));
    this.reportFor = '';
    this.keep();
  }

  handleOpenSettings() {
    this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'settings' } }));
  }

  // ---- Activity log (AI-04) and undo (AI-05) ----

  async loadLog() {
    const fmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    this.log = (await listLog(getStore())).map((e) => ({
      ...e,
      when: fmt.format(new Date(e.at)),
      canUndo: e.kind === 'change' && !e.undone,
      undoneText: e.kind === 'change' && e.undone ? 'Undone' : ''
    }));
  }

  get hasLog() {
    return this.log.length > 0;
  }

  async handleUndo(event) {
    const entry = this.log.find((e) => e.id === event.currentTarget.dataset.id);
    await undoChange(getStore(), entry);
    await this.loadLog();
  }
}
