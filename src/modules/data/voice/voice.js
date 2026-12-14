// @ts-check
// Voice for the assistant (RT-65): speech to text and reading replies aloud,
// in English (India), Hindi or Hinglish. On the phone it uses the native
// speech plugins (Android WebView has no Web Speech recognition); in the
// browser it uses the Web Speech API. Nothing is heard unless listen() runs.
import { Capacitor } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { TextToSpeech } from '@capacitor-community/text-to-speech';

/** @typedef {'en-IN' | 'hi-IN' | 'hinglish'} VoiceLang */

export const VOICE_LANGS = [
  { id: 'en-IN', label: 'English (India)' },
  { id: 'hi-IN', label: 'Hindi' },
  { id: 'hinglish', label: 'Hinglish' }
];

/** Hinglish is heard and spoken as Indian English, so it comes back in Latin script. */
const tagOf = (lang) => (lang === 'hi-IN' ? 'hi-IN' : 'en-IN');

const native = () => Capacitor.isNativePlatform();
/** @returns {any} */
const webRecognizer = () => (typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)) || null;

/** Can this device turn speech into text? */
export async function canListen() {
  if (native()) {
    try {
      return (await SpeechRecognition.available()).available;
    } catch {
      return false;
    }
  }
  return !!webRecognizer();
}

/** Can this device read replies aloud? */
export function canSpeak() {
  return native() || (typeof window !== 'undefined' && 'speechSynthesis' in window);
}

/** The recogniser in use, so stopListening() can end it. @type {any} */
let current = null;

/**
 * Listen once and return what was said ('' if nothing). Asks for the
 * microphone permission on the phone the first time.
 * @param {VoiceLang} lang
 * @returns {Promise<string>}
 */
export async function listen(lang) {
  if (native()) {
    let perm = await SpeechRecognition.checkPermissions();
    if (perm.speechRecognition !== 'granted') perm = await SpeechRecognition.requestPermissions();
    if (perm.speechRecognition !== 'granted') throw new Error('Allow the microphone for Routine to talk to the assistant.');
    current = SpeechRecognition;
    try {
      const r = await SpeechRecognition.start({ language: tagOf(lang), maxResults: 1, partialResults: false, popup: false });
      return ((r.matches && r.matches[0]) || '').trim();
    } finally {
      current = null;
    }
  }
  const Rec = webRecognizer();
  if (!Rec) throw new Error('This browser can’t listen. Try Chrome, or type instead.');
  return new Promise((resolve, reject) => {
    const rec = new Rec();
    rec.lang = tagOf(lang);
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    let heard = '';
    rec.onresult = (e) => { heard = e.results[0][0].transcript; };
    rec.onerror = (e) => {
      current = null;
      if (e.error === 'no-speech' || e.error === 'aborted') resolve('');
      else reject(new Error(e.error === 'not-allowed' ? 'Allow the microphone to talk to the assistant.' : 'Couldn’t hear that. Try again.'));
    };
    rec.onend = () => { current = null; resolve(heard.trim()); };
    current = rec;
    rec.start();
  });
}

/** Stop listening now. */
export async function stopListening() {
  const c = current;
  current = null;
  if (c) await c.stop();
}

/**
 * Read text aloud. Code blocks and markdown marks are skipped.
 * @param {string} text
 * @param {VoiceLang} lang
 */
export async function speak(text, lang) {
  const plain = String(text || '').replace(/```[\s\S]*?```/g, '').replace(/[*_#`>]/g, '').trim();
  if (!plain) return;
  if (native()) {
    await TextToSpeech.speak({ text: plain, lang: tagOf(lang), rate: 1.0 });
    return;
  }
  if (!canSpeak()) return;
  window.speechSynthesis.cancel();
  const u = new window.SpeechSynthesisUtterance(plain);
  u.lang = tagOf(lang);
  window.speechSynthesis.speak(u);
}

/** Stop reading aloud. */
export async function stopSpeaking() {
  if (native()) await TextToSpeech.stop();
  else if (canSpeak()) window.speechSynthesis.cancel();
}

const YES = /^(yes|yeah|yep|yup|sure|ok|okay|approve|do it|go ahead|haan|haa|han|ha|ji|ji haan|theek hai|thik hai|kar do|हाँ|हां|जी|ठीक है|कर दो)[.!]?$/i;
const NO = /^(no|nope|nah|reject|cancel|don'?t|nahi|nahin|na|mat karo|rehne do|नहीं|ना|मत करो|रहने दो)[.!]?$/i;

/**
 * A spoken yes or no, in English, Hindi or Hinglish (AI-03 by voice).
 * @param {string} text
 * @returns {'yes' | 'no' | null}
 */
export function yesNo(text) {
  const t = String(text || '').trim().toLowerCase();
  if (YES.test(t)) return 'yes';
  if (NO.test(t)) return 'no';
  return null;
}
