/**
 * KANO LIFE — driveable KWANKWASIYYA flyover.
 *
 * Additive renderer adapter. The existing road simulation remains authoritative;
 * this module supplies a raised road surface with approach ramps and keeps the
 * rendered keke, traffic, roadside zones and camera on that surface. It does not
 * modify game.js, renderer3d.js, GLB assets, scoring, or saved data.
 */
import * as THREE from 'three';
import { Renderer3D } from './renderer3d.js';
import { KANO_FLYOVER_SITES } from './KanoFlyoverRoundaboutUpgrade.js';
import {
  KANO_FLYOVER_DECK_HEIGHT,
  KANO_FLYOVER_DECK_HALF_LENGTH,
  KANO_FLYOVER_RAMP_END,
  kanoFlyoverHeightAt,
  kanoSignedRoadScroll,
  kanoWrapFlyoverZ,
} from './KanoFlyoverDriveabilityRules.mjs';

const PATCH = Symbol.for('kano.life.flyoverDriveability.v1');
const RAMP_RUN = KANO_FLYOVER_RAMP_END - KANO_FLYOVER_DECK_HALF_LENGTH;
const RAMP_LENGTH = Math.hypot(RAMP_RUN, KANO_FLYOVER_DECK_HEIGHT);
const RAMP_ANGLE = Math.atan2(KANO_FLYOVER_DECK_HEIGHT, RAMP_RUN);
const AUDIT = {
  installed: false,
  version: 1,
  deckHeight: KANO_FLYOVER_DECK_HEIGHT,
  rampEndZ: KANO_FLYOVER_RAMP_END,
  flyoverSurfaceCount: 0,
  elevatedRenderFrames: 0,
  lastRenderedHeight: 0,
  lastActiveFlyoverIndex: null,
  hiddenCrossDeckBarriers: 0,
  roundaboutRoutesDriveable: false,
  browserVisualTest: 'not verified',
};

function getSurfaceHeight(flyover) {
  if (flyover?.userData?.proceduralFlyover) return KANO_FLYOVER_DECK_HEIGHT;
  const cached = Number(flyover?.userData?.kanoFlyoverDeckHeight);
  if (Number.isFinite(cached) && cached >= 2.5 && cached <= 5.2) return cached;
  let height = KANO_FLYOVER_DECK_HEIGHT;
  try {
    flyover?.updateMatrixWorld?.(true);
    const bounds = new THREE.Box3().setFromObject(flyover);
    const size = bounds.getSize(new THREE.Vector3());
    if (Number.isFinite(size.y) && size.y > 1) {
      // The current model catalogue normalizes flyovers to 5.8 m. Their deck
      // is typically near 80% of the full bound; clamp to the procedural deck.
      height = THREE.MathUtils.clamp(bounds.min.y + size.y * 0.8, 3.1, 4.9);
    }
  } catch {
    height = KANO_FLYOVER_DECK_HEIGHT;
  }
  if (flyover?.userData) flyover.userData.kanoFlyoverDeckHeight = height;
  return height;
}

function hideCrossDeckBarriers(flyover, deckHeight) {
  if (!flyover?.traverse || flyover.userData?.kanoDriveabilityBarrierScanComplete) return;
  let hidden = 0;
  try {
    flyover.updateMatrixWorld(true);
    flyover.traverse((object) => {
      if (!object?.isMesh || object.userData?.kanoDriveabilityBarrierHidden) return;
      const name = String(object.name || '');
      const bounds = new THREE.Box3().setFromObject(object);
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const proceduralFrontBackStripes = name.startsWith('KANO_FLYOVER_STRIPES_');
      const crosswiseBarrier = size.x > 7.5
        && size.z < 0.62
        && size.y > 0.08
        && size.y < 0.95
        && center.y >= deckHeight - 0.45
        && center.y <= deckHeight + 1.15;
      if (proceduralFrontBackStripes || crosswiseBarrier) {
        object.visible = false;
        object.userData.kanoDriveabilityBarrierHidden = true;
        hidden += 1;
      }
    });
    flyover.userData.kanoDriveabilityBarrierScanComplete = true;
    flyover.userData.kanoDriveabilityHiddenBarriers = hidden;
    AUDIT.hiddenCrossDeckBarriers += hidden;
  } catch (error) {
    console.warn('[Kano Life] Flyover barrier scan skipped safely.', error);
  }
}

function addRoadMarkings(renderer, parent, deckHeight) {
  const count = Math.floor(((KANO_FLYOVER_RAMP_END - 1) * 2) / 3.75) + 1;
  const geometry = new THREE.BoxGeometry(0.13, 0.026, 1.15);
  const material = new THREE.MeshBasicMaterial({ color: 0xf6cd4b, toneMapped: false });
  const marks = new THREE.InstancedMesh(geometry, material, count);
  marks.name = 'KANO_FLYOVER_DRIVING_LANE_DASHES';
  marks.userData.kanoFlyoverRoadMarkings = true;
  marks.frustumCulled = false;
  const transform = new THREE.Object3D();
  let index = 0;
  for (let z = KANO_FLYOVER_RAMP_END - 1; z >= -KANO_FLYOVER_RAMP_END + 1; z -= 3.75) {
    transform.position.set(0, kanoFlyoverHeightAt(z, deckHeight) + 0.105, z);
    transform.rotation.set(0, 0, 0);
    transform.scale.set(1, 1, 1);
    transform.updateMatrix();
    marks.setMatrixAt(index, transform.matrix);
    index += 1;
  }
  marks.count = index;
  marks.instanceMatrix.needsUpdate = true;
  parent.add(marks);
}

function addSideBarriers(renderer, parent, deckHeight) {
  // z=33 down to -33 at 3.1-unit spacing produces 22 rows.
  const countPerSide = Math.floor(((KANO_FLYOVER_RAMP_END - 1) * 2) / 3.1) + 1;
  const geometry = new THREE.BoxGeometry(0.18, 0.48, 0.86);
  const material = renderer.material
    ? renderer.material(0xffffff, 0.84)
    : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84 });
  const rails = new THREE.InstancedMesh(geometry, material, countPerSide * 2);
  rails.name = 'KANO_FLYOVER_RED_WHITE_SIDE_PARAPETS';
  rails.userData.kanoFlyoverSideParapets = true;
  rails.frustumCulled = false;
  const transform = new THREE.Object3D();
  const color = new THREE.Color();
  let instance = 0;
  for (let z = KANO_FLYOVER_RAMP_END - 1; z >= -KANO_FLYOVER_RAMP_END + 1; z -= 3.1) {
    for (const side of [-1, 1]) {
      transform.position.set(side * 4.45, kanoFlyoverHeightAt(z, deckHeight) + 0.26, z);
      transform.rotation.set(0, 0, 0);
      transform.scale.set(1, 1, 1);
      transform.updateMatrix();
      rails.setMatrixAt(instance, transform.matrix);
      color.setHex(instance % 2 === 0 ? 0xc63b37 : 0xf6f0df);
      rails.setColorAt(instance, color);
      instance += 1;
    }
  }
  rails.count = instance;
  rails.instanceMatrix.needsUpdate = true;
  if (rails.instanceColor) rails.instanceColor.needsUpdate = true;
  parent.add(rails);
}

