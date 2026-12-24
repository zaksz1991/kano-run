/**
 * Cosmetic skins on the player's keke (Phase 8): Sallah lights, Durbar pennants, Independence bunting, night underglow and the
 * rear nameplate. Purely visual: a few small meshes parented to the keke's visual pivot, so they move and lean with the body.
 * Nothing here reads or changes speed, fares, fuel or damage.
 *
 * What is equipped comes from `save.entitlements.equipped` (see KanoMonetization.mjs). The group is rebuilt only when that
 * choice, or the keke's pivot, changes, so a normal frame costs one string comparison. Every skin is 1 to 2 draw calls.
 * Loaded from KanoWorldPerformanceInstancingUpgrade.js, after the keke has arrived.
 */
import * as THREE from 'three';
import { KanoSceneUpgrade } from './KanoSceneUpgrade.js';
import { save } from './storage.js';
import { cleanEntitlements, NAMEPLATE_PHRASES } from './KanoMonetization.mjs';
import { bulbPositions, pennantAnchors, PENNANT_COLOURS, PLATE, GLOW } from './KanoKekeSkinLayout.mjs';

const PATCH_TAG = Symbol.for('kano.life.kekeSkins.v1');
const states = new WeakMap();
export const SKIN_GROUP_NAME = 'KANO_KEKE_SKIN';
const BULB_COLOURS = ['#ffd84a', '#3ddc84', '#ff5a4d', '#fff3c4'];

function bulbs() {
  const positions = bulbPositions();
  const group = new THREE.Group();
  const geometry = new THREE.SphereGeometry(0.032, 6, 4);
  const sets = [0, 1].map((phase) => {
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const mine = positions.filter((_, i) => i % 2 === phase);
    const mesh = new THREE.InstancedMesh(geometry, material, mine.length);
    const color = new THREE.Color();
    mine.forEach((p, i) => {
      mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p[0], p[1], p[2]));
      mesh.setColorAt(i, color.set(BULB_COLOURS[(i * 2 + phase) % BULB_COLOURS.length]));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.name = `KANO_SKIN_BULBS_${phase}`;
    group.add(mesh);
    return material;
  });
  return { group, tick: (t) => { sets[0].color.setScalar(Math.sin(t * 5) > 0 ? 1 : 0.3); sets[1].color.setScalar(Math.sin(t * 5) > 0 ? 0.3 : 1); } };
}

