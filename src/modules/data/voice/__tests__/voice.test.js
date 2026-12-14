import { Capacitor } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { canListen, listen, speak, stopListening, yesNo } from 'data/voice';

jest.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: jest.fn(() => false) } }));
jest.mock('@capacitor-community/speech-recognition', () => ({
  SpeechRecognition: {
    available: jest.fn(async () => ({ available: true })),
    checkPermissions: jest.fn(async () => ({ speechRecognition: 'prompt' })),
    requestPermissions: jest.fn(async () => ({ speechRecognition: 'granted' })),
    start: jest.fn(async () => ({ matches: ['mark gym done'] })),
    stop: jest.fn(async () => {})
  }
}));
jest.mock('@capacitor-community/text-to-speech', () => ({ TextToSpeech: { speak: jest.fn(async () => {}), stop: jest.fn(async () => {}) } }));

class FakeRec {
  static last = null;
  constructor() { FakeRec.last = this; }
  start() { this.started = true; }
  stop() { this.onend(); }
}

beforeEach(() => {
  jest.clearAllMocks();
  Capacitor.isNativePlatform.mockReturnValue(false);
  delete window.webkitSpeechRecognition;
});

describe('voice (RT-65)', () => {
  it('understands yes and no in English, Hindi and Hinglish', () => {
    expect(['yes', 'Haan', 'theek hai', 'हाँ', 'ok.'].map(yesNo)).toEqual(['yes', 'yes', 'yes', 'yes', 'yes']);
    expect(['No', 'nahi', 'नहीं', 'rehne do'].map(yesNo)).toEqual(['no', 'no', 'no', 'no']);
    expect(yesNo('mark gym done')).toBeNull();
  });

  it('listens in the browser only when asked, in the chosen language', async () => {
    expect(await canListen()).toBe(false);
    window.webkitSpeechRecognition = FakeRec;
    expect(await canListen()).toBe(true);
    expect(FakeRec.last).toBeNull();
    const heard = listen('hi-IN');
    const rec = FakeRec.last;
    expect(rec.started).toBe(true);
    expect(rec.lang).toBe('hi-IN');
    rec.onresult({ results: [[{ transcript: ' gym ho gaya ' }]] });
    rec.onend();
    expect(await heard).toBe('gym ho gaya');
  });

  it('stopping ends listening with nothing heard', async () => {
    window.webkitSpeechRecognition = FakeRec;
    const heard = listen('hinglish');
    expect(FakeRec.last.lang).toBe('en-IN');
    await stopListening();
    expect(await heard).toBe('');
  });

  it('uses the native plugins on the phone, asking for the microphone first', async () => {
    Capacitor.isNativePlatform.mockReturnValue(true);
    expect(await listen('en-IN')).toBe('mark gym done');
    expect(SpeechRecognition.requestPermissions).toHaveBeenCalled();
    expect(SpeechRecognition.start).toHaveBeenCalledWith(expect.objectContaining({ language: 'en-IN', popup: false }));
    SpeechRecognition.requestPermissions.mockResolvedValueOnce({ speechRecognition: 'denied' });
    await expect(listen('en-IN')).rejects.toThrow(/microphone/);
    await speak('Done **well**\n```json\n{"proposals":[]}\n```', 'hi-IN');
    expect(TextToSpeech.speak).toHaveBeenCalledWith({ text: 'Done well', lang: 'hi-IN', rate: 1.0 });
  });
});
