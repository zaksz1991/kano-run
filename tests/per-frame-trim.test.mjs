import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { singlePassTransparentDoubleSided } from '../js/KanoSinglePassGlass.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('transparent double-sided materials (keke window glass) are forced to a single draw, once', () => {
  const scene = new THREE.Scene();
  const glass = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5, side: THREE.DoubleSide });
  const solid = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
  const leaf = new THREE.MeshStandardMaterial({ transparent: true, side: THREE.FrontSide });
  const g = new THREE.BufferGeometry();
  scene.add(new THREE.Mesh(g, glass), new THREE.Mesh(g, solid), new THREE.Mesh(g, [leaf, glass]));
  assert.equal(glass.forceSinglePass, false);
  const changed = singlePassTransparentDoubleSided(scene);
  assert.equal(changed, 1, 'the shared glass material is changed once; the others are left alone');
  assert.equal(glass.forceSinglePass, true);
  assert.equal(solid.forceSinglePass, false);
  assert.equal(leaf.forceSinglePass, false);
  assert.equal(singlePassTransparentDoubleSided(scene), 0, 'already single-pass materials are not touched again');
  assert.equal(singlePassTransparentDoubleSided(null), 0);
});

test('main.js loads the single-pass glass sweep', () => {
  assert.match(read('js/main.js'), /^import '\.\/KanoSinglePassGlass\.js';$/m);
});

test('seated-driver animation no longer walks the whole scene every frame', () => {
  const src = read('js/KanoSeatedDriverMotionUpgrade.js');
  assert.match(src, /renderer\.__kanoDriverRigCache/);
  assert.match(src, /now - \(renderer\.__kanoDriverRigCacheAt \|\| 0\) > 400/);
});