function pennants(accessory) {
  const palette = PENNANT_COLOURS[accessory];
  const anchors = pennantAnchors();
  const positions = [];
  const colours = [];
  const c = new THREE.Color();
  anchors.forEach((a, i) => {
    const [x, y, z] = a.at;
    c.set(palette[i % palette.length]);
    const half = 0.07;
    const drop = 0.2;
    // a triangle hanging from a cord: two top corners and a point below
    const alongX = a.facing === 'rear';
    const p = alongX
      ? [[x - half, y, z], [x + half, y, z], [x, y - drop, z]]
      : [[x, y, z - half], [x, y, z + half], [x, y - drop, z]];
    for (const v of p) { positions.push(v[0], v[1], v[2]); colours.push(c.r, c.g, c.b); }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  mesh.name = 'KANO_SKIN_PENNANTS';
  const group = new THREE.Group();
  group.add(mesh);
  return { group, tick: (t) => { mesh.rotation.z = Math.sin(t * 6) * 0.012; } };
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 64, 4, 32, 64, 62);
  grad.addColorStop(0, 'rgba(255,255,255,0.0)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function underglow() {
  const material = new THREE.MeshBasicMaterial({
    map: glowTexture(), color: 0x22d3ee, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(GLOW.width, GLOW.length), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, GLOW.y, GLOW.z);
  mesh.renderOrder = 2;
  mesh.name = 'KANO_SKIN_UNDERGLOW';
  const group = new THREE.Group();
  group.add(mesh);
  const a = new THREE.Color(0x22d3ee); const b = new THREE.Color(0xe040fb);
  return { group, tick: (t) => { material.color.copy(a).lerp(b, 0.5 + 0.5 * Math.sin(t * 0.9)); } };
}

function plate(phraseId, framed) {
  const phrase = NAMEPLATE_PHRASES.find((p) => p.id === phraseId);
  if (!phrase) return null;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 154;
  const g = c.getContext('2d');
  g.fillStyle = framed ? '#d4a017' : '#17402b';
  g.fillRect(0, 0, 512, 154);
  g.fillStyle = '#f4ecd0';
  const inset = framed ? 14 : 8;
  g.fillRect(inset, inset, 512 - inset * 2, 154 - inset * 2);
  g.fillStyle = '#17402b';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = 84;
  do { g.font = `900 ${size}px Arial, sans-serif`; size -= 4; } while (g.measureText(phrase.text).width > 440 && size > 28);
  g.fillText(phrase.text, 256, 80);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(PLATE.width, PLATE.height, PLATE.depth),
    [0x17402b, 0x17402b, 0x17402b, 0x17402b, 0x17402b, 0x17402b].map((col, i) => (i === 4
      ? new THREE.MeshBasicMaterial({ map: texture, toneMapped: false })
      : new THREE.MeshBasicMaterial({ color: col, toneMapped: false }))),
  );
  body.position.set(...PLATE.at);
  body.name = 'KANO_SKIN_NAMEPLATE';
  const group = new THREE.Group();
  group.add(body);
  return { group, tick: null };
}

function dispose(group) {
  group.traverse((o) => {
    if (o.geometry) o.geometry.dispose?.();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) { m.map?.dispose?.(); m.dispose?.(); }
  });
}

/** What the player has chosen, as a short string. Changes only when the choice does. */
export function equippedSignature(saveLike = save) {
  const eq = cleanEntitlements(saveLike && saveLike.entitlements).equipped;
  return `${eq.skin || '-'}|${eq.nameplate || '-'}|${eq.frame ? 'f' : '-'}`;
}

function build(saveLike) {
  const eq = cleanEntitlements(saveLike && saveLike.entitlements).equipped;
  const parts = [];
  if (eq.skin === 'skin-sallah-lights') parts.push(bulbs());
  if (eq.skin === 'skin-durbar-pennants') parts.push(pennants('durbar-pennants'));
  if (eq.skin === 'skin-independence-bunting') parts.push(pennants('independence-bunting'));
  if (eq.skin === 'skin-underglow') parts.push(underglow());
  if (eq.nameplate) { const p = plate(eq.nameplate, eq.frame); if (p) parts.push(p); }
  if (!parts.length) return null;
  const group = new THREE.Group();
  group.name = SKIN_GROUP_NAME;
  for (const part of parts) group.add(part.group);
  group.userData.ticks = parts.map((p) => p.tick).filter(Boolean);
  return group;
}

export function syncKekeSkins(renderer, saveLike = save) {
  const player = renderer && renderer.player;
  if (!player || renderer.disposed) return;
  const pivot = player.getObjectByName('KANO_KEKE_DYNAMICS_VISUAL_PIVOT');
  if (!pivot) return;
  let st = states.get(renderer);
  if (!st) { st = { sig: null, pivot: null, group: null }; states.set(renderer, st); }
  const sig = equippedSignature(saveLike);
  if (st.sig !== sig || st.pivot !== pivot || (st.group && st.group.parent !== pivot)) {
    if (st.group) { st.group.parent?.remove(st.group); dispose(st.group); st.group = null; }
    st.sig = sig; st.pivot = pivot;
    const group = build(saveLike);
    if (group) { pivot.add(group); st.group = group; }
  }
  if (st.group) {
    const t = performance.now() / 1000;
    for (const tick of st.group.userData.ticks) tick(t);
  }
}

if (KanoSceneUpgrade?.prototype && !KanoSceneUpgrade.prototype[PATCH_TAG]) {
  Object.defineProperty(KanoSceneUpgrade.prototype, PATCH_TAG, { value: true });
  const originalUpdate = KanoSceneUpgrade.prototype.update;
  if (typeof originalUpdate === 'function') {
    KanoSceneUpgrade.prototype.update = function updateWithKekeSkins(dt, state, ...args) {
      const result = originalUpdate.call(this, dt, state, ...args);
      try { syncKekeSkins(this.renderer); } catch (error) { console.warn('[Kano skins] skipped', error); }
      return result;
    };
  }
  const originalDispose = KanoSceneUpgrade.prototype.dispose;
  if (typeof originalDispose === 'function') {
    KanoSceneUpgrade.prototype.dispose = function disposeKekeSkins(...args) {
      const st = states.get(this.renderer);
      if (st && st.group) { st.group.parent?.remove(st.group); dispose(st.group); }
      states.delete(this.renderer);
      return originalDispose.apply(this, args);
    };
  }
}