function addRampMesh(renderer, parent, deckHeight, direction) {
  const roadMaterial = renderer.material
    ? renderer.material(0x131416, 0.94)
    : new THREE.MeshStandardMaterial({ color: 0x131416, roughness: 0.94 });
  const ramp = new THREE.Mesh(
    new THREE.BoxGeometry(10.8, 0.14, RAMP_LENGTH),
    roadMaterial,
  );
  ramp.name = direction > 0 ? 'KWANKWASIYYA_FLYOVER_ENTRY_RAMP' : 'KWANKWASIYYA_FLYOVER_EXIT_RAMP';
  ramp.userData.kanoFlyoverDriveSurface = true;
  ramp.position.set(0, deckHeight / 2, direction * (KANO_FLYOVER_DECK_HALF_LENGTH + RAMP_RUN / 2));
  ramp.rotation.x = direction > 0 ? RAMP_ANGLE : -RAMP_ANGLE;
  ramp.receiveShadow = false;
  ramp.castShadow = false;
  parent.add(ramp);
}

function createApproachGroup(renderer, flyover, index) {
  const deckHeight = getSurfaceHeight(flyover);
  const group = new THREE.Group();
  group.name = `KWANKWASIYYA_DRIVABLE_APPROACH_${index + 1}`;
  group.userData.kanoFlyoverDriveSurface = true;
  group.userData.flyoverIndex = index;
  group.userData.deckHeight = deckHeight;
  // Build all vertices at the procedural fallback height. A vertical-only
  // group scale then aligns the complete ramp profile with a promoted GLB deck.
  addRampMesh(renderer, group, KANO_FLYOVER_DECK_HEIGHT, 1);
  addRampMesh(renderer, group, KANO_FLYOVER_DECK_HEIGHT, -1);
  addSideBarriers(renderer, group, KANO_FLYOVER_DECK_HEIGHT);
  addRoadMarkings(renderer, group, KANO_FLYOVER_DECK_HEIGHT);

  // Short side rails on the existing transverse deck replace its old front/back
  // parapets as the edge protection for the driver's direction of travel.
  for (const x of [-4.45, 4.45]) {
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.54, KANO_FLYOVER_DECK_HALF_LENGTH * 2),
      renderer.material ? renderer.material(0xdddcd5, 0.72) : new THREE.MeshStandardMaterial({ color: 0xdddcd5 }),
    );
    rail.name = 'KWANKWASIYYA_FLYOVER_DECK_SIDE_RAIL';
    rail.position.set(x, KANO_FLYOVER_DECK_HEIGHT + 0.26, 0);
    rail.userData.kanoFlyoverDriveSurface = true;
    group.add(rail);
  }

  group.scale.y = deckHeight / KANO_FLYOVER_DECK_HEIGHT;
  group.position.set(flyover.position.x, 0, flyover.position.z);
  group.visible = flyover.visible !== false;
  renderer.world.add(group);
  return { index, group, flyover, deckHeight, sourceHeight: deckHeight };
}


// ---------------------------------------------------------------------------
// The player's own flyover GLB (world/roads/kano_urban_flyover.glb) replaces the
// built-in white/red boxes on every device. The drivable height profile is sampled
// from the GLB's real road surface, so the visible deck and the car always agree.
// ---------------------------------------------------------------------------
const GLB_HALF = 150; // 300 m flyover with long, gentle ramps (was 144 m)
const FLYOVER_SPACING = 1700; // real flyovers are kilometres apart, not one every 260 m
const GLB_DECK_HEIGHT = 5.2;
const GLB_SPAN = GLB_HALF * 2;
// The deck TOP (carriageway plus its two raised footways) is 12.6 m wide, so the three lanes (x = -3, 0, 3) sit on
// the carriageway with a real footway beside each outer lane. (The old code scaled the model's whole bounding box,
// end retaining walls included, to 10.8 m, which squeezed the deck top to about 7 m: the outer lanes rode on the footway.)
const GLB_DECK_HALF_WIDTH = 6.3;
const GLB_WIDTH_FALLBACK = 10.8; // only if the deck cannot be measured
const GLB_CENTER_X = 0; // lanes sit at x=-3, 0 and 3, so the deck is centred on the road
const GLB_CARRIAGEWAY_RATIO = 4.43 / 7.05; // the model's asphalt is this fraction of its deck top, each side of the centre

function sampleDeck(wrapper, x = 0) {
  wrapper.updateMatrixWorld(true);
  const raycaster = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const heights = [];
  for (let z = -GLB_HALF; z <= GLB_HALF; z += 1) {
    raycaster.set(new THREE.Vector3(x, 200, z), down);
    const hit = raycaster.intersectObject(wrapper, true)[0];
    heights.push(hit ? hit.point.y : null);
  }
  let last = null;
  for (let i = 0; i < heights.length; i += 1) { if (heights[i] === null) heights[i] = last; else last = heights[i]; }
  last = null;
  for (let i = heights.length - 1; i >= 0; i -= 1) { if (heights[i] === null) heights[i] = last; else last = heights[i]; }
  return heights;
}

