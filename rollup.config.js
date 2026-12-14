// Build pipeline: src/main.js -> dist/app.js (+ dist/index.html).
// Capacitor later copies the whole dist/ folder into the Android app.
import path from 'node:path';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import lwc from '@lwc/rollup-plugin';
import replace from '@rollup/plugin-replace';
import resolve from '@rollup/plugin-node-resolve';
import serve from 'rollup-plugin-serve';
import livereload from 'rollup-plugin-livereload';

// `rollup -c -w` sets ROLLUP_WATCH, so one config serves both dev and build.
const watching = !!process.env.ROLLUP_WATCH;

// Firebase web config, kept out of git (see README). Without it the app builds
// but can't sign in, which is fine for CI.
const firebaseConfig = existsSync('firebase.config.json') ? readFileSync('firebase.config.json', 'utf8') : 'null';

// Calendar sign-in on the web (RT-34): public OAuth client ids, kept out of git
// like the Firebase config. Google's comes from calendar.config.json, or else the
// web client in google-services.json; Microsoft's from calendar.config.json.
const calendarConfig = (() => {
  const own = existsSync('calendar.config.json') ? JSON.parse(readFileSync('calendar.config.json', 'utf8')) : {};
  let googleClientId = own.googleClientId || '';
  if (!googleClientId && existsSync('android/app/google-services.json')) {
    const gs = JSON.parse(readFileSync('android/app/google-services.json', 'utf8'));
    const web = ((gs.client && gs.client[0] && gs.client[0].oauth_client) || []).find((o) => o.client_type === 3);
    googleClientId = web ? web.client_id : '';
  }
  return JSON.stringify({ googleClientId, microsoftClientId: own.microsoftClientId || '' });
})();

// Tiny inline plugin: copy public/ (the HTML shell and web app files) next to the bundle.
const copyHtml = () => ({
  name: 'copy-html',
  buildStart() {
    this.addWatchFile(path.resolve('public/index.html'));
  },
  writeBundle() {
    mkdirSync('dist', { recursive: true });
    // index.html plus the web app's manifest, icons and service worker (RT-30).
    readdirSync('public').forEach((f) => copyFileSync(`public/${f}`, `dist/${f}`));
  }
});

export default {
  input: 'src/main.js',
  // One file: the sign-in plugin loads its web code with import(), which would
  // otherwise need a second chunk.
  output: { file: 'dist/app.js', format: 'esm', sourcemap: watching, inlineDynamicImports: true },
  plugins: [
    // LWC's engine reads process.env.NODE_ENV; browsers have no `process`.
    replace({
      preventAssignment: true,
      'process.env.NODE_ENV': JSON.stringify(watching ? 'development' : 'production'),
      __FIREBASE_CONFIG__: firebaseConfig,
      __CALENDAR_CONFIG__: calendarConfig
    }),
    // Lets us import npm packages (Firebase in step 2) by bare name.
    resolve({ browser: true }),
    // Compiles .html templates + .css + .js into components.
    // A folder src/modules/<namespace>/<name>/ becomes import '<namespace>/<name>'.
    lwc({ modules: [{ dir: path.resolve('src/modules') }] }),
    copyHtml(),
    // Dev only: serve on all interfaces so your phone on the same Wi-Fi can open it.
    watching && serve({ contentBase: 'dist', host: '0.0.0.0', port: 3001 }),
    watching && livereload('dist')
  ].filter(Boolean)
};
