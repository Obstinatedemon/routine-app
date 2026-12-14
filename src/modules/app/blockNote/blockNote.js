import { LightningElement, api } from 'lwc';
import { ACCEPT, MAX_REMARK, deleteFile, fileUrl, isImage, openFile, saveFile, sizeText } from 'data/files';

/**
 * A done block's remark, photos and documents (RT-82). Files stay on this
 * phone (data/files); the mark keeps only their references. A file attached
 * on another device is listed but can't be opened here.
 * Fires `save` with { remark, attachments } whenever the owner saves the
 * remark, adds files or removes one; the parent stores the mark.
 */
export default class BlockNote extends LightningElement {
  /** The block's mark (BlockLog), or null. */
  @api
  get log() {
    return this._log;
  }
  set log(value) {
    this._log = value || null;
    this._remark = null;
    this.loadUrls();
  }
  _log = null;

  /** Whether the remark and files can be changed. */
  @api editable = false;
  /** The block's title, for labels. */
  @api label = '';

  /** File id -> an address to show it, or null when it isn't on this device. */
  urls = {};
  /** The remark as typed, or null while it matches the mark. */
  _remark = null;
  error = '';
  busy = false;

  accept = ACCEPT;
  maxRemark = MAX_REMARK;

  get attachments() {
    return (this._log && this._log.attachments) || [];
  }

  get savedRemark() {
    return (this._log && this._log.remark) || '';
  }

  get remarkDraft() {
    return this._remark === null ? this.savedRemark : this._remark;
  }

  get remarkDirty() {
    return this._remark !== null && this._remark.trim() !== this.savedRemark;
  }

  get remarkLabel() {
    return this.label ? `Remark on ${this.label}` : 'Remark';
  }

  get attachLabel() {
    return this.busy ? 'Adding…' : 'Add photo or document';
  }

  get files() {
    return this.attachments.map((f) => {
      const url = this.urls[f.id];
      const missing = url === null;
      return {
        id: f.id,
        name: f.name,
        thumb: !missing && url && isImage(f) ? url : '',
        icon: isImage(f) ? '🖼' : '📄',
        meta: missing ? `${sizeText(f.size)} · On another device` : sizeText(f.size),
        missing,
        cls: missing ? 'file missing' : 'file',
        openLabel: missing ? `${f.name}, on another device` : `Open ${f.name}`,
        removeLabel: `Remove ${f.name}`
      };
    });
  }

  get hasFiles() {
    return this.attachments.length > 0;
  }

  async loadUrls() {
    const refs = this.attachments;
    const out = {};
    for (const r of refs) {
      try {
        out[r.id] = await fileUrl(r);
      } catch {
        out[r.id] = null;
      }
    }
    if (refs !== this.attachments) return; // the mark changed meanwhile
    this.revoke();
    this.urls = out;
  }

  revoke() {
    Object.values(this.urls).forEach((u) => {
      if (u && u.startsWith('blob:')) URL.revokeObjectURL(u);
    });
  }

  disconnectedCallback() {
    this.revoke();
  }

  emit(attachments) {
    this.dispatchEvent(new CustomEvent('save', { detail: { remark: this.remarkDraft.trim(), attachments } }));
  }

  handleRemarkInput(event) {
    this._remark = event.target.value.slice(0, MAX_REMARK);
  }

  handleRemarkSave(event) {
    event.preventDefault();
    this.error = '';
    this.emit(this.attachments);
  }

  async handleFiles(event) {
    const input = event.target;
    const picked = [...(input.files || [])];
    input.value = '';
    if (!picked.length) return;
    this.busy = true;
    this.error = '';
    const added = [];
    const failed = [];
    for (const f of picked) {
      try {
        added.push(await saveFile(f));
      } catch (e) {
        failed.push(e && e.message === 'too-big' ? `${f.name} is over 20 MB.` : `Couldn’t keep ${f.name}.`);
      }
    }
    this.busy = false;
    this.error = failed.join(' ');
    if (added.length) this.emit([...this.attachments, ...added]);
  }

  async handleRemove(event) {
    const ref = this.attachments.find((f) => f.id === event.currentTarget.dataset.id);
    if (!ref) return;
    this.emit(this.attachments.filter((f) => f.id !== ref.id));
    await deleteFile(ref);
  }

  async handleOpen(event) {
    const ref = this.attachments.find((f) => f.id === event.currentTarget.dataset.id);
    if (!ref) return;
    this.error = '';
    try {
      if (!(await openFile(ref))) this.error = `${ref.name} is on another device.`;
    } catch (e) {
      console.error('Open file', e);
      this.error = `Couldn’t open ${ref.name}.`;
    }
  }
}