// The model's deck is not straight: its lateral centre drifts about +-2.5 m (raw) from one end to the other. Bake the
// model's transforms into per-instance geometry, fit that drift with a straight line over the middle 70% of the deck
// and take it out, so the flyover runs dead straight down the road. Returns the deck-top half width in model units.
export function straightenDeckModel(model, lengthAxisIsX) {
  const meshes = [];
  model.updateMatrixWorld(true);
  model.traverse((node) => { if (node.isMesh && node.geometry?.attributes?.position) meshes.push(node); });
  if (!meshes.length) return null;
  const li = lengthAxisIsX ? 0 : 2;
  const wi = lengthAxisIsX ? 2 : 0;
  const baked = [];
  for (const mesh of meshes) {
    const geometry = mesh.geometry.clone();
    geometry.applyMatrix4(mesh.matrixWorld);
    baked.push({ mesh, geometry });
  }
  let lMin = Infinity; let lMax = -Infinity;
  for (const { geometry } of baked) {
    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const l = li === 0 ? pos.getX(i) : pos.getZ(i);
      if (l < lMin) lMin = l;
      if (l > lMax) lMax = l;
    }
  }
  const half = (lMax - lMin) / 2;
  const mid = (lMax + lMin) / 2;
  const BINS = 28;
  const lo = new Array(BINS).fill(Infinity);
  const hi = new Array(BINS).fill(-Infinity);
  for (const { geometry } of baked) {
    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const l = li === 0 ? pos.getX(i) : pos.getZ(i);
      const w = wi === 0 ? pos.getX(i) : pos.getZ(i);
      const t = (l - mid) / half; // -1 .. 1
      if (Math.abs(t) > 0.7) continue;
      const bin = Math.min(BINS - 1, Math.floor(((t + 0.7) / 1.4) * BINS));
      if (w < lo[bin]) lo[bin] = w;
      if (w > hi[bin]) hi[bin] = w;
    }
  }
  const pts = [];
  for (let b = 0; b < BINS; b += 1) {
    if (Number.isFinite(lo[b]) && Number.isFinite(hi[b])) pts.push([mid + (((b + 0.5) / BINS) * 1.4 - 0.7) * half, (lo[b] + hi[b]) / 2, (hi[b] - lo[b]) / 2]);
  }
  let slope = 0; let offset = 0;
  if (pts.length >= 6) {
    const n = pts.length;
    const mx = pts.reduce((a, q) => a + q[0], 0) / n;
    const my = pts.reduce((a, q) => a + q[1], 0) / n;
    let sxx = 0; let sxy = 0;
    for (const q of pts) { sxx += (q[0] - mx) ** 2; sxy += (q[0] - mx) * (q[1] - my); }
    slope = sxx > 1e-9 ? sxy / sxx : 0;
    offset = my - slope * mx;
  }
  // Deck-top half width in the middle of the span (straightened).
  const deckHalf = pts.length ? pts.reduce((a, q) => a + q[2], 0) / pts.length : null;
  const group = new THREE.Group();
  for (const { mesh, geometry } of baked) {
    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const l = li === 0 ? pos.getX(i) : pos.getZ(i);
      const shift = offset + slope * l;
      if (wi === 0) pos.setX(i, pos.getX(i) - shift); else pos.setZ(i, pos.getZ(i) - shift);
    }
    pos.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.userData = { ...(geometry.userData || {}), kanoOwnGeometry: true };
    const clone = mesh.clone(false);
    clone.geometry = geometry;
    clone.position.set(0, 0, 0); clone.quaternion.identity(); clone.scale.set(1, 1, 1);
    group.add(clone);
  }
  return { group, deckHalf, slope, offset };
}

// Three-lane markings, drawn once as a thin ribbon over the model's carriageway. The model's own single dashed
// centre line sits under the middle lane (the keke straddled it) and its dashes are stretched 2.2x by the scale, so
// the ribbon replaces the carriageway's look: dark asphalt, two lane dividers, two edge lines. It follows the
// drivable height profile, is a child of the flyover group (so it moves with the world) and costs one draw call.
const RIBBON_PERIOD = 8.5; // metres per texture repeat: a 3.4 m dash and a 5.1 m gap, the same as the ground road's lane dashes
export function buildDeckRibbonGeometry(rawHeights, carriageHalf, minHeight = 0.12) {
  const positions = []; const uvs = []; const indices = [];
  const n = rawHeights.length;
  let first = -1; let last = -1;
  for (let i = 0; i < n; i += 1) { if (rawHeights[i] > minHeight) { if (first < 0) first = i; last = i; } }
  if (first < 0 || last - first < 4) return null;
  for (let i = first; i <= last; i += 1) {
    const z = -GLB_HALF + i;
    const y = rawHeights[i] + 0.045;
    positions.push(-carriageHalf, y, z, carriageHalf, y, z);
    const v = z / RIBBON_PERIOD;
    uvs.push(0, v, 1, v);
  }
  for (let i = 0; i < last - first; i += 1) {
    const a = i * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function makeRibbonTexture(carriageHalf) {
  if (typeof document === 'undefined') return null;
  const PX = 32; // pixels per metre
  const w = Math.round(carriageHalf * 2 * PX);
  const h = RIBBON_PERIOD * PX;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#34353a';
  ctx.fillRect(0, 0, w, h);
  // Fine grit, and two polished wheel tracks in each lane.
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 2600; i += 1) {
    const g = 40 + Math.floor(rand() * 34);
    ctx.fillStyle = `rgba(${g},${g},${g + 3},0.55)`;
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 1.5, 1 + rand() * 1.5);
  }
  for (const laneX of [-3, 0, 3]) {
    for (const off of [-0.55, 0.55]) {
      const cx = (carriageHalf + laneX + off) * PX;
      const grad = ctx.createLinearGradient(cx - 14, 0, cx + 14, 0);
      grad.addColorStop(0, 'rgba(70,70,76,0)'); grad.addColorStop(0.5, 'rgba(70,70,76,0.32)'); grad.addColorStop(1, 'rgba(70,70,76,0)');
      ctx.fillStyle = grad; ctx.fillRect(cx - 14, 0, 28, h);
    }
  }
  // Markings: dashed dividers at x = +-1.8 like the ground road (3.4 m dash, 5.1 m gap), solid edge lines just inside the footway kerb.
  const paint = '#e8e0c8';
  ctx.fillStyle = paint;
  for (const x of [-1.8, 1.8]) ctx.fillRect((carriageHalf + x - 0.06) * PX, 0, 0.12 * PX, 3.4 * PX);
  for (const x of [-(carriageHalf - 0.2), carriageHalf - 0.2]) ctx.fillRect((carriageHalf + x - 0.07) * PX, 0, 0.14 * PX, h);
  // Weather the paint a little so it is not a clean vector line.
  for (let i = 0; i < 520; i += 1) {
    ctx.fillStyle = 'rgba(52,53,58,0.7)';
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function addDeckRibbon(renderer, record, wrapper, rawHeights, carriageHalf) {
  const geometry = buildDeckRibbonGeometry(rawHeights, carriageHalf);
  if (!geometry) return null;
  const map = makeRibbonTexture(carriageHalf);
  const material = typeof renderer.material === 'function'
    ? renderer.material(0xffffff, 0.94)
    : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94 });
  if (map) { material.map = map; material.needsUpdate = true; }
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  material.polygonOffsetUnits = -4;
  material.userData = { ...(material.userData || {}), kanoNoShift: true };
  const ribbon = new THREE.Mesh(geometry, material);
  ribbon.name = 'KANO_FLYOVER_LANE_RIBBON';
  ribbon.frustumCulled = false;
  ribbon.receiveShadow = true;
  ribbon.renderOrder = 2;
  record.group.add(ribbon);
  return ribbon;
}

