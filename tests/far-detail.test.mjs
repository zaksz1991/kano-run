import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { classify, cutDistances, findFigures, installFarDetail, stats } from '../js/KanoFarDetail.js';

globalThis.window ??= {}; // the module publishes its on/off switch on window, as in the browser

const src = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function figure(key, z, name = '') {
  const g = new THREE.Group();
  g.name = name;
  g.userData.modelKey = key;
  g.position.set(0, 0, z);
  g.updateMatrixWorld(true);
  return g;
}

test('people, animals and vehicles are recognised; scenery is not', () => {
  assert.equal(classify(figure('passengerMan', 0)), 'people');
  assert.equal(classify(figure('hijabWomanB', 0)), 'people');
  assert.equal(classify(figure('cow', 0)), 'people');
  assert.equal(classify(figure('keke', 0)), 'vehicle');
  assert.equal(classify(figure('busB', 0)), 'vehicle');
  assert.equal(classify(figure('building', 0)), null);
  assert.equal(classify(figure('marketStallVeg', 0)), null);
  const walker = new THREE.Group(); walker.name = 'KANO_STREET_PERSON_4';
  assert.equal(classify(walker), 'people');
  assert.equal(classify(new THREE.Group()), null);
});

test('the cut distance follows the fog and never gets close to the player', () => {
  const clear = cutDistances({ far: 105 });
  assert.ok(Math.abs(clear.people - 68.25) < 0.01);
  assert.ok(Math.abs(clear.vehicle - 81.9) < 0.01);
  const harmattan = cutDistances({ far: 70 });
  assert.ok(harmattan.people < clear.people && harmattan.vehicle < clear.vehicle);
  const thick = cutDistances({ far: 20 });
  assert.equal(thick.people, 42);
  assert.equal(thick.vehicle, 54);
  assert.equal(cutDistances(null).people, cutDistances({ far: 105 }).people);
});

test('only the outermost figure is listed, the player is skipped, traffic roots count', () => {
  const scene = new THREE.Scene();
  const outer = figure('passengerMan', -10); const inner = figure('passenger', 0); outer.add(inner);
  const player = figure('keke', 0); const rider = figure('passengerMan', 0); player.add(rider);
  const bike = new THREE.Group(); bike.name = 'traffic actor'; // no model key of its own
  scene.add(outer, player, bike);
  const found = findFigures(scene, { player, trafficRoots: new Set([bike]) });
  assert.deepEqual(found.map((f) => f.node).sort((a, b) => a.id - b.id), [outer, bike].sort((a, b) => a.id - b.id));
  assert.equal(found.find((f) => f.node === bike).kind, 'vehicle');
});

function rig() {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xcccccc, 38, 105);
  const camera = new THREE.PerspectiveCamera(60, 0.5, 0.1, 125);
  camera.position.set(0, 3, 0);
  const player = new THREE.Group();
  const nearPerson = figure('passengerMan', -20);
  const farPerson = figure('passengerWoman', -100);
  const farCar = figure('car', -110);
  const nearCar = figure('car', -40);
  const midCar = figure('suv', -75); // between the people limit (68) and the vehicle limit (82)
  const hiddenByOthers = figure('passenger', -120); hiddenByOthers.visible = false;
  const building = figure('building', -120);
  scene.add(player, nearPerson, farPerson, farCar, nearCar, midCar, hiddenByOthers, building);
  const game = { scene, player, trafficActors: new Map() };
  const seen = [];
  const webgl = { render() { seen.push(new Map([nearPerson, farPerson, farCar, nearCar, midCar, hiddenByOthers, building].map((n) => [n, n.visible]))); } };
  installFarDetail(webgl, () => game);
  return { scene, camera, game, webgl, seen, nodes: { nearPerson, farPerson, farCar, nearCar, midCar, hiddenByOthers, building } };
}

test('far figures are hidden only while the renderer draws, then get their visibility back', () => {
  const { scene, camera, webgl, seen, nodes } = rig();
  webgl.render(scene, camera);
  const during = seen[0];
  assert.equal(during.get(nodes.nearPerson), true);
  assert.equal(during.get(nodes.farPerson), false);
  assert.equal(during.get(nodes.farCar), false);
  assert.equal(during.get(nodes.nearCar), true);
  assert.equal(during.get(nodes.midCar), true, 'a car at 75 m is inside the vehicle limit');
  assert.equal(during.get(nodes.building), true, 'scenery is never cut');
  assert.equal(nodes.farPerson.visible, true);
  assert.equal(nodes.farCar.visible, true);
  assert.equal(nodes.hiddenByOthers.visible, false, 'something another script hid stays hidden');
  assert.ok(stats.hiddenPeople >= 1 && stats.hiddenVehicles >= 1);
});

test('a figure comes back when it gets close and does not flicker at the edge', () => {
  const { scene, camera, webgl, seen, nodes } = rig();
  nodes.farPerson.position.z = -70; nodes.farPerson.updateMatrixWorld(true); // just past 68.25 (+3 camera height)
  webgl.render(scene, camera);
  assert.equal(seen[0].get(nodes.farPerson), false);
  nodes.farPerson.position.z = -66; nodes.farPerson.updateMatrixWorld(true); // inside the limit but inside the 8% band
  webgl.render(scene, camera);
  assert.equal(seen[1].get(nodes.farPerson), false, 'stays out inside the hysteresis band');
  nodes.farPerson.position.z = -50; nodes.farPerson.updateMatrixWorld(true);
  webgl.render(scene, camera);
  assert.equal(seen[2].get(nodes.farPerson), true);
});

test('it can be switched off, and another scene is never touched', () => {
  const { scene, camera, webgl, seen, nodes } = rig();
  window.kanoFarDetail.disable();
  webgl.render(scene, camera);
  assert.equal(seen[0].get(nodes.farPerson), true);
  window.kanoFarDetail.enable();
  const other = new THREE.Scene();
  const stray = figure('passengerMan', -100); other.add(stray);
  webgl.render(other, camera); // not the game's scene
  assert.equal(seen.length, 2);
  assert.equal(seen[1].get(nodes.farPerson), true, 'the game scene figures were not touched either');
  assert.equal(stray.visible, true);
});

test('the renderer installs it and the module never removes or moves anything', () => {
  assert.match(src('js/renderer3d.js'), /installFarDetail\(this\.renderer, \(\) => this\)/);
  const source = src('js/KanoFarDetail.js');
  assert.doesNotMatch(source, /\.remove\(|\.dispose\(|\.position\.(set|copy)|\.parent = /);
});
