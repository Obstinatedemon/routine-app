// Where npm run apk (RT-99) finds Java and the Android SDK, and where the APK lands.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const APK = join('android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
/** The copy to share or install, named after the app. */
export const NAMED_APK = join('android', 'app', 'build', 'outputs', 'apk', 'debug', 'Routine.apk');

/**
 * The environment for Gradle: what is set wins; otherwise Android Studio's
 * usual folders on Windows, macOS or Linux.
 * @param {Record<string, string | undefined>} env
 * @param {string} platform  process.platform
 * @param {(p: string) => boolean} [exists]
 */
export function gradleEnv(env, platform, exists = existsSync) {
  const out = { ...env };
  const home = env.USERPROFILE || env.HOME || '';
  const javas = platform === 'win32'
    ? [join(env.ProgramFiles || 'C:\\Program Files', 'Android', 'Android Studio', 'jbr')]
    : platform === 'darwin'
      ? ['/Applications/Android Studio.app/Contents/jbr/Contents/Home']
      : ['/opt/android-studio/jbr', join(home, 'android-studio', 'jbr')];
  const sdks = platform === 'win32'
    ? [join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Android', 'Sdk')]
    : platform === 'darwin'
      ? [join(home, 'Library', 'Android', 'sdk')]
      : [join(home, 'Android', 'Sdk')];
  if (!out.JAVA_HOME) out.JAVA_HOME = javas.find(exists);
  if (!out.ANDROID_HOME) out.ANDROID_HOME = sdks.find(exists);
  return out;
}
