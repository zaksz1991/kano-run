import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const renderer = readFileSync('js/renderer3d.js', 'utf8');
const baked = readFileSync('js/KanoMobilePedestrians.js', 'utf8');
const pose = readFileSync('js/KanoRealKekePassengerPoseUpgrade.js', 'utf8');
const { Renderer3D } = await import('../js/renderer3d.js');

test('the person placeholder draws nothing: no hand-built body can show before your model arrives', () => {
  const holder = Renderer3D.prototype.makeSecurityPlaceholder.call({});
  assert.equal(holder.children.length, 0);
  assert.equal(holder.userData.kanoPersonHolder, true);
  assert.doesNotMatch(renderer, /guard\.add\(torso\)|new THREE\.SphereGeometry\(0\.18, 12, 10\)/);
});

test('phone people are drawn from the model textures by the GPU, not guessed per vertex on the CPU', () => {
  assert.doesNotMatch(baked, /rescueWhite|getImageData|garments = \[/);
  assert.match(baked, /map: part\.textured \? mat\.map : null/);
  assert.match(baked, /materials/);
  // many materials are folded together so a person stays at a few draw calls
  assert.match(baked, /MAX_DRAW_CALLS_PER_PERSON = 4/);
});

test('waiting passengers stand on the pavement beside the sign, not on the post or the road', () => {
  assert.match(pose, /root\.position\.set\(sideSign > 0 \? 2\.8 : -2\.0, 0, 0\.9\)/);
});
