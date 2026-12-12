import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const renderer = readFileSync(new URL('../js/renderer3d.js', import.meta.url), 'utf8');

test('the chase camera is lower and closer, and looks further down the road, so the keke fills the frame', () => {
  // Was 3.95 up / 10.9 back (a small keke on a flat top-down road). Now 3.3 up / 9.4 (7.4 m behind the keke at z=2).
  assert.match(renderer, /const CHASE_CAMERA = \{ y: 3\.3, z: 9\.4, lookY: 0\.85, lookZ: -2\.2 \};/);
  assert.match(renderer, /this\.camera\.position\.y = driverView \? 2\.9 : view\.y;/);
  assert.match(renderer, /this\.camera\.position\.z = driverView \? 7\.2 : view\.z;/);
  assert.match(renderer, /const view = onTitle \? TITLE_CAMERA : CHASE_CAMERA;/);
});

test('the title screen keeps the old wide framing so the whole keke fits above its panel', () => {
  assert.match(renderer, /const TITLE_CAMERA = \{ y: 3\.95, z: 10\.9, lookY: 0\.72, lookZ: 0\.2 \};/);
  assert.match(renderer, /isTitleScreenUp\(\) \{/);
});

test('the chase camera is never closer than 6 m behind the keke (keke is at z=2)', () => {
  const z = Number(/const CHASE_CAMERA = \{ y: [\d.]+, z: ([\d.]+)/.exec(renderer)[1]);
  assert.ok(z - 2 >= 6, `chase camera is ${z - 2} m behind the keke`);
});
