import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// A weak phone: two cores, little memory, no GPU name, Standard sharpness (no saved choice).
const phone = { hardwareConcurrency: 2, deviceMemory: 2 };
Object.defineProperty(globalThis, 'navigator', { value: phone, configurable: true });
globalThis.window = globalThis;
globalThis.devicePixelRatio = 2.5;
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

const { KanoAdaptiveQuality } = await import('../js/KanoAdaptiveQuality.js');

function fakeRenderer(extra = {}) {
  const calls = [];
  return {
    calls,
    renderer: { getPixelRatio: () => 1.25, setPixelRatio: (v) => calls.push(v) },
    resize() {},
    camera: { position: new THREE.Vector3(0, 3, 0), getWorldPosition(v) { return v.copy(this.position); } },
    buildingSlots: [], roadProps: [], pedestrians: [], zoneActors: new Map(),
    lifeScene: 'road', world: { visible: true },
    ...extra,
  };
}
function actorAt(z, extra = {}) {
  const a = new THREE.Object3D();
  a.position.set(0, 0, z);
  a.updateMatrixWorld(true);
  Object.assign(a.userData, extra);
  return a;
}
// Feed n evenly spaced frames of the given length and return the clock after them.
function frames(q, t, count, ms, state = 'PLAY') {
  for (let i = 0; i < count; i += 1) { t += ms; q.update(t, '3D', state); }
  return t;
}

test('only a low-tier phone on Standard sharpness may go below one pixel per CSS pixel', () => {
  const low = new KanoAdaptiveQuality({ renderer: fakeRenderer(), mobile: true });
  assert.equal(low.mobileTier, 'low');
  assert.equal(low.emergencyResolutionAllowed, true);
  assert.equal(low.emergencyResolutionFloor, 0.82);
  assert.ok(Math.min(...low.levels) < 1, 'the ladder has an emergency step');
  assert.equal(low.getDiagnostics().emergencyResolution, true);

  store.set('kano-life-render-sharpness-v1', 'sharp');
  const sharp = new KanoAdaptiveQuality({ renderer: fakeRenderer(), mobile: true });
  assert.equal(sharp.emergencyResolutionAllowed, false, 'Sharp or Max means never blur the game');
  assert.ok(Math.min(...sharp.levels) >= 1);
  store.delete('kano-life-render-sharpness-v1');

  const desktop = new KanoAdaptiveQuality({ renderer: fakeRenderer(), mobile: false });
  assert.equal(desktop.emergencyResolutionAllowed, false);
  assert.equal(desktop.emergencyResolutionFloor, null);
});

test('a hidden tab and the stall after it never look like a slow phone', () => {
  const q = new KanoAdaptiveQuality({ renderer: fakeRenderer(), mobile: true });
  let t = frames(q, 1000, 80, 16.7);                     // steady play first
  const level = q.levelIndex;
  Object.defineProperty(globalThis, 'document', { value: { hidden: true }, configurable: true });
  t = frames(q, t, 10, 16.7);
  Object.defineProperty(globalThis, 'document', { value: { hidden: false }, configurable: true });
  t += 45_000;                                           // the tab was away for 45 s
  t = frames(q, t, 90, 16.7);
  assert.equal(q.levelIndex, level, 'quality level unchanged after coming back');
  assert.ok(q.lastFps > 55, `measured ${q.lastFps} fps from the real frames only`);
  delete globalThis.document;
});

test('one long frame is ignored, but a phone that keeps producing them is measured as slow', () => {
  const q = new KanoAdaptiveQuality({ renderer: fakeRenderer(), mobile: true });
  let t = frames(q, 1000, 70, 16.7);
  t += 900; q.update(t, '3D', 'PLAY');                    // a single hitch (garbage collection, model load)
  t = frames(q, t, 70, 16.7);
  assert.equal(q.levelIndex, q.levels.findIndex((r) => r <= Math.min(q.baseRatio, q.plan.startupRatio) + 0.01));

  const slow = new KanoAdaptiveQuality({ renderer: fakeRenderer(), mobile: true });
  const start = slow.levelIndex;
  t = frames(slow, 1000, 14, 300);                        // 3 fps all the time
  assert.ok(slow.lastFps < 5);
  assert.ok(slow.levelIndex > start, 'a really slow phone still steps down');
});

test('changing game state starts a new sample and is never measured', () => {
  const q = new KanoAdaptiveQuality({ renderer: fakeRenderer(), mobile: true });
  const start = q.levelIndex;
  let t = frames(q, 1000, 30, 16.7);
  t = frames(q, t, 200, 100, 'PAUSED');                   // 10 fps while paused
  assert.equal(q.levelIndex, start, 'the pause did not lower quality');
  const d = q.getDiagnostics();
  assert.equal(typeof d.frameTimeMs, 'number');
  assert.match(d.qualityProfile, /^(full|reduced)-resolution$|^emergency-resolution$/);
});

