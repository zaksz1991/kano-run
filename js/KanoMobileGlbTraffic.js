/**
 * Your own GLB vehicles for ALL background traffic on phones.
 * Phones used a generated "lite" box vehicle for most traffic. Here each of your vehicle GLBs (keke, car, taxi, suv,
 * truck, bus, motorcycle, police, ambulance, KAROTA) is baked ONCE into a single vertex-coloured geometry and the
 * existing one-draw-call-per-type InstancedMesh batches render that instead. Same draw count as before, real shapes.
 */
import { yellowize } from './KanoYellowKeke.js';
import * as THREE from 'three';

const TYPES = ['keke', 'car', 'taxi', 'suv', 'truck', 'bus', 'motorcycle', 'police', 'ambulance', 'karota'];
const MAX_TRIS = 16000;                       // bake-time guard for phones
const baked = new Map();                       // type -> BufferGeometry
const requested = new Set();
// The renderer reads this: until a type is 'ready' (or has 'failed' for good) it draws nothing for that type
// instead of the generated stand-in vehicle.
const bakeState = (typeof window !== 'undefined') ? (window.__kanoGlbBakeState = window.__kanoGlbBakeState || { ready: new Set(), failed: new Set() }) : { ready: new Set(), failed: new Set() };
const tmp = new THREE.Color();

function averageMapColor(map) {
  try {
    const img = map?.image;
    if (!img || !(img.width > 0)) return null;
    const c = document.createElement('canvas');
    c.width = 8; c.height = 8;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, 8, 8);
    const d = ctx.getImageData(0, 0, 8, 8).data;
    let r = 0; let g = 0; let b = 0; let n = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 8) continue; r += d[i]; g += d[i + 1]; b += d[i + 2]; n += 1; }
    if (!n) return null;
    return new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace);
  } catch (_) { return null; }
}

function mapSampler(map) {
  try {
    const img = map?.image;
    if (!img || !(img.width > 0)) return null;
    const S = 256;
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, S, S);
    const d = ctx.getImageData(0, 0, S, S).data;
    const flip = map.flipY !== false;
    return (u, v) => {
      const x = Math.min(S - 1, Math.max(0, Math.floor((u - Math.floor(u)) * S)));
      const y = Math.min(S - 1, Math.max(0, Math.floor((flip ? 1 - (v - Math.floor(v)) : v - Math.floor(v)) * S)));
      const k = (y * S + x) * 4;
      return tmp.setRGB(d[k] / 255, d[k + 1] / 255, d[k + 2] / 255, THREE.SRGBColorSpace);
    };
  } catch (_) { return null; }
}

function bake(model, perVertex) {
  model.updateMatrixWorld(true);
  model.updateMatrixWorld(true);
  const positions = []; const normals = []; const colors = [];
  let tris = 0;
  model.traverse((o) => {
    if (!o.isMesh || !o.geometry || o.isSkinnedMesh) return;
    const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const mat = mats[0];
    const base = mat?.color ? mat.color.clone() : new THREE.Color(0x888888);
    const avg = mat?.map ? averageMapColor(mat.map) : null;
    if (avg) base.multiply(avg);
    const p = geo.getAttribute('position'); const n = geo.getAttribute('normal');
    const uv = geo.getAttribute('uv');
    const sample = perVertex && uv && mat?.map ? mapSampler(mat.map) : null;
    for (let i = 0; i < p.count; i += 1) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
      normals.push(n.getX(i), n.getY(i), n.getZ(i));
      if (sample) { const c = sample(uv.getX(i), uv.getY(i)); colors.push(c.r, c.g, c.b); } else colors.push(base.r, base.g, base.b);
    }
    tris += p.count / 3;
    geo.dispose();
  });
  if (!positions.length || tris > MAX_TRIS * 3) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

// Phones bake one model per vehicle type, so vary it per session: a different truck / bus each play.
const VARIANTS = { truck: ['truck', 'truckTanker', 'truckBox'], bus: ['busB', 'busC'] };
function pickVariants() {
  const w = window;
  if (w.__KANO_VEHICLE_MODEL_KEY) return;
  w.__KANO_VEHICLE_MODEL_KEY = {};
  for (const [t, list] of Object.entries(VARIANTS)) w.__KANO_VEHICLE_MODEL_KEY[t] = list[Math.floor(Math.random() * list.length)];
}

function ensure(R) {
  pickVariants();
  for (const type of TYPES) {
    if (baked.has(type) || requested.has(type)) continue;
    const key = (window.__KANO_VEHICLE_MODEL_KEY && window.__KANO_VEHICLE_MODEL_KEY[type]) || type;
    requested.add(type);
    R.models.load(key).then(() => {
      const m = R.models.getInstance(key);
      if (!m) { bakeState.failed.add(type); return; }
      if (type === 'keke') yellowize(m);
      const g = bake(m, type === 'keke' || type === 'bus' || type === 'truck' || type === 'motorcycle');
      if (g) { baked.set(type, g); bakeState.ready.add(type); } else bakeState.failed.add(type);
    }).catch(() => { requested.delete(type); bakeState.failed.add(type); });
  }
}

function swapBatches(R) {
  for (const [type, batch] of R._mobileTrafficBatches || []) {
    const g = baked.get(type);
    if (!g || !batch?.mesh || batch.mesh.geometry === g) continue;
    batch.mesh.geometry = g;
    batch.mesh.userData.kanoGlbBaked = true;
  }
}

if (typeof window !== 'undefined' && !window.__kanoMobileGlbTraffic) {
  window.__kanoMobileGlbTraffic = true;
  const patch = () => {
    const R = window.kanoRenderer;
    const proto = R && Object.getPrototypeOf(R);
    if (!proto || proto.__kanoGlbBatchPatched || typeof proto.getMobileTrafficBatch !== 'function') return false;
    proto.__kanoGlbBatchPatched = true;
    const original = proto.getMobileTrafficBatch;
    proto.getMobileTrafficBatch = function glbBatch(type, count) {
      const batch = original.call(this, type, count);
      const g = baked.get(type);
      if (g && batch?.mesh && batch.mesh.geometry !== g) {
        batch.mesh.geometry = g;
        batch.mesh.userData.kanoGlbBaked = true;
      }
      return batch;
    };
    return true;
  };
  setInterval(() => {
    try {
      const R = window.kanoRenderer;
      if (!R || !R.mobile || !R.models || document.hidden) return;
      patch();
      ensure(R);
      swapBatches(R);
    } catch (_) { /* optional */ }
  }, 1500);
}