function skinWithGlb(renderer, record) {
  if (record.glbSkinTried) return;
  if (!renderer.models?.cache?.has?.('flyover')) {
    // Phones only preload the keke at start; ask for the flyover once, then retry.
    if (!renderer._kanoFlyoverGlbRequested && typeof renderer.models?.load === 'function') {
      renderer._kanoFlyoverGlbRequested = true;
      Promise.resolve(renderer.models.load('flyover')).catch(() => {});
    }
    return;
  }
  record.glbSkinTried = true;
  try {
    let model = renderer.models.getInstance('flyover');
    if (!model) return;
    model.updateMatrixWorld(true);
    const rawSize = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    const lengthAxisIsX = rawSize.x >= rawSize.z;
    // Take the model's sideways drift out first (see straightenDeckModel), then scale the straightened deck.
    let deckHalfModel = null;
    try {
      const straight = straightenDeckModel(model, lengthAxisIsX);
      if (straight?.group) {
        model = straight.group;
        deckHalfModel = straight.deckHalf > 0.5 ? straight.deckHalf : null;
        record.deckStraightened = { slope: straight.slope, offset: straight.offset };
      }
    } catch (_) { /* keep the model as it is */ }
    model.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    const wrapper = new THREE.Group();
    wrapper.name = 'KANO_FLYOVER_GLB_DECK';
    wrapper.add(model);
    // Push the deck slightly back in depth so, where its ends meet the ground road, the road
    // wins instead of the two coplanar surfaces shimmering (works at any depth-buffer precision).
    wrapper.traverse((node) => {
      if (!node.isMesh) return;
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        if (!material) continue;
        material.polygonOffset = true;
        material.polygonOffsetFactor = 1;
        material.polygonOffsetUnits = 2;
        // The deck must never be torn apart by the two-way road's sideways shift of everything left of x = -5.7.
        material.userData = { ...(material.userData || {}), kanoNoShift: true };
      }
    });
    // Put the long axis along the road (z).
    wrapper.rotation.y = lengthAxisIsX ? Math.PI / 2 : 0;
    const length = Math.max(size.x, size.z);
    const width = Math.min(size.x, size.z);
    const lengthScale = GLB_SPAN / length;
    const widthScale = deckHalfModel ? GLB_DECK_HALF_WIDTH / deckHalfModel : GLB_WIDTH_FALLBACK / width;
    // Local x is the long axis when rotated, local z otherwise.
    if (lengthAxisIsX) wrapper.scale.set(lengthScale, lengthScale, widthScale);
    else wrapper.scale.set(widthScale, lengthScale, lengthScale);
    let heights = sampleDeck(wrapper);
    const endsOf = (list) => (list[0] + list[list.length - 1]) / 2;
    const rise = Math.max(...heights) - endsOf(heights);
    if (!(rise > 0.8)) return; // flat or unreadable: keep the built-in flyover
    wrapper.scale.y *= GLB_DECK_HEIGHT / rise;
    heights = sampleDeck(wrapper);
    const base = endsOf(heights);
    // The raw top of the deck between the lanes (x = +-2.2), less the 5 cm the deck is sunk. Sampled off the middle
    // so the model's own raised centre-line dashes cannot lift or poke through the lane ribbon. (Sampled here, while
    // the wrapper is still outside the flyover group, so its matrices are the model's own.)
    const sideLeft = sampleDeck(wrapper, -2.2);
    const sideRight = sampleDeck(wrapper, 2.2);
    const ribbonSurface = heights.map((h, i) => Math.min(Number.isFinite(sideLeft[i]) ? sideLeft[i] : h, Number.isFinite(sideRight[i]) ? sideRight[i] : h) - base - 0.05);
    // Sink the deck 5 cm so the flat ground end of the GLB never covers (or z-fights with) the painted lane lines.
    wrapper.position.y = -base - 0.05;
    wrapper.position.x = GLB_CENTER_X;
    let profile = heights.map((h) => Math.max(0, h - base));
    // Rails and lamp posts make the raw raycast spike upward: take the local LOWER envelope (the road itself),
    // then smooth lightly. Heavy smoothing rounded off the ramp-to-deck corners, which left the keke sunk
    // inside the visible deck near the flyover exit.
    profile = profile.map((_, i) => {
      let low = Infinity;
      for (let k = -3; k <= 3; k += 1) { const j = i + k; if (j >= 0 && j < profile.length) low = Math.min(low, profile[j]); }
      return low;
    });
    for (let pass = 0; pass < 2; pass += 1) {
      profile = profile.map((_, i) => {
        let sum = 0; let count = 0;
        for (let k = -3; k <= 3; k += 1) { const j = i + k; if (j >= 0 && j < profile.length) { sum += profile[j]; count += 1; } }
        return sum / count;
      });
    }
    // Small clearance so wheels never dip into the deck surface on the ramp corners.
    profile = profile.map((h) => (h > 0.3 ? h + 0.07 : h));
    profile[0] = 0;
    profile[1] = Math.min(profile[1], profile[2] * 0.5);
    profile[profile.length - 1] = 0;
    profile[profile.length - 2] = Math.min(profile[profile.length - 2], profile[profile.length - 3] * 0.5);

    // Hide the built-in boxes, rails, ramps and stripes.
    record.group.add(wrapper);
    record.wrapper = wrapper;
    purgeBuiltInFlyover(record);
    record.profile = profile;
    record.deckHalf = deckHalfModel ? GLB_DECK_HALF_WIDTH : GLB_WIDTH_FALLBACK / 2;
    record.carriageHalf = record.deckHalf * GLB_CARRIAGEWAY_RATIO;
    if (deckHalfModel) {
      try {
        addDeckRibbon(renderer, record, wrapper, ribbonSurface, record.carriageHalf);
      } catch (_) { /* the model's own markings stay */ }
    }
    record.glbSkinned = true;
    AUDIT.glbFlyoverSkins = (AUDIT.glbFlyoverSkins || 0) + 1;
    console.info('[Kano Life] Flyover GLB active as the drivable deck.');
  } catch (error) {
    console.warn('[Kano Life] Flyover GLB skin skipped safely.', error);
  }
}

// Remove (not just hide) the built-in white/red boxes, ramps and stripes, so nothing can show them again.
function purgeBuiltInFlyover(record) {
  const keep = (child) => child === record.wrapper || /SIGN|ROUNDABOUT|PARAPET_TRIM|LANE_RIBBON/i.test(String(child.name || ''));
  for (const holder of [record.flyover, record.group]) {
    if (!holder?.children) continue;
    for (const child of holder.children.slice()) {
      if (keep(child)) continue;
      holder.remove(child);
      child.traverse?.((o) => {
        o.visible = false;
        if (o.geometry && !o.isInstancedMesh) { try { o.geometry.dispose(); } catch (_) { /* optional */ } }
      });
    }
  }
}