test('distance culling uses hysteresis, so an actor at the edge does not flicker', () => {
  const r = fakeRenderer();
  const building = actorAt(-100);
  r.buildingSlots = [{ actor: building }];
  const q = new KanoAdaptiveQuality({ renderer: r, mobile: true });
  q.setActorLodVisibility(building, 100, 0);
  assert.equal(building.visible, true);
  building.position.z = -103; building.updateMatrixWorld(true);
  q.setActorLodVisibility(building, 100, 0);
  assert.equal(building.visible, false, 'hidden once past the limit');
  building.position.z = -97; building.updateMatrixWorld(true);
  q.setActorLodVisibility(building, 100, 0);
  assert.equal(building.visible, false, 'still hidden 3 m inside the limit');
  building.position.z = -90; building.updateMatrixWorld(true);
  q.setActorLodVisibility(building, 100, 0);
  assert.equal(building.visible, true, 'back once clearly inside');
});

test('actors that left the scene are released instead of being kept alive', () => {
  const r = fakeRenderer();
  const kept = actorAt(-20), gone = actorAt(-30);
  r.buildingSlots = [{ actor: kept }, { actor: gone }];
  const q = new KanoAdaptiveQuality({ renderer: r, mobile: true });
  q.applySceneLod(true);
  assert.ok(q.visibilityRecords.has(gone) && q.visibilityRecords.has(kept));
  r.buildingSlots = [{ actor: kept }];
  q.applySceneLod(true);
  assert.ok(!q.visibilityRecords.has(gone), 'the removed actor is no longer referenced');
  assert.ok(!q.lodVisibilityStates.has(gone));
  assert.ok(q.visibilityRecords.has(kept));
});

test('waiting passengers lose only their draw visibility, and only a model this controller hid comes back', () => {
  const r = fakeRenderer();
  const person = actorAt(-150, { modelManagerInstance: true, modelPath: '/assets/models/passenger.glb' });
  const zone = new THREE.Object3D();
  zone.userData.waitingActors = [person];
  zone.userData.zoneType = 'pickup';
  r.zoneActors.set('z1', zone);
  const q = new KanoAdaptiveQuality({ renderer: r, mobile: true });
  q.currentLodDistance = 118;                              // a phone that has stepped down once or twice
  q.applySceneLod(true);
  assert.equal(person.visible, false, 'far waiting passenger is not drawn');
  assert.deepEqual(zone.userData.waitingActors, [person], 'the pickup zone still owns its passenger');
  person.position.z = -20; person.updateMatrixWorld(true);
  q.applySceneLod(true);
  assert.equal(person.visible, true, 'drawn again when the keke arrives');

  // somebody else hides the passenger (boarding): LOD must not show it again
  person.visible = false;
  q.applySceneLod(true);
  assert.equal(person.visible, false);
  assert.equal(q.hiddenWaiting.size, 0);
});

test('deep phone steps cull people earlier than normal steps', () => {
  const r = fakeRenderer();
  const walker = actorAt(-70, { kanoAmbientCrowd: true });
  r.pedestrians = [{ actor: walker, kanoAmbientCrowd: true }];
  const q = new KanoAdaptiveQuality({ renderer: r, mobile: true });
  q.currentLodDistance = 140;                              // normal step: people to 122 m
  q.applySceneLod(true);
  assert.equal(walker.visible, true);
  q.currentLodDistance = 75;                               // deep step: floor 42, so 57 m
  q.applySceneLod(true);
  assert.equal(walker.visible, false);
});

test('dispose restores everything it hid and drops its references', () => {
  const r = fakeRenderer();
  const building = actorAt(-300);
  const person = actorAt(-300, { modelManagerInstance: true });
  const zone = new THREE.Object3D(); zone.userData.waitingActors = [person]; r.zoneActors.set('z', zone);
  r.buildingSlots = [{ actor: building }];
  const q = new KanoAdaptiveQuality({ renderer: r, mobile: true });
  q.currentLodDistance = 118;
  q.applySceneLod(true);
  assert.equal(building.visible, false);
  assert.equal(person.visible, false);
  q.dispose();
  assert.equal(building.visible, true);
  assert.equal(person.visible, true);
  assert.equal(q.hiddenWaiting.size, 0);
  assert.equal(q.visibilityRecords.size, 0);
});

test('a level reached while the canvas may not be resized still gets its resolution later', () => {
  const r = fakeRenderer();
  const q = new KanoAdaptiveQuality({ renderer: r, mobile: true });
  const target = q.levels.length - 1;
  q.levelIndex = target;                                  // reached through quick LOD steps, canvas not resized yet
  q.currentRatio = q.levels[0];
  q.lastChangeAt = 0; q.lastRatioChangeAt = 0;
  let t = frames(q, 1000, 70, 16.7);
  assert.ok(Math.abs(q.currentRatio - q.levels[target]) < 0.01, `ratio ${q.currentRatio} follows the level (${q.levels[target]})`);
  assert.ok(r.calls.includes(q.levels[target]), 'the renderer was asked for it');
});
