import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import { dateKey } from 'data/model';
import { AI_PROVIDERS, CHAT_CACHE, aiOf } from 'data/ai';
import { applyProposal, ask, describe, listLog, reportReply, undoChange } from 'data/aiActions';
import { VOICE_LANGS, canListen, canSpeak, listen, speak, stopListening, stopSpeaking, yesNo } from 'data/voice';

const MAX_FILE = 10 * 1024 * 1024;

/** @param {File} file @returns {Promise<string>} base64 without the data: prefix */
function toBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error('Couldn’t read that file.'));
    r.readAsDataURL(file);
  });
}

const REASONS = ['Wrong or made up', 'Harmful or unsafe', 'Medical or diet advice', 'Offensive', 'Something else'];
let seq = 0;
const nextId = () => `m${Date.now()}-${seq++}`;

/**
 * The AI assistant (RT-40 to RT-43): chat with the chosen AI, approve, edit or
 * reject each proposal, see the activity log, undo changes, report replies.
 */
export default class Assistant extends LightningElement {
  @api now;

  /** A question to start from (from a check-in's "Open chat"); put in the box, never sent by itself. */
  @api
  get draft() {
    return this._draft;
  }
  set draft(value) {
    this._draft = value || '';
    this.draftPending = !!value;
  }
  _draft = '';
  draftPending = false;