function profileHeight(profile, relativeZ) {
  const z = Number(relativeZ);
  if (!Number.isFinite(z) || Math.abs(z) > GLB_HALF) return 0;
  const f = z + GLB_HALF;
  const i = Math.min(profile.length - 2, Math.floor(f));
  const t = f - i;
  return profile[i] * (1 - t) + profile[i + 1] * t;
}

function ensureApproachGroups(renderer) {
  if (!renderer?.world || !Array.isArray(renderer.flyovers)) return;
  renderer.kanoFlyoverApproachRecords ||= [];
  for (let index = 0; index < renderer.flyovers.length; index += 1) {
    const flyover = renderer.flyovers[index];
    if (!flyover) continue;
    hideCrossDeckBarriers(flyover, getSurfaceHeight(flyover));
    let record = renderer.kanoFlyoverApproachRecords.find((item) => item.index === index);
    if (!record) {
      record = createApproachGroup(renderer, flyover, index);
      renderer.kanoFlyoverApproachRecords.push(record);
    } else {
      record.flyover = flyover;
      // Later GLB promotion can replace the fallback root. Keep the road surface
      // aligned and scale its vertical profile to the actual active model bounds.
      const currentHeight = getSurfaceHeight(flyover);
      if (Math.abs(currentHeight - record.sourceHeight) > 0.05) {
        record.group.scale.y = currentHeight / KANO_FLYOVER_DECK_HEIGHT;
        record.deckHeight = currentHeight;
        record.sourceHeight = currentHeight;
        record.group.userData.deckHeight = currentHeight;
      }
    }
    skinWithGlb(renderer, record);
    if (record.glbSkinned) purgeBuiltInFlyover(record);
    flyover.userData ||= {};
    flyover.userData.kanoDriveableFlyover = true;
    flyover.userData.kanoDriveableDeckHeight = record.deckHeight;
    // Until the real deck GLB is mounted, the built-in white boxes and ramps must not show: on phones the
    // flyover model loads lazily and those boxes were the white flat slab sliding under the keke.
    const holdBuiltIn = !record.glbSkinned;
    if (holdBuiltIn) {
      for (const holder of [flyover, record.group]) {
        for (const child of holder?.children || []) {
          if (child === record.wrapper || /SIGN|ROUNDABOUT|PARAPET_TRIM/i.test(String(child.name || ''))) continue;
          child.visible = false;
        }
      }
    }
    record.group.visible = flyover.visible !== false && !holdBuiltIn;
  }
  AUDIT.flyoverSurfaceCount = renderer.kanoFlyoverApproachRecords.length;
}

function nearestSurfaceForZ(renderer, z) {
  let selected = null;
  let selectedHeight = 0;
  let closest = Infinity;
  for (const record of renderer.kanoFlyoverApproachRecords || []) {
    const flyover = renderer.flyovers?.[record.index] || record.flyover;
    if (!flyover) continue;
    if (!record.glbSkinTried) continue; // the real deck is still loading: no surface yet, so nothing changes shape mid-approach
    if (!flyover.userData?.kanoWorldAnchoredStep96) continue; // not yet placed by the world distance: its default spot overlaps the start of the road
    const deckHeight = record.deckHeight || getSurfaceHeight(flyover);
    const relativeZ = z - flyover.position.z;
    const height = record.profile ? profileHeight(record.profile, relativeZ) : kanoFlyoverHeightAt(relativeZ, deckHeight);
    if (height <= 0) continue;
    if (Math.abs(relativeZ) < closest) {
      closest = Math.abs(relativeZ);
      selected = { record, flyover, relativeZ, height };
      selectedHeight = height;
    }
  }
  return selected ? { ...selected, height: selectedHeight } : null;
}

function elevateActor(renderer, actor) {
  if (!actor?.position) return 0;
  const surface = nearestSurfaceForZ(renderer, actor.position.z);
  // Every lane is on the deck; only people standing out on the verge stay at ground level.
  const height = Math.abs(actor.position.x) > 6.2 ? 0 : (surface?.height || 0);
  actor.position.y = height;
  return height;
}

function updateMobileTrafficBatchElevations(renderer, state) {
  if (!renderer.mobile || !renderer._mobileTrafficBatches?.size) return;
  const vehicles = Array.isArray(state?.traffic) ? state.traffic : [];
  const selectedGlbIds = renderer._mobileGlbTrafficIds || new Set();
  const tempPosition = new THREE.Vector3();
  const tempQuaternion = new THREE.Quaternion();
  const tempScale = new THREE.Vector3();
  const tempMatrix = new THREE.Matrix4();

  for (const [type, batch] of renderer._mobileTrafficBatches) {
    const mesh = batch?.mesh;
    if (!mesh?.count) continue;
    const matching = vehicles.filter((vehicle) => {
      if (vehicle.type !== type || Math.abs(Number(vehicle.depth) || 0) > 1.35) return false;
      const actor = renderer.trafficActors?.get(vehicle.id);
      return !selectedGlbIds.has(vehicle.id) || !actor || actor.userData?.fallback;
    });
    const limit = Math.min(mesh.count, matching.length);
    let changed = false;
    for (let index = 0; index < limit; index += 1) {
      const vehicle = matching[index];
      const z = -Math.max(-0.05, Number(vehicle.depth) || 0) * 88;
      const surface = nearestSurfaceForZ(renderer, z);
      if (!surface) continue;
      const groundLane = false;
      mesh.getMatrixAt(index, tempMatrix);
      tempMatrix.decompose(tempPosition, tempQuaternion, tempScale);
      tempPosition.y = groundLane ? 0 : surface.height;
      tempMatrix.compose(tempPosition, tempQuaternion, tempScale);
      mesh.setMatrixAt(index, tempMatrix);
      changed = true;
    }
    if (changed) mesh.instanceMatrix.needsUpdate = true;
  }
}


// Ground-level service roads running beside the raised deck (the road under and beside a Kano flyover).
function syncServiceRoads(renderer, record, fly) {
  if (!renderer?.world) return;
  if (!record.serviceRoads) {
    const group = new THREE.Group();
    group.name = 'KANO_FLYOVER_SERVICE_ROADS';
    const asphalt = new THREE.MeshStandardMaterial({ color: 0x25282c, roughness: 0.95 });
    const paint = new THREE.MeshBasicMaterial({ color: 0xd9d4c4 });
    const kerb = new THREE.MeshStandardMaterial({ color: 0x9a948a, roughness: 0.9 });
    for (const side of [-1, 1]) {
      const road = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.04, GLB_HALF * 2 + 60), asphalt);
      road.position.set(side * 8.0, 0.02, 0);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.045, GLB_HALF * 2 + 60), paint);
      edge.position.set(side * 6.0, 0.03, 0);
      const outer = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.16, GLB_HALF * 2 + 60), kerb);
      outer.position.set(side * 10.4, 0.08, 0);
      group.add(road, edge, outer);
    }
    renderer.world.add(group);
    record.serviceRoads = group;
  }
  const anchored = Boolean(fly?.userData?.kanoWorldAnchoredStep96) && record.glbSkinTried;
  record.serviceRoads.visible = anchored && fly.visible !== false;
  if (anchored) record.serviceRoads.position.z = fly.position.z;
}

