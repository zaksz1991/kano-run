import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('privacy and terms pages exist, are finished and mobile friendly', () => {
  for (const f of ['../privacy.html', '../terms.html']) {
    assert.ok(existsSync(new URL(f, import.meta.url)), f);
    const html = read(f);
    assert.match(html, /<meta name="viewport"/);
    assert.match(html, /href="\/"/, 'links back to the game');
    assert.doesNotMatch(html, /lorem|todo|placeholder|example\.com|@@/i);
  }
  const privacy = read('../privacy.html');
  for (const word of ['leaderboard', 'Supabase', 'Vercel']) assert.match(privacy, new RegExp(word));
});

test('start screen shows the privacy and terms links on the PLAY page', () => {
  const index = read('../index.html');
  assert.match(index, /class="promo kano-legal"/);
  assert.match(index, /href="\/privacy"/);
  assert.match(index, /href="\/terms"/);
  const pages = read('../js/KanoStartPages.js');
  assert.match(pages, /#kano-resume-run-button,\.kano-legal'/, 'legal row belongs to the PLAY page');
  assert.match(pages, /\.kano-legal\{display:flex!important/);
});

test('opening a policy page cannot overwrite the cached game shell', () => {
  const sw = read('../public/sw.js');
  assert.match(sw, /const isGamePage = path === '\/' \|\| path === '\/index\.html'/);
  assert.match(sw, /const key = isGamePage \? '\/' : path/);
});

test('MISSIONS About note links to the full policy pages', () => {
  const pages = read('../js/KanoStartPages.js');
  assert.match(pages, /href="\/privacy"[^>]*>Read the full Privacy Policy/);
  assert.match(pages, /href="\/terms"[^>]*>Terms of Use/);
});
