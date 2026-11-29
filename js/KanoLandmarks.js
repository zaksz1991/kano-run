/**
 * Roadside landmarks from the supplied models: a mosque and a shopping mall behind the shop rows, repeating along
 * the road at the road's own speed. Real GLBs only; nothing is drawn until a model has loaded.
 */
import * as THREE from 'three';
import { Renderer3D } from './renderer3d.js';

const PERIOD = 360;
// [key, side, x, z within one period, yaw toward the road]
const SPOTS = [
  ['mosque', 1, 27, -95],
  ['shoppingMall', -1, 38, -190],
  ['mosque', -1, 27, -300],
  ['shoppingMall', 1, 38, -40],
];

function build(renderer) {
  const root = new THREE.Group();
  root.name = 'KANO_LANDMARKS';
  const inner = new THREE.Group();
  root.add(inner);
  const keys = [...new Set(SPOTS.map((s) => s[0]))];
  const addSpots = (key) => {
    if (inner.userData['done_' + key]) return;
    if (!renderer.models?.getInstance?.(key)) return;
    inner.userData['done_' + key] = true;
    for (let copy = -1; copy <= 1; copy += 1) {
      for (const [k, side, x, z] of SPOTS) {
        if (k !== key) continue;
        const m = renderer.models.getInstance(key);
        if (!m) continue;
        m.position.set(side * x, 0, z + copy * PERIOD);
        m.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
        inner.add(m);
      }
    }
  };
  for (const key of keys) {
    addSpots(key);
    renderer.models?.load?.(key).then(() => addSpots(key)).catch(() => {});
  }
  renderer.world.add(root);
  return { root, inner };
}

function update(renderer, state, dt) {
  const k = renderer.__kanoLandmarks;
  if (!k) return;
  const signed = Number.isFinite(state?.signedSpeed)
    ? state.signedSpeed
    : state?.reverse ? -Math.abs(Number(state?.speed) || 0) : Math.abs(Number(state?.speed) || 0);
  const scroll = signed * Math.max(0, Math.min(0.05, dt)) * 0.28;
  k.inner.position.z = (((k.inner.position.z + scroll) % PERIOD) + PERIOD) % PERIOD;
  // 160k+ triangles on screen is already the limit for a Mali-G52, so landmarks are desktop-only.
  k.root.visible = renderer.lifeScene === 'road' && !renderer.mobile;
}

if (typeof window !== 'undefined' && Renderer3D?.prototype && !Renderer3D.prototype.__kanoLandmarks) {
  Object.defineProperty(Renderer3D.prototype, '__kanoLandmarks', { value: true, writable: true, configurable: true });
  const draw = Renderer3D.prototype.draw;
  if (typeof draw === 'function') {
    Renderer3D.prototype.draw = function drawWithLandmarks(state, dt, ...rest) {
      try {
        if (!this.__kanoLandmarksBuilt && this.world && this.lifeScene === 'road') {
          this.__kanoLandmarksBuilt = true;
          this.__kanoLandmarks = build(this);
        }
        if (this.__kanoLandmarks) update(this, state, Number(dt) || 0.016);
      } catch (error) {
        console.warn('[Kano Life] Landmarks skipped safely.', error);
        this.__kanoLandmarks = null;
      }
      return draw.call(this, state, dt, ...rest);
    };
  }
}