function applyDriveSurfaceBeforeRender(renderer, scene, camera) {
  if (renderer.lifeScene !== 'road' || !renderer.world?.visible) return 0;
  ensureApproachGroups(renderer);
  renderer.__kanoClearedSet?.forEach((c) => { c.visible = false; });   // props in the service-road corridor stay hidden for the draw
  if (!renderer.player?.position) return 0;
  // Anchors have just been synced (this runs inside render): put every deck exactly on its flyover.
  for (const record of renderer.kanoFlyoverApproachRecords || []) {
    const fly = renderer.flyovers?.[record.index] || record.flyover;
    if (!record.glbSkinTried) {
      // Model still loading: show nothing (the old placeholder deck has a different shape and made the road jump).
      if (fly) fly.visible = false;
      record.group.visible = false;
      continue;
    }
    if (fly?.userData?.kanoWorldAnchoredStep96) {
      record.group.position.z = fly.position.z;
      record.group.visible = fly.visible !== false;
    } else {
      record.group.visible = false; // never show a flyover sitting on the start line before the world places it
    }
    syncServiceRoads(renderer, record, fly);
  }

  const playerSurface = nearestSurfaceForZ(renderer, renderer.player.position.z);
  // Left lane = the real ground road beside the flyover (x -8); middle/right lanes climb the deck.
  // The keke slides across to the side road, stays at ground level there, and slides back when the flyover ends.
  {
    const nowS = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    const dtB = Math.min(0.1, Math.max(0.001, nowS - (renderer.__kanoSideClock || nowS)));
    renderer.__kanoSideClock = nowS;
    // Left lane = road beside the flyover on the left, right lane = road beside it on the right, middle lane = the deck.
    const px = renderer.player.position.x;
    // The road level is chosen once, where the ramp starts, and kept until the flyover ends:
    // a keke on the deck cannot drop onto the road below, and one on the road below cannot jump up onto the deck.
    if (!playerSurface) renderer.__kanoFlyMode = null;
    else if (!renderer.__kanoFlyMode) renderer.__kanoFlyMode = Math.abs(px) > 1.5 ? 'side' : 'deck';
    const wantSide = playerSurface && renderer.__kanoFlyMode === 'side' ? 1 : 0;
    if (wantSide && ((renderer.__kanoSideBlend || 0) < 0.02)) renderer.__kanoSideDir = px < 0 ? -1 : 1;
    const prevB = Number.isFinite(renderer.__kanoSideBlend) ? renderer.__kanoSideBlend : 0;
    renderer.__kanoSideBlend = prevB + Math.max(-dtB * 1.3, Math.min(dtB * 1.3, wantSide - prevB));
  }
  const sideBlend = renderer.__kanoSideBlend || 0;
  let height = (playerSurface?.height || 0) * (1 - sideBlend);
  if (renderer._kanoForkLock === 'ground') height = 0;
  // Never let the keke/camera pop: any sudden change in deck height (late model swap, anchor re-sync,
  // low frame rate) is turned into a quick glide instead of a visible flicker.
  {
    const nowMs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const dtS = Math.min(0.1, Math.max(0.001, (nowMs - (renderer.__kanoHeightClock || nowMs)) / 1000));
    renderer.__kanoHeightClock = nowMs;
    const prev = Number.isFinite(renderer.__kanoSmoothHeight) ? renderer.__kanoSmoothHeight : height;
    const step = 7 * dtS;
    height = prev + Math.max(-step, Math.min(step, height - prev));
    if (Math.abs(height) < 0.004) height = 0;
    renderer.__kanoSmoothHeight = height;
  }
  if (height > 0) {
    renderer.player.position.y += height;
    camera.position.y += height;
    AUDIT.elevatedRenderFrames += 1;
    AUDIT.lastActiveFlyoverIndex = playerSurface?.record.index ?? null;
  } else {
    AUDIT.lastActiveFlyoverIndex = null;
  }
  AUDIT.lastRenderedHeight = Number(height.toFixed(3));
  renderer._kanoFlyoverCurrentHeight = height;
  renderer._kanoFlyoverCurrentIndex = playerSurface?.record.index ?? null;

  for (const actor of renderer.trafficActors?.values?.() || []) elevateActor(renderer, actor);
  // Keep passengers and roadside markers on the verge, clear of the keke body.
  for (const actor of renderer.zoneActors?.values?.() || []) {
    if (actor?.position && Math.abs(actor.position.x) > 4 && Math.abs(actor.position.x) < 5.5) {
      actor.position.x = actor.position.x < 0 ? -5.0 : 5.6;
    }
    elevateActor(renderer, actor);
  }
  // The keke may pull over, but never onto the verge where people stand.
  if (renderer.player.position.x > 3.1) renderer.player.position.x = 3.1;
  else if (renderer.player.position.x < -3.1) renderer.player.position.x = -3.1;
  if (sideBlend > 0.001) {
    const shift = ((renderer.__kanoSideDir || -1) < 0 ? 5 : 3.6) * (renderer.__kanoSideDir || -1) * sideBlend;
    renderer.player.position.x += shift;
    camera.position.x += shift;
  }
  updateMobileTrafficBatchElevations(renderer, renderer._kanoFlyoverCurrentState);
  return height;
}

function syncApproachMotion(renderer, state, deltaSeconds) {
  if (renderer.lifeScene !== 'road') return;
  ensureApproachGroups(renderer);
  const scroll = kanoSignedRoadScroll(state, deltaSeconds);
  const loop = renderer.flyoverLoopDistance || (renderer.mobile ? 260 : 306);

  // Renderer3D's current flyover visual uses 0.72 road parallax. Add the
  // missing 0.28 here, so the deck, ramps, traffic and ground markings share
  // one continuous world-coordinate system without changing renderer3d.js.
  for (const flyover of renderer.flyovers || []) {
    if (flyover) flyover.position.z += scroll * 0.28;
  }

  for (const record of renderer.kanoFlyoverApproachRecords || []) {
    const flyover = renderer.flyovers?.[record.index] || record.flyover;
    if (!flyover) continue;
    record.flyover = flyover;
    // Distance-anchored flyovers already hold their true z: never wrap them (a 300 m deck wrapped
    // at 22 units vanished while the keke was still on it).
    const anchored = Boolean(flyover.userData?.kanoWorldAnchoredStep96);
    const predictedZ = anchored ? flyover.position.z : kanoWrapFlyoverZ(flyover.position.z + scroll * 0.72, loop);
    record.group.position.set(flyover.position.x, 0, predictedZ);
    record.group.visible = flyover.visible !== false
      && Math.abs(predictedZ - (renderer.camera?.position?.z || 0)) < (record.glbSkinned ? 330 : renderer.mobile ? 100 : 178);
  }
}

