// npm run apk (RT-99): build the web app, copy it into Android, build the debug
// APK, then print where it is and open its folder. JAVA_HOME and ANDROID_HOME
// are found automatically when they aren't set (Android Studio's defaults).
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyFileSync } from 'node:fs';
import { APK, NAMED_APK, gradleEnv } from './apk-env.js';

/** One command line, run in a shell so npm, npx and gradlew.bat work on Windows. */
function run(line, opts) {
  const r = spawnSync(line, { stdio: 'inherit', shell: true, ...opts });
  if (r.status !== 0) {
    console.error(`\n✗ ${line} failed.`);
    process.exit(r.status || 1);
  }
}

function main() {
  const root = resolve(fileURLToPath(import.meta.url), '..', '..');
  const env = gradleEnv(process.env, process.platform);
  if (!env.JAVA_HOME) {
    console.error('✗ Java not found. Install Android Studio, or set JAVA_HOME.');
    process.exit(1);
  }
  run('npm run build', { cwd: root });
  run('npx cap sync android', { cwd: root });
  const gradlew = join(root, 'android', process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
  run(`"${gradlew}" assembleDebug`, { cwd: join(root, 'android'), env });
  const apk = join(root, NAMED_APK);
  copyFileSync(join(root, APK), apk);
  console.log(`\n✓ APK ready: ${apk}`);
  // npm run deliver installs it instead of opening the folder.
  if (process.env.ROUTINE_NO_OPEN) return;
  const folder = join(apk, '..');
  if (process.platform === 'win32') spawnSync('explorer', [folder]);
  else if (process.platform === 'darwin') spawnSync('open', [folder]);
}

main();
