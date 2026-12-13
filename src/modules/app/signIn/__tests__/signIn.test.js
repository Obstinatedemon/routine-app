import { createElement } from 'lwc';
import SignIn from 'app/signIn';
import { canSignIn, signIn } from 'data/auth';

jest.mock('data/auth', () => ({ signIn: jest.fn(), canSignIn: jest.fn() }));

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);

beforeEach(() => {
  signIn.mockReset();
  canSignIn.mockReset().mockReturnValue(true);
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  console.error.mockRestore();
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function mount() {
  const el = createElement('app-sign-in', { is: SignIn });
  document.body.appendChild(el);
  return el;
}

describe('app-sign-in', () => {
  it('starts Google sign-in and shows it is busy until it finishes', async () => {
    let finish;
    signIn.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const el = mount();
    const button = $(el, 'button');
    expect(button.textContent.trim()).toBe('Continue with Google');

    button.click();
    await flush();
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.textContent.trim()).toBe('Signing in…');

    finish();
    await flush();
    expect(button.disabled).toBe(false);
    expect($(el, '.error')).toBeNull();
  });

  it('says so when sign-in fails or is cancelled, and lets you try again', async () => {
    signIn.mockRejectedValueOnce(new Error('cancelled')).mockResolvedValueOnce();
    const el = mount();
    $(el, 'button').click();
    await flush();
    expect($(el, '.error').textContent).toBe('Sign-in didn’t finish. Check your connection and try again.');
    expect($(el, '.error').getAttribute('role')).toBe('alert');

    $(el, 'button').click();
    await flush();
    expect(signIn).toHaveBeenCalledTimes(2);
    expect($(el, '.error')).toBeNull();
  });

  it('explains when this build has no Firebase config', async () => {
    canSignIn.mockReturnValue(false);
    const el = mount();
    $(el, 'button').click();
    await flush();
    expect(signIn).not.toHaveBeenCalled();
    expect($(el, '.error').textContent).toBe('Sign-in isn’t set up in this build.');
  });
});