// offsetParent / querySelector force layout; sample it a couple of times a second, not every frame.
let drivingCache = { at: 0, value: false };
function isDriving() {
  const now = performance.now();
  if (now - drivingCache.at > 500) {
    drivingCache = {
      at: now,
      value: Boolean(document.getElementById('drive-controls')?.offsetParent) && !document.querySelector('.screen:not(.hidden)'),
    };
  }
  return drivingCache.value;
}

let forkBanner = null;
function showForkBanner(text) {
  if (typeof document === 'undefined') return;
  if (!forkBanner && !text) return;
  if (!forkBanner) {
    forkBanner = document.createElement('div');
    forkBanner.id = 'kano-flyover-fork';
    forkBanner.style.cssText = 'position:fixed;left:8px;top:19%;z-index:30;padding:5px 10px;border-radius:10px;background:rgba(10,30,24,.8);border:1px solid #f5c431;color:#fff;font:700 12px system-ui,sans-serif;text-align:left;pointer-events:none;display:none;max-width:50vw';
    document.body.appendChild(forkBanner);
  }
  if (forkBanner.dataset.t === (text || '')) return;
  forkBanner.dataset.t = text || '';
  forkBanner.textContent = text || '';
  forkBanner.style.display = text ? 'block' : 'none';
}

// Fork: centre/right lanes climb the flyover, the LEFT lane stays on the road below.
function updateFork(renderer, state) {
  if (!state || !renderer.player?.position || !renderer.kanoFlyoverApproachRecords?.length) return;
  let rz = Infinity;
  for (const record of renderer.kanoFlyoverApproachRecords) {
    if (!record.profile) continue;
    const flyover = renderer.flyovers?.[record.index] || record.flyover;
    if (!flyover) continue;
    const d = renderer.player.position.z - flyover.position.z;
    if (Math.abs(d) < Math.abs(rz)) rz = d;
  }
  // A flyover deck has no roadside stops: move stops and potholes that land on the deck
  // down to the road beside it (left lane) so nobody stands on, or is run over on, the deck.
  if (Array.isArray(state.zones)) {
    for (const zone of state.zones) {
      const z = -Math.max(-0.05, Number(zone.depth) || 0) * 88;
      const onDeck = (nearestSurfaceForZ(renderer, z)?.height || 0) > 0.3;
      if (!onDeck) continue;
      // Nobody waits on, and nothing sits in, the flyover deck: move the stop to the road just past the flyover.
      let best = null;
      for (const record of renderer.kanoFlyoverApproachRecords) {
        const fly = renderer.flyovers?.[record.index] || record.flyover;
        if (fly && Math.abs(z - fly.position.z) <= GLB_HALF) best = fly;
      }
      if (best) {
        zone.depth = -(best.position.z - GLB_HALF - 6) / 88;
      }
    }
  }
  // Keep the road beside the flyover clear: hide roadside kiosks, signs and people standing in its corridor (x -11.5 .. -4.5).
  try {
    const nowMs = performance.now();
    if (true) {
      renderer.__kanoClearAt = nowMs;
      const flys = (renderer.kanoFlyoverApproachRecords || []).map((r) => renderer.flyovers?.[r.index] || r.flyover).filter(Boolean);
      const box = renderer.__kanoClearBox || (renderer.__kanoClearBox = new THREE.Box3());
      const ctr = renderer.__kanoClearCtr || (renderer.__kanoClearCtr = new THREE.Vector3());
      for (const c of renderer.world?.children || []) {
        if (c.userData.__kanoClearSkip) continue;
        const nm = String(c.name || '');
        if (/FLYOVER|SERVICE|ROAD|ROUNDABOUT|OFFICER|ANIMAL|PEOPLE|TRAFFIC/i.test(nm) || c.children.length > 60) { c.userData.__kanoClearSkip = true; continue; }
        let near = false;
        for (const f of flys) { if (Math.abs(c.position.z - f.position.z) < GLB_HALF + 30) { near = true; break; } }
        const was = !!c.userData.__kanoClearedForFlyover;
        if (!near && !was) continue;
        let inside = false;
        if (near) inside = Math.abs(c.position.x) > 4.5 && Math.abs(c.position.x) < 11.5;
        if (inside && !was) { c.userData.__kanoClearedForFlyover = true; (renderer.__kanoClearedSet ||= new Set()).add(c); }
        else if (!inside && was) { c.userData.__kanoClearedForFlyover = false; renderer.__kanoClearedSet?.delete(c); c.visible = true; }
      }
    }
    // other systems keep switching these groups back on, so hold them hidden every frame
    renderer.__kanoClearedSet?.forEach((c) => { if (!c.parent) renderer.__kanoClearedSet.delete(c); else c.visible = false; });
  } catch { /* cosmetic */ }
  const abs = Math.abs(rz);
  // The road beside the flyover is a real road: whatever stands in its corridor (frontage buildings, poles, kiosks) is hidden while
  // the keke is on it, and shown again afterwards. Without this the keke drove inside a building wall and could not use the side road.
  try {
    const hidden = renderer.__kanoSideHidden || (renderer.__kanoSideHidden = new Set());
    const dir = (renderer.__kanoSideDir || -1) < 0 ? -1 : 1;
    const active = (renderer.__kanoSideBlend || 0) > 0.05 && abs < GLB_HALF + 20;
    if (!active) {
      if (hidden.size) { hidden.forEach((o) => { o.visible = true; }); hidden.clear(); }
    } else {
      const nowMs = performance.now();
      if (nowMs - (renderer.__kanoSideScan || 0) > 350) {
        renderer.__kanoSideScan = nowMs;
        const pz = renderer.player.position.z;
        const lo = dir < 0 ? -11.8 : 5.0;
        const hi = dir < 0 ? -5.0 : 11.8;
        const box = renderer.__kanoSideBox || (renderer.__kanoSideBox = new THREE.Box3());
        renderer.world?.traverse((o) => {
          if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || (!o.visible && !hidden.has(o))) return;
          box.setFromObject(o);
          if (box.isEmpty() || box.max.z < pz - 26 || box.min.z > pz + 16) return;
          if (box.max.x < lo || box.min.x > hi) return;
          // Frontage that only brushes the edge of the corridor stays. Hiding it left the whole outer side of the
          // service road as bare sand; only things that really stand in the road are removed.
          if (dir < 0 ? box.max.x < lo + 2.0 : box.min.x > hi - 2.0) return;
          const w = box.max.x - box.min.x;
          if (box.max.y < 0.7 || w > 24 || box.max.z - box.min.z > 40) return; // ground, paint and long road strips stay
          let p = o;
          while (p) { if (/FLYOVER|ROAD|SERVICE|APPROACH|SKY|TERRAIN|GROUND|KERB|MEDIAN|BARRIER|ROUNDABOUT/i.test(String(p.name || ''))) return; p = p.parent; }
          hidden.add(o);
        });
      }
      hidden.forEach((o) => { if (!o.parent) hidden.delete(o); else o.visible = false; });
    }
  } catch { /* cosmetic */ }
  if (abs < GLB_HALF) {
    // One road only: once you are on the flyover you stay on it in every lane (no switching to the road below).
    const sideNow = (renderer.__kanoSideBlend || 0) > 0.5;
    renderer._kanoForkLock = sideNow ? 'ground' : 'deck';
    const onRoad = isDriving();
    showForkBanner(!onRoad ? '' : sideNow ? 'ROAD BESIDE THE FLYOVER' : ((renderer._kanoFlyoverCurrentHeight || 0) < 0.6 ? '' : 'ON THE FLYOVER'));
  } else {
    renderer._kanoForkLock = null;
    const metres = Math.round(rz - GLB_HALF);
    const driving = isDriving();
    const name = KANO_FLYOVER_SITES[renderer.__kanoFlyoverSiteKey]?.title || 'FLYOVER';
    showForkBanner(driving && rz > 0 && abs < GLB_HALF + 260
      ? (metres > 20 ? `${name} ahead · ${metres} m` : 'Flyover now')
      : '');
  }
}

