/**
 * Roadside livestock from the project's own goat and cow GLBs: goats grazing on the shoulder and a cow or two
 * resting by the kerb. They scroll with the road like the other roadside life and wander slowly.
 * Nothing is drawn until the GLBs are loaded (no stand-in shapes).
 */
import * as THREE from 'three';
import { KanoSceneUpgrade } from './KanoSceneUpgrade.js';

const PATCH_TAG = Symbol.for('kano.life.livestock.v1');
const states = new WeakMap();
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function spawn(system, state) {
  if (state.spawned || state.requested) return;
  const models = system.renderer?.models;
  if (!models?.load) return;
  state.requested = true;
  const mobile = Boolean(system.renderer.mobile);
  const plan = [
    ['goat', mobile ? 2 : 5],
    ['cow', mobile ? 1 : 2],
    ['chicken', mobile ? 2 : 6],
  ];
  Promise.all(plan.map(([key]) => models.load(key).catch(() => null))).then(() => {
    if (state.disposed) return;
    let n = 0;
    for (const [key, count] of plan) {
      for (let i = 0; i < count; i += 1) {
        const model = models.getInstance(key);
        if (!model) break;
        const root = new THREE.Group();
        root.name = `KANO_LIVESTOCK_${key.toUpperCase()}`;
        root.add(model);
        const side = n % 2 ? 1 : -1;
        const cow = key === 'cow';
        const herdZ = -45 - Math.floor(n / 2) * 52;
        root.position.set(side * (cow ? rand(8.0, 8.8) : rand(7.2, 8.4)), 0.01, herdZ - rand(0, 14) - (key === 'chicken' ? 18 : 0));
        const heading = rand(0, Math.PI * 2);
        root.rotation.y = heading;
        root.scale.setScalar(cow ? rand(0.95, 1.05) : rand(0.9, 1.15));
        state.group.add(root);
        state.animals.push({ root, model, side, cow, heading, phase: rand(0, 6), speed: cow ? rand(0.02, 0.07) : rand(0.05, 0.22) });
        n += 1;
      }
    }
    state.spawned = true;
  });
}

function recycle(a, minZ, maxZ) {
  a.root.position.z = -rand(minZ, maxZ);
  a.root.position.x = a.side * (a.cow ? rand(8.0, 8.8) : rand(7.2, 8.4));
}

function update(system, dt, snap) {
  const renderer = system?.renderer;
  if (!renderer?.world || renderer.disposed) return;
  let state = states.get(system);
  if (!state) {
    const group = new THREE.Group();
    group.name = 'KANO_LIVESTOCK';
    renderer.world.add(group);
    state = { group, animals: [], spawned: false, requested: false, disposed: false };
    states.set(system, state);
  }
  spawn(system, state);
  const visible = !renderer.lifeScene || renderer.lifeScene === 'road';
  state.group.visible = visible;
  if (!visible || !state.animals.length) return;
  const delta = clamp(dt, 0, 0.05);
  const signed = Number.isFinite(snap?.signedSpeed) ? snap.signedSpeed
    : snap?.reverse ? -Math.abs(Number(snap?.speed) || 0) : Math.abs(Number(snap?.speed) || 0);
  const scroll = signed * delta * 0.28;
  for (const a of state.animals) {
    const r = a.root;
    r.position.z += scroll;
    a.phase += delta;
    const grazing = Math.sin(a.phase * 0.35 + a.side) > 0.15;
    if (grazing) {
      r.position.x += Math.sin(a.heading) * a.speed * delta;
      r.position.z += Math.cos(a.heading) * a.speed * delta;
      a.model.position.y = Math.abs(Math.sin(a.phase * 5)) * (a.cow ? 0.012 : 0.02);
      a.model.rotation.z = Math.sin(a.phase * 5) * 0.025;
      a.model.rotation.x = 0;
    } else {
      // head down, grazing
      a.model.position.y = 0;
      a.model.rotation.z = 0;
      a.model.rotation.x = 0.05 + Math.sin(a.phase * 1.3) * 0.02;
      if (Math.random() < 0.006) a.heading = rand(0, Math.PI * 2);
    }
    r.rotation.y = a.heading;
    if (Math.abs(r.position.x) < 6.9) { r.position.x = a.side * 7.2; a.heading = a.side < 0 ? -Math.PI / 2 + 0.8 : Math.PI / 2 - 0.8; }
    if (Math.abs(r.position.x) > 10.2) { r.position.x = a.side * 8.6; a.heading = a.side < 0 ? Math.PI / 2 : -Math.PI / 2; }
    if (r.position.z > 12) recycle(a, 120, 190);
    else if (r.position.z < -200) r.position.z = 12;
  }
}

if (KanoSceneUpgrade?.prototype && !KanoSceneUpgrade.prototype[PATCH_TAG]) {
  Object.defineProperty(KanoSceneUpgrade.prototype, PATCH_TAG, { value: true });
  const originalUpdate = KanoSceneUpgrade.prototype.update;
  if (typeof originalUpdate === 'function') {
    KanoSceneUpgrade.prototype.update = function updateWithLivestock(dt, state, ...args) {
      const result = originalUpdate.call(this, dt, state, ...args);
      try { update(this, dt, state); } catch (_) { /* optional scenery */ }
      return result;
    };
  }
  const originalDispose = KanoSceneUpgrade.prototype.dispose;
  if (typeof originalDispose === 'function') {
    KanoSceneUpgrade.prototype.dispose = function disposeLivestock(...args) {
      const state = states.get(this);
      if (state) { state.disposed = true; state.group.parent?.remove(state.group); states.delete(this); }
      return originalDispose.apply(this, args);
    };
  }
}
