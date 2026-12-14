import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import { GENDERS, checkProfile, newRecord, todayKey } from 'data/model';
import { CITIES, homeZone } from 'data/clocks';
import { shrinkPhoto } from 'data/files';

/**
 * The owner's profile (RT-93): photo, name, email, phone, date of birth,
 * gender, city and time zone, weight and height. Kept in Settings, so it syncs.
 * Shown once after the first sign-in (`first`, with Skip), and from Settings.
 * Fires `close` once saved, skipped or left.
 */
export default class Profile extends LightningElement {
  /** The signed-in account: { name, email }, to fill in what Google knows. */
  @api user;
  /** The first time after signing in: offers Skip instead of Back. */
  @api first = false;

  settings = null;
  draft = {};
  errors = {};
  photoError = '';
  saving = false;

  async connectedCallback() {
    try {
      this.settings = await getStore().getSettings();
    } catch (e) {
      console.error('Profile', e);
    }
    const p = (this.settings && this.settings.profile) || {};
    const u = this.user || {};
    this.draft = {
      name: p.name || u.name || '', email: p.email || u.email || '', phone: p.phone || '',
      birthDate: p.birthDate || '', gender: p.gender || '', city: p.city || '', tz: p.tz || homeZone(),
      weightKg: p.weightKg != null ? String(p.weightKg) : '', heightCm: p.heightCm != null ? String(p.heightCm) : '',
      photo: p.photo || ''
    };
  }

  get heading() {
    return this.first ? 'Tell us about you' : 'Your profile';
  }

  get today() {
    return todayKey(new Date());
  }

  get genderOptions() {
    return ['', ...GENDERS].map((g) => ({ value: g, label: g || 'Choose', selected: g === this.draft.gender }));
  }

  get tzOptions() {
    const zones = CITIES.map((c) => c.tz);
    const list = zones.includes(this.draft.tz) ? CITIES : [{ tz: this.draft.tz, city: this.draft.tz }, ...CITIES];
    return list.map((c) => ({ value: c.tz, label: `${c.city} (${c.tz})`, selected: c.tz === this.draft.tz }));
  }

  get hasPhoto() {
    return Boolean(this.draft.photo);
  }

  get photoLabel() {
    return this.hasPhoto ? 'Change photo' : 'Add a photo';
  }

  get initial() {
    return (this.draft.name || '?').trim().charAt(0).toUpperCase() || '?';
  }

  handleInput(event) {
    const { name, value } = event.target;
    this.draft = { ...this.draft, [name]: value };
  }

  async handlePhoto(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    this.photoError = '';
    try {
      this.draft = { ...this.draft, photo: await shrinkPhoto(file) };
    } catch (e) {
      this.photoError = 'That file isn’t a photo we can use. Try a JPG or PNG.';
    }
  }

  handlePhotoRemove() {
    this.draft = { ...this.draft, photo: '' };
  }

  async handleSave(event) {
    event.preventDefault();
    const { profile, errors } = checkProfile(this.draft, this.today);
    this.errors = errors;
    if (Object.keys(errors).length) return;
    await this.store({ profile, profileAsked: true });
  }

  async handleSkip() {
    await this.store({ profileAsked: true });
  }

  handleBack() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  async store(patch) {
    this.saving = true;
    try {
      const base = this.settings || newRecord({});
      await getStore().saveSettings({ ...base, ...patch, updatedAt: Date.now() });
      this.dispatchEvent(new CustomEvent('close'));
    } catch (e) {
      this.errors = { form: 'Couldn’t save. Check your connection and try again.' };
    }
    this.saving = false;
  }
}
