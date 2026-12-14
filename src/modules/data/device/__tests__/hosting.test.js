// RT-97: browsers must check for a new build on every load, or they keep
// running the old app for an hour after a deploy.
import fs from 'fs';

const hosting = JSON.parse(fs.readFileSync('firebase.json', 'utf8')).hosting;
const rule = (source) => (hosting.headers || []).find((h) => h.source === source);
const cache = (source) => {
  const r = rule(source);
  const h = r && r.headers.find((x) => x.key === 'Cache-Control');
  return h && h.value;
};

describe('hosting cache headers (RT-97)', () => {
  it('makes the app code, pages and manifest revalidate on every load', () => {
    expect(cache('**/*.@(js|html|webmanifest)')).toBe('no-cache');
    expect(cache('/')).toBe('no-cache');
  });
});
