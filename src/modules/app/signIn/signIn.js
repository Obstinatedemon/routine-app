import { LightningElement } from 'lwc';
import { canSignIn, signIn } from 'data/auth';

/** Shown while nobody is signed in. The shell swaps it out when sign-in lands. */
export default class SignIn extends LightningElement {
  busy = false;
  error = '';

  async handleSignIn() {
    if (!canSignIn()) {
      this.error = 'Sign-in isn’t set up in this build.';
      return;
    }
    this.busy = true;
    this.error = '';
    try {
      await signIn();
    } catch (e) {
      // Closing the account picker also lands here; the message fits both.
      this.error = 'Sign-in didn’t finish. Check your connection and try again.';
      console.error(e);
    } finally {
      this.busy = false;
    }
  }

  get label() {
    return this.busy ? 'Signing in…' : 'Continue with Google';
  }

  get ariaBusy() {
    return this.busy ? 'true' : 'false';
  }
}
