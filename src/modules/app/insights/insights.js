import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import { aiOf } from 'data/ai';
import { PERIODS, categoryStats, insightQuestion, suggestedQuestions } from 'data/insights';
import { POSES, addGymPhoto, listGymPhotos, photoParts, photoSets, removeGymPhoto } from 'data/gymPhotos';
import { compareGymPhotos } from 'data/aiActions';
import { fileUrl } from 'data/files';

/**
 * Insights by category (RT-67) and gym progress photos (RT-68), the third
 * tab of the Assistant. Fires `ask` with a question for the chat, and
 * `navigate` to open History.
 */
export default class Insights extends LightningElement {
  @api now;

  period = 'week';
  stats = [];
  loaded = false;
  openCat = '';
  gymAnalysis = false;
  sets = [];
  busy = false;
  result = '';
  error = '';

  connectedCallback() {
    this.load();
    this.loadGym();
  }

  get when() {
    return this.now || new Date();
  }

  async load() {
    try {
      this.stats = await categoryStats(getStore(), this.period, this.when);
      this.gymAnalysis = !!aiOf(await getStore().getSettings()).gymAnalysis;
    } catch (e) {
      console.error('Insights', e);
      this.error = 'Couldn’t count your blocks. Try again.';
    }
    this.loaded = true;
  }

  // ---- Insights (RT-67) ----

  get periodOptions() {
    return PERIODS.map((p) => ({
      ...p,
      pressed: String(p.id === this.period),
      cls: p.id === this.period ? 'period-btn on' : 'period-btn'
    }));
  }

  handlePeriod(event) {
    const id = event.currentTarget.dataset.id;
    if (id === this.period) return;
    this.period = id;
    this.load();
  }

  get hasStats() {
    return this.stats.length > 0;
  }

  get noStats() {
    return this.loaded && !this.stats.length;
  }

  get cards() {
    return this.stats.map((s) => {
      const open = this.openCat === s.category;
      return {
        ...s,
        dotStyle: `background: ${s.color}`,
        barStyle: `width: ${s.planned ? Math.round((s.done * 100) / s.planned) : 0}%; background: ${s.color}`,
        line: `${s.done} of ${s.planned} done · ${s.skipped} skipped`,
        extra: `${s.remarks} remark${s.remarks === 1 ? '' : 's'} · ${s.uploads} upload${s.uploads === 1 ? '' : 's'}`,
        askLabel: `Ask about ${s.label}`,
        moreLabel: open ? 'Fewer questions' : 'More questions',
        moreExpanded: String(open),
        suggestions: open ? suggestedQuestions(s, this.period).map((q, i) => ({ id: `${s.category}-${i}`, q })) : []
      };
    });
  }

  ask(text) {
    this.dispatchEvent(new CustomEvent('ask', { detail: { text } }));
  }

  handleAskAbout(event) {
    const s = this.stats.find((x) => x.category === event.currentTarget.dataset.cat);
    this.ask(insightQuestion(s, this.period));
  }

  handleMore(event) {
    const cat = event.currentTarget.dataset.cat;
    this.openCat = this.openCat === cat ? '' : cat;
  }

  handleSuggested(event) {
    this.ask(event.currentTarget.dataset.q);
  }

  handleOpenCategory() {
    this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'history' } }));
  }

  // ---- Gym progress photos (RT-68) ----

  async loadGym() {
    const sets = photoSets(listGymPhotos());
    this.sets = await Promise.all(sets.map(async (s) => ({
      ...s,
      photos: await Promise.all(s.photos.map(async (p) => ({
        ...p,
        label: (POSES.find((x) => x.id === p.pose) || POSES[0]).label,
        url: await fileUrl(p.ref).catch(() => null),
        removeLabel: `Remove ${p.pose} photo of ${s.date}`
      })))
    })));
  }

  get poses() {
    return POSES;
  }

  get hasSets() {
    return this.sets.length > 0;
  }

  get canCompare() {
    return this.gymAnalysis && this.sets.length >= 2 && !this.busy;
  }

  get compareHint() {
    if (!this.gymAnalysis) return 'With “Analyse with AI” off, no photo leaves this phone.';
    if (this.sets.length < 2) return 'Take photos on two different days to compare them.';
    return 'Compares the first and the latest day. The photos go only to your default AI, only for this comparison.';
  }

  get gymAiChecked() {
    return String(this.gymAnalysis);
  }

  async handleGymAi() {
    this.gymAnalysis = !this.gymAnalysis;
    if (!this.gymAnalysis) this.result = '';
    const store = getStore();
    const s = await store.getSettings();
    await store.saveSettings({ ...s, id: (s && s.id) || 'settings', deleted: false, updatedAt: Date.now(), ai: { ...aiOf(s), gymAnalysis: this.gymAnalysis } });
  }

  handlePose(event) {
    this.template.querySelector(`.gym-file[data-pose="${event.currentTarget.dataset.pose}"]`).click();
  }

  async handleGymFile(event) {
    const f = event.target.files && event.target.files[0];
    const pose = event.target.dataset.pose;
    event.target.value = '';
    if (!f) return;
    try {
      await addGymPhoto(f, pose, this.when);
      this.error = '';
      await this.loadGym();
    } catch (e) {
      this.error = e.message === 'too-big' ? 'That photo is too big.' : e.message;
    }
  }

  async handleRemovePhoto(event) {
    await removeGymPhoto(event.currentTarget.dataset.id);
    await this.loadGym();
  }

  async handleCompare() {
    const newer = this.sets[0];
    const older = this.sets[this.sets.length - 1];
    this.busy = true;
    this.error = '';
    try {
      const images = await photoParts([...older.photos, ...newer.photos]);
      const r = await compareGymPhotos(getStore(), { older: older.date, newer: newer.date, images }, this.when);
      this.result = r.reply;
    } catch (e) {
      this.error = e.message || 'The comparison didn’t work. Try again.';
    } finally {
      this.busy = false;
    }
  }
}
