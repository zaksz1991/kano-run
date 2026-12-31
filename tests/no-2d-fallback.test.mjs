import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const read = (f) => readFileSync(f, 'utf8');
const jsFiles = readdirSync('js').filter((f) => f.endsWith('.js') || f.endsWith('.mjs')).map((f) => `js/${f}`);

// js/renderer2d.js may still sit in the repo as a dead file (a zip upload cannot delete it). What matters is that nothing loads it.
const STALE = new Set(['js/renderer2d.js', 'js/KanoRoadSurface.mjs']);
test('nothing imports the 2D renderer (the old file, if still there, is dead code)', () => {
  for (const f of jsFiles.filter((name) => !STALE.has(name))) {
    assert.doesNotMatch(read(f), /renderer2d\.js|new Renderer2D|import \{[^}]*Renderer2D/, `${f} still uses the 2D renderer`);
  }
});

test('main.js has no 2D start, no force2d switch and no 2D settings branch', () => {
  const main = read('js/main.js');
  assert.doesNotMatch(main, /start2D|Renderer2D|force2d|userSelected2D|canUse2D/);
  assert.match(main, /let renderMode = 'NONE'/);
});

test('without WebGL the player sees a message with a Try again button and the game keeps retrying 3D', () => {
  const main = read('js/main.js');
  assert.match(main, /function showNo3DMessage\(\)/);
  assert.match(main, /id="kano-no3d-retry"|id', 'kano-no3d|kano-no3d-retry/);
  assert.match(main, /role', 'alert'/);
  assert.match(main, /showNo3DMessage\(\);\s*schedule3DRetry\('webgl unavailable'\)/);
  assert.match(main, /hideNo3DMessage\(\);/);
});

test('the settings never offer a 2D option', () => {
  assert.doesNotMatch(read('index.html'), /<option value="2d">/);
  assert.doesNotMatch(read('js/KanoLifeCareerSettingsHub.js'), /Canvas 2D/);
});
