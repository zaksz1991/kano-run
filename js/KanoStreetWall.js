/**
 * Street wall: taller buildings from your own models around the renderer's ring of low blocks, plus a baked
 * "dirt and shade" on every building so they read as solid volumes instead of flat pasted boxes.
 *
 *  - Companions (see KanoStreetWallLayout.mjs): a tall building in the middle of each gap between two low blocks on phones,
 *    a row behind the dense ring on desktop, and a skyline row on stronger devices. They replace the earlier left and right
 *    frontage modules, whose 40 m spacing left an 80 m hole on phones and drifted into the ring's blocks.
 *  - Shade: every building model gets a vertex colour baked once (darker and dustier near the ground, none on roofs,
 *    darker under eaves). It costs nothing per frame.
 * Nothing here changes game logic. Every building is one of your models; nothing is drawn until the model has loaded.
 */
import * as THREE from 'three';
import { Renderer3D } from './renderer3d.js';
import { wallPlan, companions, advanceZ, BUILDING_MIN_FACE } from './KanoStreetWallLayout.mjs';

const BUILDING_KEYS = ['building', 'buildingFlatQ', 'industrialBuilding', 'buildingFlatA', 'buildingFlatD', 'buildingFlatR'];
// Where the desktop-only landmarks (mosque, shopping mall) stand: [side, z within their 360 m period]
const LANDMARK_SPOTS = [[1, -95], [-1, -190], [-1, -300], [1, -40]];
const LANDMARK_PERIOD = 360;
const LANDMARK_CLEAR = 26;

/** Pure: the shade multiplier (0..1) for a vertex, from its height share and its normal's up component. */
export function shadeAt(heightShare, normalY) {
  if (normalY > 0.7) return 1;               // roofs and ledges see the sky
  if (normalY < -0.7) return 0.55;           // eaves and awning undersides
  const t = Math.min(1, Math.max(0, heightShare / 0.3));
  return 0.58 + 0.42 * (t * t * (3 - 2 * t)); // ground-floor walls are dustier and darker, fading out by the first storey
}

const _box = new THREE.Box3();
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();

/** Adds the baked shade to a cached building model once. Returns the number of vertices shaded. */
export function bakeBuildingShade(model) {
  if (!model || model.userData.kanoShadeBaked) return 0;
  model.userData.kanoShadeBaked = true;
  model.updateMatrixWorld(true);
  _box.setFromObject(model);
  const base = _box.min.y;
  const height = Math.max(0.001, _box.max.y - _box.min.y);
  let shaded = 0;
  model.traverse((mesh) => {
    const geometry = mesh.geometry;
    if (!mesh.isMesh || !geometry?.attributes?.position || geometry.attributes.color) return;
    const position = geometry.attributes.position;
    const normal = geometry.attributes.normal;
    const color = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i += 1) {
      _v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      const share = (_v.y - base) / height;
      const up = normal ? _n.fromBufferAttribute(normal, i).transformDirection(mesh.matrixWorld).y : 0;
      const s = shadeAt(share, up);
      // a little warmer than grey: red dust, not soot
      color[i * 3] = Math.min(1, s * 1.04);
      color[i * 3 + 1] = s;
      color[i * 3 + 2] = s * 0.94;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (material) { material.vertexColors = true; material.needsUpdate = true; }
    }
    shaded += position.count;
  });
  return shaded;
}

function bakeAll(renderer) {
  let total = 0;
  const cache = renderer.models?.cache;
  if (!cache) return 0;
  for (const key of BUILDING_KEYS) total += bakeBuildingShade(cache.get(key));
  if (total) {
    // Buildings the renderer placed before the shade existed: switch their materials over too.
    renderer.world.traverse((object) => {
      if (!object.isMesh || !object.geometry?.attributes?.color) return;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (material && !material.vertexColors) { material.vertexColors = true; material.needsUpdate = true; }
      }
    });
  }
  return total;
}

function place(renderer, root, spec) {
  const model = renderer.models.getInstance(spec.industrial ? 'industrialBuilding' : 'building');
  if (!model) return null;
  model.scale.set(spec.scale, spec.scale * spec.tall, spec.scale);
  model.rotation.y = spec.side > 0 ? -Math.PI / 2 : Math.PI / 2;
  model.position.set(0, 0, 0);
  model.updateMatrixWorld(true);
  _box.setFromObject(model);
  const nearest = spec.side > 0 ? _box.min.x : -_box.max.x;       // distance of the nearest wall from the road centre
  model.position.x = spec.side * (spec.face - nearest);
  model.position.z = spec.z - (_box.min.z + _box.max.z) / 2;
  model.userData.kanoWallCompanion = spec.row;
  root.add(model);
  return { model, spec, z: spec.z, zOffset: model.position.z - spec.z };
}

function build(renderer) {
  const slots = (renderer.buildingSlots || []).map((slot, index) => ({ index, side: slot.side < 0 ? -1 : 1, z: slot.actor?.position?.z ?? slot.z }));
  const plan = wallPlan({ mobile: renderer.mobile, tier: renderer.mobileTier });
  const root = new THREE.Group();
  root.name = 'KANO_STREET_WALL';
  const items = [];
  for (const spec of companions({ slots, plan })) {
    const item = place(renderer, root, spec);
    if (item) items.push(item);
  }
  renderer.world.add(root);
  return { root, items, plan };
}