function installRenderHook(renderer) {
  if (typeof window !== 'undefined' && renderer) {
    window.__KANO_ACTIVE_RENDERER__ = renderer;
  }
  const webgl = renderer?.renderer;
  if (!webgl || webgl.__kanoFlyoverDriveabilityInstalled) return;
  const originalRender = webgl.render.bind(webgl);
  Object.defineProperty(webgl, '__kanoFlyoverDriveabilityInstalled', { value: true, configurable: false });
  webgl.render = function renderWithFlyoverDriveSurface(scene, camera) {
    const originalCameraY = camera?.position?.y;
    const basePlayerY = renderer.player?.position?.y;
    const originalCameraX = camera?.position?.x;
    const basePlayerX = renderer.player?.position?.x;
    renderer._kanoFlyoverActiveRenderState = renderer._kanoFlyoverCurrentState;
    let height = 0;
    try {
      height = applyDriveSurfaceBeforeRender(renderer, scene, camera);
      return originalRender(scene, camera);
    } finally {
      // Keep the simulation's base position intact; it intentionally remains a
      // 1-D signed-distance road model. The GPU draw above uses the elevated pose.
      if (camera?.position && Number.isFinite(originalCameraY)) camera.position.y = originalCameraY;
      if (renderer.player?.position && Number.isFinite(basePlayerY)) renderer.player.position.y = basePlayerY;
      if (camera?.position && Number.isFinite(originalCameraX)) camera.position.x = originalCameraX;
      if (renderer.player?.position && Number.isFinite(basePlayerX)) renderer.player.position.x = basePlayerX;
      renderer._kanoFlyoverLastRenderedHeight = height;
    }
  };
}

if (!Renderer3D.prototype[PATCH]) {
  const originalBuildFlyover = Renderer3D.prototype.buildFlyover;
  if (typeof originalBuildFlyover === 'function') {
    Renderer3D.prototype.buildFlyover = function buildDriveableFlyovers(...args) {
      const result = originalBuildFlyover.apply(this, args);
      this.flyoverLoopDistance = FLYOVER_SPACING;
      (this.flyovers || []).forEach((flyover, index) => { if (flyover) flyover.position.z = -420 - index * (FLYOVER_SPACING / 2); });
      ensureApproachGroups(this);
      installRenderHook(this);
      return result;
    };
  }

  const originalDraw = Renderer3D.prototype.draw;
  if (typeof originalDraw === 'function') {
    Renderer3D.prototype.draw = function drawWithDriveableFlyover(state, deltaSeconds, ...args) {
      if (this.lifeScene === 'road') {
        this._kanoFlyoverCurrentState = state;
        installRenderHook(this);
        syncApproachMotion(this, state, deltaSeconds);
        updateFork(this, state);
      } else {
        showForkBanner('');
      }
      return originalDraw.call(this, state, deltaSeconds, ...args);
    };
  }

  Object.defineProperty(Renderer3D.prototype, PATCH, { value: true, configurable: false });
  AUDIT.installed = true;
}

if (typeof window !== 'undefined') {
  window.kanoFlyoverDriveabilityAudit = () => {
    const renderer = window.__KANO_ACTIVE_RENDERER__ || window.renderer || null;
    const records = renderer?.kanoFlyoverApproachRecords || [];
    const flyovers = renderer?.flyovers || [];
    const activeIndex = renderer?._kanoFlyoverCurrentIndex ?? null;
    return {
      ...AUDIT,
      activeRenderer: Boolean(renderer),
      flyoverCount: flyovers.length,
      flyovers: flyovers.map((flyover, index) => ({
        index,
        modelPath: flyover?.userData?.modelPath || null,
        drivable: Boolean(flyover?.userData?.kanoDriveableFlyover && records.some((record) => record.index === index)),
        deckHeight: Number((records.find((record) => record.index === index)?.deckHeight || KANO_FLYOVER_DECK_HEIGHT).toFixed(2)),
        z: Number((flyover?.position?.z || 0).toFixed(2)),
        approachGroupVisible: Boolean(records.find((record) => record.index === index)?.group?.visible),
      })),
      playerHeight: Number((renderer?._kanoFlyoverLastRenderedHeight || 0).toFixed(3)),
      activeFlyoverIndex: activeIndex,
      trafficActorCount: renderer?.trafficActors?.size || 0,
      roundabouts: (renderer?.kanoRoundaboutActors || []).map((actor) => ({
        name: actor.name,
        visualOnly: true,
        branchDrivingEnabled: false,
      })),
      limitations: [
        'The flyover deck and ramps are visually driveable; the current game simulation still calculates collisions and progression on its signed linear road coordinate.',
        'Roundabout scenery remains visual-only. True roundabout exits require changing the protected game/renderer route simulation and steering model.',
        'Physical-phone and real-browser visuals are not verified by this source-level package.',
      ],
    };
  };
}
console.info('[Kano Life] Driveable KWANKWASIYYA flyover ramps and render-height adapter registered.');
