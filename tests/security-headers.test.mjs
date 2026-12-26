import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const config = JSON.parse(read('vercel.json'));
const all = config.headers.find((h) => h.source === '/(.*)').headers;
const header = (name) => all.find((h) => h.key.toLowerCase() === name.toLowerCase())?.value;

function directives(policy) {
  const out = {};
  for (const part of policy.split(';').map((x) => x.trim()).filter(Boolean)) {
    const [name, ...sources] = part.split(/\s+/);
    out[name] = sources;
  }
  return out;
}
const csp = directives(header('Content-Security-Policy') || '');

test('the page is sent with a content security policy that closes the big doors', () => {
  assert.deepEqual(csp['default-src'], ["'self'"]);
  assert.deepEqual(csp['object-src'], ["'none'"]);
  assert.deepEqual(csp['base-uri'], ["'self'"]);
  assert.deepEqual(csp['form-action'], ["'self'"]);
  assert.deepEqual(csp['frame-ancestors'], ["'none'"], 'nobody can put the game in a frame');
});

test('no wildcard, no plain http, no eval, and no data: or blob: scripts', () => {
  for (const [name, sources] of Object.entries(csp)) {
    assert.ok(!sources.includes('*'), `${name} has a wildcard`);
    assert.ok(!sources.some((s) => /^http:/.test(s)), `${name} allows plain http`);
  }
  assert.ok(!csp['script-src'].includes("'unsafe-eval'"));
  assert.ok(!csp['script-src'].some((s) => s === 'data:' || s === 'blob:'));
});

test('scripts may only come from this site and the three.js CDN', () => {
  const hosts = csp['script-src'].filter((s) => /^https:/.test(s));
  assert.deepEqual(hosts, ['https://cdn.jsdelivr.net']);
  assert.ok(csp['script-src'].includes("'wasm-unsafe-eval'"), 'the model decoder is WebAssembly');
});

test('every outside address the code talks to is in the policy', () => {
  const allowedHosts = new Set(Object.values(csp).flat().filter((s) => /^https:/.test(s)).map((s) => new URL(s).host));
  // Addresses that are only ever links the player may tap, schema names, the site itself, or code that is switched off.
  const linksOnly = new Set(['kano-run.vercel.app', 'schema.org', 'ruffneck-entertainment.vercel.app', 'ruffneck-lms.vercel.app', 'your-project.supabase.co']);
  const files = ['index.html', ...readdirSync(new URL('../js/', import.meta.url)).filter((f) => /\.(js|mjs)$/.test(f)).map((f) => `js/${f}`)];
  const found = new Map();
  for (const file of files) {
    for (const m of read(file).matchAll(/https:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) {
      const host = m[1].toLowerCase();
      if (!found.has(host)) found.set(host, file);
    }
  }
  for (const [host, file] of found) {
    assert.ok(allowedHosts.has(host) || linksOnly.has(host), `${host} (in ${file}) is not in the content security policy or the links-only list`);
  }
});

test('framing, transport and window-isolation headers are set', () => {
  assert.equal(header('X-Frame-Options'), 'DENY');
  assert.match(header('Strict-Transport-Security'), /^max-age=(\d+)$/);
  assert.ok(Number(header('Strict-Transport-Security').match(/\d+/)[0]) >= 31_536_000, 'at least a year');
  assert.doesNotMatch(header('Strict-Transport-Security'), /preload|includeSubDomains/, 'not committing sub-domains to HTTPS without being asked');
  assert.equal(header('Cross-Origin-Opener-Policy'), 'same-origin');
});

test('the older headers are still there', () => {
  assert.equal(header('X-Content-Type-Options'), 'nosniff');
  assert.equal(header('Referrer-Policy'), 'strict-origin-when-cross-origin');
  assert.equal(header('Permissions-Policy'), 'camera=(), microphone=(), geolocation=()');
});

test('the statistics endpoint is covered by the policy and is not cached', () => {
  assert.ok(csp['connect-src'].includes("'self'"));
  const server = read('api/event.js');
  assert.match(server, /Cache-Control', 'no-store/);
  assert.match(server, /nosniff/);
});

test('every web link that opens a new tab keeps the new page away from the game', () => {
  for (const file of ['index.html', 'about.html', 'privacy.html', 'terms.html']) {
    for (const tag of read(file).match(/<a\b[^>]*target="_blank"[^>]*>/gi) || []) assert.match(tag, /noopener/i, `${file}: ${tag}`);
  }
});

test('leaderboard names are put on the page as text, never as markup', () => {
  const ui = read('js/GlobalLeaderboardBridge.js');
  assert.match(ui, /td\.textContent = value/);
  assert.match(ui, /item\.textContent = `\$\{row\.name\}/);
  const api = read('api/leaderboard.js');
  assert.match(api, /replace\(\/\[\\u0000-\\u001f\\u007f<>\]\/g, ''\)/, 'the server also strips < and > from names');
});

test('the repository holds no secrets: server settings are read from the environment only', () => {
  const env = new Set();
  for (const file of readdirSync(new URL('../api/', import.meta.url))) for (const m of read(`api/${file}`).matchAll(/process\.env\.([A-Z0-9_]+)/g)) env.add(m[1]);
  assert.deepEqual([...env].sort(), ['KANO_ALLOWED_ORIGINS', 'KANO_ANALYTICS_KEY', 'UPSTASH_REDIS_REST_TOKEN', 'UPSTASH_REDIS_REST_URL']);
  for (const file of ['index.html', ...readdirSync(new URL('../js/', import.meta.url)).filter((f) => /\.(js|mjs)$/.test(f)).map((f) => `js/${f}`), ...readdirSync(new URL('../api/', import.meta.url)).map((f) => `api/${f}`)]) {
    const text = read(file);
    assert.doesNotMatch(text, /AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY|sk_live_|ghp_[A-Za-z0-9]{30}|xox[bp]-[0-9A-Za-z-]{20}|eyJhbGciOi[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{20,}/, `${file} looks like it holds a secret`);
  }
});
