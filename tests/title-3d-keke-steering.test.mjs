import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasOwnLivery, yellowize } from '../js/KanoYellowKeke.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const main = read('js/main.js');
const renderer = read('js/renderer3d.js');
const html = read('index.html');

test('a saved "2d" quality can no longer lock the game into the flat renderer', () => {
  // Reset to Auto at start-up (only the ?force2d debug audit may keep it), and the settings no longer offer Canvas 2D.
  assert.match(main, /save\.settings\.quality === '2d' && !force2d\) \{\s*save\.settings\.quality = 'auto';/);
  assert.match(main, /event\.detail\?\.quality === '2d' \? 'auto'/);
  assert.doesNotMatch(html, /<option value="2d">/);
});

test('the old keke-3 recolour leaves the real napep models (keke-4, keke-5) alone', () => {
  assert.equal(hasOwnLivery({ userData: { modelPath: 'vehicles/keke/keke-5.glb' } }), true);
  assert.equal(hasOwnLivery({ userData: { modelPath: 'vehicles/keke/keke-4.glb' } }), true);
  assert.equal(hasOwnLivery({ userData: { modelPath: 'vehicles/keke/keke-3.glb' } }), false);
  assert.equal(hasOwnLivery({ userData: {} }), false);
  // yellowize on a keke-5 must not even traverse it.
  let touched = false;
  yellowize({ userData: { modelPath: 'vehicles/keke/keke-5.glb' }, traverse() { touched = true; } });
  assert.equal(touched, false);
});

test('the keke noses into a lane change (heading follows sideways speed) instead of only leaning', () => {
  assert.match(renderer, /const sideSpeed = dt > 1e-4 \? \(this\.player\.position\.x - xBefore\) \/ dt : 0;/);
  assert.match(renderer, /this\.player\.rotation\.y = this\.driveFacingY \+ this\._kanoSteerYaw \+ \(body \? body\.wobble : 0\);/);
  assert.match(renderer, /THREE\.MathUtils\.clamp\(-sideSpeed \* 0\.035, -0\.2, 0\.2\)/);
});

test('the title page lifts the street in frame with a camera view offset and always clears it', () => {
  assert.match(renderer, /applyTitleFraming\(\) \{/);
  assert.match(renderer, /this\.applyTitleFraming\(\);\s*this\.updateMobileDistanceCulling\(\);/);
  assert.match(renderer, /this\.camera\.setViewOffset\(width, height, shift \* width, lift \* height, width, height\)/);
  assert.match(renderer, /this\.camera\.clearViewOffset\(\)/);
});
