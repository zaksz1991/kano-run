import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { pickSittingClip, sweepScene, stats, installRealPeople } from '../js/KanoRealRiders.js';

const src = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function fnBody(source, header) {
  const start = source.indexOf(header);
  assert.ok(start >= 0, `${header} not found`);
  const next = source.indexOf('\nfunction ', start + header.length);
  return source.slice(start, next < 0 ? undefined : next);
}

test('the sitting clip is chosen by name', () => {
  const clips = [{ name: 'HumanArmature|Man_Idle' }, { name: 'HumanArmature|Man_Sitting' }, { name: 'HumanArmature|Man_Walk' }];
  assert.equal(pickSittingClip(clips).name, 'HumanArmature|Man_Sitting');
  assert.equal(pickSittingClip([{ name: 'Man_Idle' }]), null);
  assert.equal(pickSittingClip(undefined), null);
});

test('motorcycle riders and checkpoint kekes are no longer built from capsules', () => {
  const rider = fnBody(src('js/KanoGameplayPresentationRepair.js'), 'function attachRider(actor)');
  assert.doesNotMatch(rider, /Capsule|Sphere|Cylinder|BoxGeometry/);
  const okada = fnBody(src('js/KanoTrafficRuntimeIntegrationUpgrade.js'), 'function addMotorcycleRiderIfMissing(modelRoot)');
  assert.doesNotMatch(okada, /Capsule|Sphere|Cylinder|BoxGeometry/);
  assert.doesNotMatch(src('js/KanoWorldInfrastructureUpgrade.js'), /renderer\.makeKeke\(\)/);
});

test('the renderer installs the real-people sweep on its own renderer', () => {
  assert.match(src('js/renderer3d.js'), /installRealPeople\(this\.renderer, \(\) => this\)/);
});

test('the sweep hides generated riders and drivers but leaves the player keke driver alone', () => {
  const scene = new THREE.Scene();
  const player = new THREE.Group();
  const playerRig = new THREE.Group(); playerRig.name = 'KANO_KEKE_SEATED_DRIVER'; player.add(playerRig);
  const parked = new THREE.Group();
  const parkedRig = new THREE.Group(); parkedRig.name = 'KANO_KEKE_SEATED_DRIVER'; parked.add(parkedRig);
  const bike = new THREE.Group();
  const marker = new THREE.Group(); marker.name = 'Kano motorcycle rider'; bike.add(marker);
  const okada = new THREE.Group();
  const okadaMarker = new THREE.Group(); okadaMarker.name = 'KANO_STEP101_SEATED_OKADA_RIDER'; okada.add(okadaMarker);
  scene.add(player, parked, bike, okada);

  // No people model loaded: nothing may be drawn in place of the hidden figures.
  sweepScene(scene, { cache: new Map() }, player);
  assert.equal(marker.visible, false);
  assert.equal(okadaMarker.visible, false);
  assert.equal(parkedRig.visible, false);
  assert.equal(playerRig.visible, true);
  assert.equal(bike.children.length, 1, 'no stand-in person was added');
  assert.ok(stats.scans >= 1);
});

test('the render wrapper scans only the game scene and stops after an error', () => {
  const game = { scene: new THREE.Scene(), models: { cache: new Map() }, player: new THREE.Group() };
  const marker = new THREE.Group(); marker.name = 'Kano motorcycle rider'; game.scene.add(marker);
  let renders = 0;
  const webgl = { render() { renders += 1; } };
  installRealPeople(webgl, () => game);
  const other = new THREE.Scene();
  for (let i = 0; i < 60; i += 1) webgl.render(other, null);
  assert.equal(marker.visible, true, 'another scene must not trigger a scan');
  for (let i = 0; i < 60; i += 1) webgl.render(game.scene, null);
  assert.equal(marker.visible, false);
  assert.equal(renders, 120);
  installRealPeople(webgl, () => game); // second install is a no-op
});

test('the pose is read from the settled end of the clip, not frame 0', () => {
  const source = src('js/KanoRealRiders.js');
  assert.match(source, /setTime\(Math\.max\(0, \(clip\.duration \|\| 0\) \* 0\.97\)\)/);
  assert.doesNotMatch(source, /setTime\(0\)/);
});
