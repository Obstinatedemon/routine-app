import { createElement } from 'lwc';
import Profile from 'app/profile';
import { createLocalStore, setStore } from 'data/store';
import { shrinkPhoto } from 'data/files';

jest.mock('data/files', () => ({ shrinkPhoto: jest.fn() }));

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);

let store;
beforeEach(() => {
  localStorage.clear();
  store = createLocalStore('profile-test');
  setStore(store);
});
afterEach(() => document.body.replaceChildren());

async function mount(props = {}) {
  const el = createElement('app-profile', { is: Profile });
  Object.assign(el, { user: { name: 'Asha Rao', email: 'asha@example.com' }, ...props });
  document.body.appendChild(el);
  await flush();
  return el;
}

async function type(el, name, value) {
  const input = $(el, `[name="${name}"]`);
  input.value = value;
  input.dispatchEvent(new CustomEvent(input.tagName === 'SELECT' || input.type === 'date' ? 'change' : 'input'));
  await flush();
}

const submit = async (el) => {
  $(el, 'form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
  await flush();
};

describe('app-profile (RT-93)', () => {
  it('fills in name and email from Google, and saves the profile', async () => {
    const el = await mount({ first: true });
    const close = jest.fn();
    el.addEventListener('close', close);
    expect($(el, 'h2').textContent).toBe('Tell us about you');
    expect($(el, '[name="name"]').value).toBe('Asha Rao');
    expect($(el, '[name="email"]').value).toBe('asha@example.com');
    expect($(el, '.avatar.letter').textContent).toBe('A');
    await type(el, 'phone', '98765 43210');
    await type(el, 'birthDate', '1995-04-02');
    await type(el, 'gender', 'Female');
    await type(el, 'city', 'Lucknow');
    await type(el, 'tz', 'Asia/Kolkata');
    await type(el, 'weightKg', '62');
    await type(el, 'heightCm', '165');
    await submit(el);
    const saved = await store.getSettings();
    expect(saved.profileAsked).toBe(true);
    expect(saved.profile).toEqual({
      name: 'Asha Rao', email: 'asha@example.com', phone: '+919876543210', birthDate: '1995-04-02', gender: 'Female',
      city: 'Lucknow', tz: 'Asia/Kolkata', weightKg: 62, heightCm: 165
    });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('shows what is wrong and saves nothing', async () => {
    const el = await mount();
    await type(el, 'name', ' ');
    await type(el, 'weightKg', '500');
    await submit(el);
    expect([...el.shadowRoot.querySelectorAll('small.error')].map((e) => e.textContent))
      .toEqual(['Enter your name.', 'Enter a weight in kg between 20 and 300.']);
    expect(await store.getSettings()).toBeNull();
  });

  it('Skip remembers the question was asked, and keeps other settings', async () => {
    await store.saveSettings({ id: 's', updatedAt: 1, deleted: false, streakThreshold: 60 });
    const el = await mount({ first: true });
    const close = jest.fn();
    el.addEventListener('close', close);
    $(el, '.skip').click();
    await flush();
    expect(await store.getSettings()).toMatchObject({ id: 's', streakThreshold: 60, profileAsked: true });
    expect((await store.getSettings()).profile).toBeUndefined();
    expect(close).toHaveBeenCalled();
  });

  it('opens a saved profile from Settings, with Back and no Skip', async () => {
    await store.saveSettings({ id: 's', updatedAt: 1, deleted: false, profile: { name: 'Asha', phone: '+919876543210', tz: 'Europe/London' } });
    const el = await mount();
    expect($(el, 'h2').textContent).toBe('Your profile');
    expect($(el, '.skip')).toBeNull();
    expect($(el, '[name="email"]').value).toBe('asha@example.com'); // not saved yet: from Google
    expect($(el, '[name="phone"]').value).toBe('+919876543210');
    expect($(el, '[name="tz"]').value).toBe('Europe/London');
    const close = jest.fn();
    el.addEventListener('close', close);
    $(el, '.back').click();
    expect(close).toHaveBeenCalled();
  });

  it('adds a shrunk photo, changes and removes it, and explains a file it cannot use', async () => {
    shrinkPhoto.mockResolvedValueOnce('data:image/jpeg;base64,PHOTO');
    const el = await mount();
    const input = $(el, 'input[type="file"]');
    const file = new File(['x'], 'me.png', { type: 'image/png' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect(shrinkPhoto).toHaveBeenCalledWith(file);
    expect($(el, 'img.avatar').getAttribute('src')).toBe('data:image/jpeg;base64,PHOTO');
    expect($(el, '.pick span').textContent).toBe('Change photo');
    shrinkPhoto.mockRejectedValueOnce(new Error('not an image'));
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect($(el, '.error').textContent).toBe('That file isn’t a photo we can use. Try a JPG or PNG.');
    expect($(el, 'img.avatar')).not.toBeNull(); // the old photo stays
    await submit(el);
    expect((await store.getSettings()).profile.photo).toBe('data:image/jpeg;base64,PHOTO');
    $(el, '.link.danger').click();
    await flush();
    expect($(el, 'img.avatar')).toBeNull();
  });

  it('says so when saving fails, and stays open', async () => {
    const el = await mount();
    jest.spyOn(store, 'saveSettings').mockRejectedValueOnce(new Error('offline'));
    const close = jest.fn();
    el.addEventListener('close', close);
    await submit(el);
    expect($(el, 'p.error').textContent).toBe('Couldn’t save. Check your connection and try again.');
    expect(close).not.toHaveBeenCalled();
  });
});
