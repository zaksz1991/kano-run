import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { startupFiles } from '../scripts/generate-preload.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const ignored = read('.vercelignore').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const config = JSON.parse(read('vercel.json'));

// Every pattern is root-anchored; a pattern is "a file or folder at the project root".
function isIgnored(urlPath) {
  const p = urlPath.replace(/^\/+/, '');
  return ignored.some((rule) => {
    const r = rule.replace(/^\//, '');
    return p === r || p.startsWith(r + '/');
  });
}

function redirected(urlPath) {
  return (config.redirects || []).some((rule) => new RegExp('^' + rule.source + '$').test(urlPath));
}

test('.vercelignore only lists root-anchored paths that exist', () => {
  assert.ok(ignored.length > 5);
  for (const rule of ignored) {
    assert.ok(rule.startsWith('/'), `${rule} must start with / so it cannot match a nested folder`);
    assert.ok(existsSync(new URL('..' + rule, import.meta.url)), `${rule} does not exist (remove it from .vercelignore)`);
  }
});

test('nothing the game loads is ignored or redirected away', () => {
  const needed = new Set(['/', '/index.html', '/privacy', '/privacy.html', '/terms', '/terms.html', '/kano-preload.js', '/sw.js',
    '/manifest.webmanifest', '/favicon.svg', '/api/leaderboard', '/api/live-users', '/api/players-ever']);
  for (const file of startupFiles()) needed.add(file);
  for (const file of needed) {
    assert.ok(!isIgnored(file), `${file} is needed by the game but listed in .vercelignore`);
    assert.ok(!redirected(file), `${file} is needed by the game but matches a redirect in vercel.json`);
  }
  for (const dir of ['/js/x.js', '/css/x.css', '/vendor/x.js', '/api/x.js', '/public/x', '/assets/models/vehicles/keke/keke-3.glb']) {
    assert.ok(!isIgnored(dir), `${dir} must be deployed`);
    assert.ok(!redirected(dir), `${dir} must not be redirected`);
  }
});

test('index.html and the pages it links need nothing from an ignored folder', () => {
  const html = read('index.html') + read('privacy.html') + read('terms.html');
  for (const m of html.matchAll(/(?:src|href)="(\/[^"#?]+)"/g)) {
    assert.ok(!isIgnored(m[1]), `${m[1]} is linked from a page but ignored`);
    assert.ok(!redirected(m[1]), `${m[1]} is linked from a page but redirected`);
  }
});

test('dev-only pages and notes are redirected if the ignore file is not applied', () => {
  for (const url of ['/zz_sheet', '/zz_sheet.html', '/glb-model-review', '/chars_tmp.html', '/APPLY.txt', '/DELETE_THESE.txt', '/tests/step3-delivery.test.mjs', '/docs/x.md', '/scripts/generate-preload.mjs']) {
    assert.ok(redirected(url), `${url} should be redirected`);
  }
  for (const rule of config.redirects) assert.equal(rule.permanent, false, 'use a temporary redirect so a mistake can be undone');
});

test('the existing cache headers are untouched', () => {
  assert.ok(config.headers.find((h) => h.source === '/assets/models/(.*)'));
  assert.ok(config.headers.find((h) => h.source === '/kano-preload.js'));
  assert.equal(config.outputDirectory, '.');
  assert.equal(config.cleanUrls, true);
});