  renderedCallback() {
    if (!this.draftPending) return;
    const input = this.template.querySelector('.ask-input');
    if (input) {
      input.value = this._draft;
      this.draftPending = false;
    }
  }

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
  voiceTalk = false;
  readAloud = false;
  voiceLang = 'en-IN';
  micOn = false;
  micAvailable = false;
  /** @type {File | null} */
  file = null;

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
    this.voiceTalk = !!ai.voiceTalk;
    this.readAloud = !!ai.readAloud;
    this.voiceLang = ai.voiceLang || 'en-IN';
    this.micAvailable = await canListen();
  }

  disconnectedCallback() {
    if (this.micOn) stopListening();
    stopSpeaking().catch(() => {});
  }

  // ---- Voice (RT-65) ----

  get langOptions() {
    return VOICE_LANGS.map((l) => ({ ...l, selected: l.id === this.voiceLang }));
  }

  get showMic() {
    return this.voiceTalk && this.micAvailable;
  }

  get voiceTalkNote() {
    return this.voiceTalk && !this.micAvailable ? 'This device can’t listen. Type instead.' : '';
  }

  get speakAvailable() {
    return canSpeak();
  }

  get micLabel() {
    return this.micOn ? 'Stop listening' : 'Talk';
  }

  get micState() {
    return this.micOn ? 'Listening…' : 'Mic off';
  }

  get micClass() {
    return this.micOn ? 'mic on' : 'mic';
  }

  get micPressed() {
    return String(this.micOn);
  }

  async saveVoice(changes) {
    const store = getStore();
    const s = await store.getSettings();
    const ai = aiOf(s);
    await store.saveSettings({ ...s, id: (s && s.id) || 'settings', deleted: false, updatedAt: Date.now(), ai: { ...ai, ...changes } });
  }

  handleVoiceTalk(event) {
    this.voiceTalk = event.target.checked;
    if (!this.voiceTalk && this.micOn) this.handleMic();
    this.saveVoice({ voiceTalk: this.voiceTalk });
  }

  handleReadAloud(event) {
    this.readAloud = event.target.checked;
    if (!this.readAloud) stopSpeaking().catch(() => {});
    this.saveVoice({ readAloud: this.readAloud });
  }

  handleVoiceLang(event) {
    this.voiceLang = event.target.value;
    this.saveVoice({ voiceLang: this.voiceLang });
  }

  /** Tap to talk, tap again to stop. A spoken yes or no answers the open suggestion. */
  async handleMic() {
    if (this.micOn) {
      this.micOn = false;
      await stopListening();
      return;
    }
    this.error = '';
    this.micOn = true;
    let heard = '';
    try {
      heard = await listen(/** @type {any} */ (this.voiceLang));
    } catch (e) {
      this.error = e.message;
    } finally {
      this.micOn = false;
    }
    if (!heard) return;
    const open = this.lastOpenProposal();
    const answer = open ? yesNo(heard) : null;
    if (open && answer === 'yes') await this.approve(open.msg, open.prop);
    else if (open && answer === 'no') this.reject(open.msg, open.prop);
    else await this.send(heard);
  }

  /** The newest suggestion still waiting for an answer. */
  lastOpenProposal() {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i];
      const p = (m.proposals || []).find((x) => x.state === 'open');
      if (p) return { msg: m.id, prop: p.id };
    }
    return null;
  }

  // ---- Attachments (RT-66) ----

  /** Questions to start from, as on the design (RT-114). */
  get suggestions() {
    return ['How did my week go?', 'Plan tomorrow', 'What’s next today?'];
  }

  handleSuggest(event) {
    this.send(event.currentTarget.dataset.q);
  }

  attachOpen = false;

  get attachExpanded() {
    return String(this.attachOpen);
  }

  handleAttachToggle() {
    this.attachOpen = !this.attachOpen;
  }

  handlePick(event) {
    this.attachOpen = false;
    this.template.querySelector(`.file-${event.currentTarget.dataset.kind}`).click();
  }

  handleFile(event) {
    const f = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!f) return;
    if (f.size > MAX_FILE) {
      this.error = 'That file is over 10 MB. Try a smaller one.';
      return;
    }
    if (!/^image\//.test(f.type) && f.type !== 'application/pdf') {
      this.error = 'Attach a photo, a screenshot or a PDF.';
      return;
    }
    this.error = '';
    this.file = f;
  }

  handleRemoveFile() {
    this.file = null;
  }

  get fileName() {
    return this.file ? this.file.name : '';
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

  get isLog() {
    return this.tab === 'log';
  }

  get insightsTabClass() {
    return this.tab === 'insights' ? 'tab on' : 'tab';
  }

  get insightsSelected() {
    return String(this.tab === 'insights');
  }

  /** "Ask about …" or a suggested question from Insights goes to the chat. */
  handleInsightAsk(event) {
    this.tab = 'chat';
    this.send(event.detail.text);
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
        hasMain: p.p.type === 'editBlock' ? !!(p.p.changes && p.p.changes.title) : p.p.type !== 'markBlockDone'
      })),
      hasApplied: (m.applied || []).length > 0,
      hasFile: !!m.fileName
    }));
  }

  get reasons() {
    return REASONS.map((r) => ({ value: r, label: r, selected: r === this.reportReason }));
  }

  async handleAsk(event) {
    event.preventDefault();
    const input = this.template.querySelector('.ask-input');
    const text = input.value.trim() || (this.file ? 'What does this show?' : '');
    if (!text || this.busy) return;
    input.value = '';
    await this.send(text);
  }

  async send(text) {
    if (this.busy) return;
    this.error = '';
    const history = this.messages.slice(-6).map((m) => ({ role: m.role, text: m.text }));
    const file = this.file;
    this.file = null;
    const userId = nextId();
    this.messages = [...this.messages, { id: userId, role: 'user', text, ...(file ? { fileName: file.name, fileState: 'Sending…' } : {}) }];
    this.busy = true;
    try {
      const store = getStore();
      const images = file ? [{ mimeType: file.type, data: await toBase64(file) }] : [];
      const r = await ask(store, { text, provider: this.provider, history, images }, this.now || new Date());
      if (file) {
        this.messages = this.messages.map((m) => (m.id === userId ? { ...m, fileState: r.blocked ? 'Not sent' : 'Read by AI' } : m));
      }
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
      if (this.readAloud) speak(r.reply, /** @type {any} */ (this.voiceLang)).catch(() => {});
    } catch (e) {
      if (file) this.messages = this.messages.map((m) => (m.id === userId ? { ...m, fileState: 'Not sent' } : m));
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
  handleApprove(event) {
    const { msg, prop } = event.currentTarget.dataset;
    return this.approve(msg, prop);
  }

  async approve(msg, prop) {
    const card = this.template.querySelector(`.proposal[data-key="${msg}"][data-prop="${prop}"]`);
    const m = this.messages.find((x) => x.id === msg);
    const item = m.proposals.find((x) => x.id === prop);
    const p = { ...item.p, ...(item.p.changes ? { changes: { ...item.p.changes } } : {}) };
    const main = card && card.querySelector('.prop-main');
    if (main && main.value.trim()) {
      if (p.type === 'addTask' || p.type === 'completeTask') p.text = main.value.trim();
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
    this.reject(msg, prop);
  }

  reject(msg, prop) {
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

  handleInsightNavigate(event) {
    this.dispatchEvent(new CustomEvent('navigate', { detail: event.detail }));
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