/**
 * The ring's nearest row stood at x = 9, so its front wall was at x = 5, on the footway (x 5.0 to 8.0).
 * Once a block's model is in, move it so its nearest wall is behind the pavement: rows end up 8.7 / 9.9 / 11.1 m from the centre.
 * (Done here rather than in the renderer because several modules install those models.)
 */
export function alignRingFaces(renderer) {
  const now = globalThis.performance?.now?.() ?? Date.now();
  if (now < (renderer.__kanoRingFaceNext || 0)) return 0;
  renderer.__kanoRingFaceNext = now + 400; // a few boxes twice a second, not every frame
  let moved = 0;
  for (const slot of renderer.buildingSlots || []) {
    const actor = slot.actor;
    if (!actor?.userData?.modelPath) continue;
    // Another module re-scales and re-seats each block once (kanoWorldFramingVersion); wait for it, then keep checking,
    // because later passes can change the block's size.
    actor.userData.kanoFaceSeen ||= now;
    if (actor.userData.kanoWorldFramingVersion !== 1 && now - actor.userData.kanoFaceSeen < 2500) continue;
    const side = slot.side < 0 ? -1 : 1;
    actor.updateMatrixWorld(true);
    _box.setFromObject(actor);
    if (!Number.isFinite(_box.min.x)) continue;
    const nearest = side > 0 ? _box.min.x : -_box.max.x;
    const row = Math.max(0, Math.min(2, Math.round((Math.abs(actor.userData.kanoFaceRowX ??= Math.abs(slot.x)) - 9) / 2.8)));
    const face = BUILDING_MIN_FACE + row * 1.2;
    if (nearest < face - 0.05) {
      const shift = side * (face - nearest);
      actor.position.x += shift;
      if (Number.isFinite(slot.x)) slot.x += shift; // later passes and the shop decor read slot.x
      moved += 1;
    }
  }
  return moved;
}

function update(renderer, state, dt) {
  const wall = renderer.__kanoStreetWall;
  if (!wall || !Array.isArray(wall.items)) return;
  const signed = Number.isFinite(state?.signedSpeed)
    ? state.signedSpeed
    : state?.reverse ? -Math.abs(Number(state?.speed) || 0) : Math.abs(Number(state?.speed) || 0);
  const scroll = signed * Math.max(0, Math.min(0.05, dt)) * 0.28;
  const loop = Number(renderer.buildingLoopDistance) || (renderer.mobile ? 155 : 231);
  const landmarkZ = !renderer.mobile ? renderer.__kanoLandmarks?.inner?.position?.z : undefined;
  const horizon = renderer.mobile ? 96 : 190;
  for (const item of wall.items) {
    item.z = advanceZ(item.z, scroll, loop);
    item.model.position.z = item.z + item.zOffset;
    let visible = Math.abs(item.z) <= horizon || item.z > 0;
    if (visible && landmarkZ !== undefined) {
      for (const [side, spotZ] of LANDMARK_SPOTS) {
        if (side !== item.spec.side) continue;
        for (let copy = -1; copy <= 1; copy += 1) {
          if (Math.abs(item.z - (spotZ + landmarkZ + copy * LANDMARK_PERIOD)) < LANDMARK_CLEAR) { visible = false; break; }
        }
        if (!visible) break;
      }
    }
    if (item.model.visible !== visible) item.model.visible = visible;
  }
  wall.root.visible = renderer.lifeScene === 'road' && !wall.disabled;
}

// The install guard has its own name: it used to be '__kanoStreetWall' on the prototype, so every renderer inherited a
// truthy "wall" before the real one was built and the first frame threw "wall.items is not iterable".
if (typeof window !== 'undefined' && Renderer3D?.prototype && !Renderer3D.prototype.__kanoStreetWallInstalled) {
  Object.defineProperty(Renderer3D.prototype, '__kanoStreetWallInstalled', { value: true, writable: true, configurable: true });
  const draw = Renderer3D.prototype.draw;
  if (typeof draw === 'function') {
    Renderer3D.prototype.draw = function drawWithStreetWall(state, dt, ...rest) {
      try {
        if (this.world && this.lifeScene === 'road' && this.models?.cache?.has('building')) {
          if (!this.__kanoShadeBaked) { this.__kanoShadeBaked = true; bakeAll(this); }
          if (!this.__kanoStreetWallBuilt && this.buildingSlots?.length) {
            this.__kanoStreetWallBuilt = true;
            this.__kanoStreetWall = build(this);
          }
        }
        if (this.world && this.lifeScene === 'road') alignRingFaces(this);
        if (this.__kanoStreetWall) update(this, state, Number(dt) || 0.016);
      } catch (error) {
        console.warn('[Kano Run] Street wall skipped safely.', error);
        this.__kanoStreetWall = null;
      }
      return draw.call(this, state, dt, ...rest);
    };
  }
  window.kanoStreetWall = {
    status() { const w = window.kanoRenderer?.__kanoStreetWall; return w ? { buildings: w.items.length, disabled: Boolean(w.disabled) } : null; },
    disable() { const w = window.kanoRenderer?.__kanoStreetWall; if (w) { w.disabled = true; w.root.visible = false; } },
    enable() { const w = window.kanoRenderer?.__kanoStreetWall; if (w) w.disabled = false; },
  };
}
