/**
 * Roadside vendors on the pavement: mai shai (tea) parasol stalls and fruit / pure-water tables, in the loud colours
 * of real Kano roadsides. Instanced (4 draw calls), scrolling at exactly the road's speed, no textures.
 */
import * as THREE from 'three';
import { Renderer3D } from './renderer3d.js';

const SIDE_X = 6.4; // on the pavement, in front of the shop row
const PERIOD = 46;
const CANOPY = [0xd8332a, 0xf2b700, 0x1d7fd1, 0xef7d1a, 0x2a9d5c, 0xe9e4d8];

function instanced(group, geometry, material, items, colors) {
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  const dummy = new THREE.Object3D();
  items.forEach((p, i) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.ry || 0, 0);
    dummy.scale.set(p.s || 1, p.s || 1, p.s || 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (colors) mesh.setColorAt(i, new THREE.Color(colors[i % colors.length]));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.userData.kanoVendorItems = items;
  group.add(mesh);
  return mesh;
}

/**
 * Where the market street's own row of stalls stands (evenly spaced, one stall tells all of them), or null.
 * Vendors move with the road at the same speed, so a vendor that is clear of this row stays clear until the ring
 * wraps; the check is repeated then.
 */
function marketRow() {
  try {
    const su = window.__KANO_LIFE_SCENE_UPGRADE__;
    const slots = su?.shopSlots;
    if (!slots?.length || !su.marketRoot?.visible) return null;
    const first = slots.find((slot) => slot.side === 1) || slots[0];
    const spacing = su.loopLength / (slots.length / 2);
    return Number.isFinite(first.z) && spacing > 0 ? { z0: first.z, spacing } : null;
  } catch (_) { return null; }
}

const CLASH_M = 3.4; // two stall models this close along the road (and about 1.5-2 m apart across it) overlap

/** True when a vendor stall at road position `z` would stand on top of one of the market street's stalls. */
export function vendorClashes(z, row, within = CLASH_M) {
  if (!row || !(row.spacing > 0)) return false;
  const m = (((z - row.z0) % row.spacing) + row.spacing) % row.spacing;
  return Math.min(m, row.spacing - m) < within;
}

/** Put aside the vendor stalls that would stand on top of a market-street stall. */
function setAsideClashing(k) {
  const row = marketRow();
  const dummy = new THREE.Object3D();
  let hidden = 0;
  k.inner.traverse((mesh) => {
    const items = mesh.userData?.kanoVendorItems;
    if (!mesh.isInstancedMesh || !items) return;
    items.forEach((p, i) => {
      const clash = vendorClashes(k.inner.position.z + p.z, row);
      dummy.position.set(p.x, clash ? -60 : p.y, p.z);
      dummy.rotation.set(0, p.ry || 0, 0);
      const sc = p.s || 1;
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (clash) hidden += 1;
    });
    mesh.instanceMatrix.needsUpdate = true;
  });
  k.hiddenClashing = hidden;
}

function build(renderer) {
  const mat = (color, rough = 0.9) => {
    const m = renderer.material ? renderer.material(color, rough) : new THREE.MeshStandardMaterial({ color, roughness: rough });
    m.userData = m.userData || {};
    m.userData.kanoNoShift = true;
    return m;
  };
  const root = new THREE.Group();
  root.name = 'KANO_ROADSIDE_VENDORS';
  const inner = new THREE.Group();
  inner.userData.period = PERIOD;
  root.add(inner);

  const stalls = [];
  const zs = [-9, -17, -33, -41, -58, -73, -88, -104, -121, -139, -157, -175, -192];
  zs.forEach((z, i) => {
    const near = i % 3 === 1;
    stalls.push({ x: SIDE_X + (near ? -0.5 : 0.5) + ((i * 37) % 10) / 20, y: 0.1, z: z + ((i * 53) % 7) / 3, s: 0.92 + ((i * 17) % 5) / 25, ry: (i * 1.3) % 6 });
  });
  // Your own market models (market_props.glb split into three stalls, meat stall in two) are the roadside stalls.
  // No hand-built stall geometry: stalls appear as each model loads.
  const KEYS = ['marketStallVeg', 'marketStallMeat1', 'marketStallFish', 'marketStallPots', 'marketStallMeat2', 'marketStallFood'];
  KEYS.forEach((key, kind) => {
    const thin = renderer.mobile ? 2 : 1; // half as many stalls on phones
    const mine = stalls.filter((_, i) => i % KEYS.length === kind).filter((_, i) => i % thin === 0);
    const place = () => {
      const inst = renderer.models?.getInstance?.(key);
      if (!inst) return false;
      inst.updateMatrixWorld(true);
      const merged = [];
      inst.traverse((o) => { if (o.isMesh) merged.push(o); });
      if (!merged.length) return false;
      const o = merged[0];
      const geometry = o.geometry.clone().applyMatrix4(o.matrixWorld);
      const material = Array.isArray(o.material) ? o.material[0] : o.material;
      material.userData = material.userData || {};
      material.userData.kanoNoShift = true;
      const mesh = instanced(inner, geometry, material, mine.map((p) => ({ x: p.x, y: 0, z: p.z, s: 1, ry: -Math.PI / 2 + ((p.ry % 0.5) - 0.25) })));
      mesh.name = 'KANO_STALL_' + key;
      return true;
    };
    if (!place()) renderer.models?.load?.(key).then(() => { if (!inner.getObjectByName('KANO_STALL_' + key)) place(); }).catch(() => {});
  });

  renderer.world.add(root);
  return { root, inner };
}

function update(renderer, state, dt) {
  const k = renderer.__kanoVendors;
  if (!k) return;
  const signed = Number.isFinite(state?.signedSpeed)
    ? state.signedSpeed
    : state?.reverse ? -Math.abs(Number(state?.speed) || 0) : Math.abs(Number(state?.speed) || 0);
  const scroll = signed * Math.max(0, Math.min(0.05, dt)) * 0.28;
  const before = k.inner.position.z;
  k.inner.position.z = (((k.inner.position.z + scroll) % PERIOD) + PERIOD) % PERIOD;
  // After each wrap of the ring (and now and then while the stalls are still loading) check the stalls against the market street's.
  if (k.inner.position.z < before - PERIOD / 2 || k.inner.position.z > before + PERIOD / 2 || !k.checkedAt) {
    k.checkedAt = 1;
    setAsideClashing(k);
  }
  const meshCount = k.inner.children.length;
  if (meshCount !== k.checkedMeshes) { k.checkedMeshes = meshCount; setAsideClashing(k); } // a stall model finished loading
  // The pavement stalls stand where the service road beside a flyover runs: hide them while a flyover is in range.
  const nearFlyover = (renderer.flyovers || []).some((f) => f?.position && Math.abs(f.position.z) < 200);
  k.root.visible = renderer.lifeScene === 'road' && !renderer.mobileLite && !nearFlyover;
}

if (typeof window !== 'undefined' && Renderer3D?.prototype && !Renderer3D.prototype.__kanoVendors) {
  Object.defineProperty(Renderer3D.prototype, '__kanoVendors', { value: true, writable: true, configurable: true });
  const draw = Renderer3D.prototype.draw;
  if (typeof draw === 'function') {
    Renderer3D.prototype.draw = function drawWithVendors(state, dt, ...rest) {
      try {
        if (!this.__kanoVendorsBuilt && this.world && this.lifeScene === 'road') {
          this.__kanoVendorsBuilt = true;
          this.__kanoVendors = build(this);
        }
        if (this.__kanoVendors) update(this, state, Number(dt) || 0.016);
      } catch (error) {
        console.warn('[Kano Life] Roadside vendors skipped safely.', error);
        this.__kanoVendors = null;
      }
      return draw.call(this, state, dt, ...rest);
    };
  }
}
