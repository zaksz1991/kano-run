/**
 * RuffNeck advertising signs on the street's existing buildings.
 *
 * A few projecting "blade" signs hang on the road-facing wall of buildings that are already in the street, high above the
 * pavement and clear of the road, turned to face the oncoming driver like the shop signs of a real commercial street. They show the
 * same 20 pictures as the roadside boards (/assets/ads/), are shared with them through KanoRoadsideAdsUpgrade.js, and never show
 * the same message as another sign at the same time. Each sign follows its building: when the building scrolls round to the far end
 * of the street the sign changes to the next advertisement.
 *
 * Phones get 3 signs (one draw call each), desktop 6. This module is loaded by the boards' module after the ads list has arrived.
 * It also puts the new advertisements on the five RuffNeck signboards the street already had (the yellow/green "RUFFNECK
 * ENTERTAINMENT / RUFFNECK LEARN" boards that stand beside the road), instead of leaving them behind the new boards. Those boards
 * keep their place, post and frame; only the picture changes, and the board grows to the 2:1 shape of the pictures.
 * It changes no building, road, vehicle or game rule: a sign is one flat plane beside an existing wall.
 */
import * as THREE from 'three';
import { registerAdsFrameHook, adTexture, nextFreeAd, onAdPicture, adsAreReady } from './KanoRoadsideAdsUpgrade.js';

const SIGN_W = 2.9;
const SIGN_H = 1.45;
const states = new WeakMap();
const _box = new THREE.Box3();
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function measure(panel, actor) {
  const sig = `${actor.position.x.toFixed(2)}|${actor.scale.x.toFixed(2)}|${actor.scale.y.toFixed(2)}|${actor.children.length}`;
  if (panel.cache && panel.cache.sig === sig && panel.cache.actor === actor) return panel.cache;
  actor.updateMatrixWorld(true);
  _box.setFromObject(actor);
  if (!Number.isFinite(_box.min.x) || !Number.isFinite(_box.max.z)) return null;
  panel.cache = {
    sig,
    actor,
    faceX: panel.side > 0 ? _box.min.x : _box.max.x, // the wall that looks at the road
    height: _box.max.y,
    zOff: (_box.min.z + _box.max.z) / 2 - actor.position.z,
  };
  return panel.cache;
}

function pickSlots(renderer) {
  const picks = [];
  const wanted = renderer.mobile ? { 1: 2, '-1': 1 } : { 1: 3, '-1': 3 };
  for (const side of [1, -1]) {
    const list = (renderer.buildingSlots || []).filter((s) => (s.side < 0 ? -1 : 1) === side && s.replaced && s.actor?.userData?.modelPath);
    const n = wanted[side];
    if (list.length < n + 1) return null; // wait until the street's own models are in
    for (let k = 0; k < n; k += 1) picks.push({ slot: list[Math.floor(((k + 0.5) * list.length) / n)], side });
  }
  return picks;
}

function build(renderer) {
  const picks = pickSlots(renderer);
  if (!picks) return null;
  const group = new THREE.Group();
  group.name = 'KANO_RUFFNECK_WALL_ADS';
  const panels = picks.map(({ slot, side }, i) => {
    const owner = `wall${i}`;
    const skin = nextFreeAd(owner, 4 + i * 5, 1);
    const material = new THREE.MeshBasicMaterial({ map: adTexture(owner, skin, 1), toneMapped: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SIGN_W, SIGN_H), material);
    mesh.name = 'ruffneck_wall_ad';
    mesh.visible = false;
    // keep the sign a mesh of its own (the phone scenery merge would bake signs that share a picture into one) and at its stated size
    mesh.userData.kanoKeepLive = true;
    mesh.userData.kanoSignBoosted = true;
    group.add(mesh);
    let backing = null;
    if (!renderer.mobile) {
      backing = new THREE.Mesh(new THREE.PlaneGeometry(SIGN_W + 0.16, SIGN_H + 0.16), new THREE.MeshBasicMaterial({ color: 0x06142f }));
      backing.userData.kanoKeepLive = true;
      backing.visible = false;
      group.add(backing);
    }
    return { slot, side, owner, skin, mesh, backing, cache: null, lastZ: undefined };
  });
  renderer.world.add(group);
  return { group, panels };
}

