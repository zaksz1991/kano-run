import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startupFiles, buildPreloadScript } from '../scripts/generate-preload.mjs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('kano-preload.js is exactly what js/main.js needs at start-up (regenerate with scripts/generate-preload.mjs)', () => {
  const list = startupFiles();
  assert.equal(read('../kano-preload.js'), buildPreloadScript(list));
  assert.ok(list.includes('/js/main.js'));
  assert.ok(list.length > 60 && list.length < 160, `unexpected size ${list.length}`);
});

test('modules that only the deferred life/career/social roots need are not preloaded at t=0', () => {
  const list = startupFiles();
  for (const late of ['/js/KanoPlayerHandle.js', '/js/KanoLifeCareerSettingsHub.js', '/js/KanoNorthernDriverSocialNetworkUpgrade.js']) {
    assert.ok(!list.includes(late), `${late} should load after the game is ready`);
  }
});

test('deferred modules wait for the game to be ready before they download', () => {
  const html = read('../index.html');
  assert.match(html, /function waitForGame\(\)/);
  assert.match(html, /window\.kanoGame && window\.kanoRenderer\) \|\| waited > 240000/);
  assert.doesNotMatch(html, /requestIdleCallback\(loadAll, \{ timeout: 5000 \}\)/);
});

test('slow connections see a loading bar instead of a "taking too long" error', () => {
  const html = read('../index.html');
  assert.match(html, /kano-load-bar/);
  assert.match(html, /__kanoPreloadCount/);
  assert.doesNotMatch(html, /taking too long to load/);
  assert.match(html, /Date\.now\(\) - lastMove > 90000/, 'retry only after a long stall');
});
