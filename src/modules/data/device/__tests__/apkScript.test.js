// RT-99: npm run apk finds Java and the Android SDK when they aren't set.
import fs from 'fs';
import { join } from 'path';
import { APK, NAMED_APK, gradleEnv } from '../../../../../scripts/apk-env.js';

describe('npm run apk (RT-99)', () => {
  it('is a package script', () => {
    expect(JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts.apk).toBe('node scripts/apk.js');
  });

  it('uses Android Studio’s Java and SDK on Windows when nothing is set', () => {
    const env = gradleEnv({ ProgramFiles: 'C:\\PF', LOCALAPPDATA: 'C:\\L' }, 'win32', () => true);
    expect(env.JAVA_HOME).toBe(join('C:\\PF', 'Android', 'Android Studio', 'jbr'));
    expect(env.ANDROID_HOME).toBe(join('C:\\L', 'Android', 'Sdk'));
  });

  it('keeps what is already set, and leaves out folders that don’t exist', () => {
    expect(gradleEnv({ JAVA_HOME: 'mine', ANDROID_HOME: 'sdk' }, 'win32', () => true))
      .toMatchObject({ JAVA_HOME: 'mine', ANDROID_HOME: 'sdk' });
    expect(gradleEnv({ HOME: '/h' }, 'linux', () => false).JAVA_HOME).toBeUndefined();
  });

  it('points at the debug APK and names the copy Routine.apk', () => {
    expect(APK).toBe(join('android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk'));
    expect(NAMED_APK).toBe(join('android', 'app', 'build', 'outputs', 'apk', 'debug', 'Routine.apk'));
  });
});