/** The street's existing RuffNeck signboards (3.12 x 0.91 picture on a 3.3 x 1.05 frame, built by Renderer3D.addBillboard). */
function findOldBoards(renderer) {
  const found = [];
  for (const group of renderer.world.children) {
    if (!group?.isGroup || /^KANO_/.test(group.name || '')) continue;
    let face = null; let frame = null;
    for (const child of group.children) {
      const g = child.geometry;
      if (!child.isMesh || !g?.parameters) continue;
      if (g.type === 'PlaneGeometry' && g.parameters.width === 3.12 && g.parameters.height === 0.91) face = child;
      else if (g.type === 'BoxGeometry' && g.parameters.width === 3.3 && g.parameters.height === 1.05) frame = child;
    }
    // on phones the frame (a plain box) may already be merged into the scenery; the picture is then simply drawn over it
    if (face && !face.userData.kanoRuffneckAdopted) found.push({ group, face, frame });
  }
  return found;
}

function adoptOldBoards(renderer, st) {
  for (const old of findOldBoards(renderer)) {
    const i = st.adopted.length;
    const owner = `old${i}`;
    const skin = nextFreeAd(owner, 9 + i * 4, 1);
    const { face, frame } = old;
    const previous = face.material.map;
    face.material.map = adTexture(owner, skin, 1);
    face.material.needsUpdate = true;
    if (previous && previous !== face.material.map && typeof previous.dispose === 'function') previous.dispose();
    // the pictures are 2:1: make the face (and the frame behind it) that shape. A fixed size, whether or not the sign-clarity pass
    // had already enlarged the face, and growing upward so the post still meets the frame.
    const faceW = 3.8; const faceH = faceW / 2;
    face.scale.set(faceW / 3.12, faceH / 0.91, 1);
    if (frame) frame.scale.set((faceW + 0.18) / 3.3, (faceH + 0.18) / 1.05, 1);
    const shift = (faceH + 0.18) / 2 - 1.05 / 2;
    face.position.y = shift;
    if (frame) frame.position.y = shift;
    face.userData.kanoSignBoosted = true;
    face.userData.kanoKeepLive = true;
    if (frame) frame.userData.kanoKeepLive = true;
    face.userData.kanoRuffneckAdopted = true;
    st.adopted.push({ owner, skin, face });
  }
}

function frame(renderer, dt, snap, road) {
  if (!renderer?.world || !adsAreReady()) return;
  let st = states.get(renderer);
  if (!st) {
    if (!road) return;
    st = build(renderer);
    if (!st) return;
    st.adopted = [];
    states.set(renderer, st);
    onAdPicture((skin) => {
      const s = states.get(renderer);
      if (!s) return;
      for (const p of s.panels) { p.mapDirty = true; }
      for (const o of s.adopted) { o.face.material.map = adTexture(o.owner, o.skin, 1); o.face.material.needsUpdate = true; }
    });
  }
  if (!st.adoptedAt || now() - st.adoptedAt > 4000) { st.adoptedAt = now(); adoptOldBoards(renderer, st); }
  st.group.visible = road && !(window.kanoFrameGovernorLevel >= 3);
  if (!st.group.visible) return;
  for (const panel of st.panels) {
    const actor = panel.slot.actor;
    const live = panel.slot.replaced && actor && actor.visible !== false && actor.userData?.modelPath;
    const f = live ? measure(panel, actor) : null;
    if (!f) { panel.mesh.visible = false; if (panel.backing) panel.backing.visible = false; continue; }
    const z = actor.position.z + f.zOff;
    if (panel.lastZ !== undefined && Math.abs(z - panel.lastZ) > 40) {
      // the building has scrolled round to the far end: this sign now shows the next advertisement
      panel.skin = nextFreeAd(panel.owner, panel.skin + 1, 1);
      panel.mapDirty = true;
    }
    panel.lastZ = z;
    if (panel.mapDirty) {
      panel.mapDirty = false;
      panel.mesh.material.map = adTexture(panel.owner, panel.skin, 1);
      panel.mesh.material.needsUpdate = true;
    }
    // the sign hangs out from the wall over the pavement (x 5.9 to 8.7), above head height, facing the driver
    const x = f.faceX - panel.side * (SIGN_W / 2 + 0.05);
    const y = Math.min(4.3, Math.max(3.1, f.height * 0.62));
    panel.mesh.position.set(x, y, z);
    panel.mesh.visible = true;
    if (panel.backing) { panel.backing.position.set(x, y, z - 0.03); panel.backing.visible = true; }
  }
}

registerAdsFrameHook(frame);
