/**
 * Real people only: motorcycle riders (and no hand-built keke drivers).
 *
 * Several old scripts built riders and keke drivers out of capsules, spheres and
 * cylinders. This module hides every one of them and seats a person from the
 * project's own models (the Man GLB and its own "Sitting" animation) on each
 * motorcycle. The pose is evaluated once, so no animation mixer runs per person.
 *
 *   installRealPeople(webgl, getGame)   wraps one renderer's render() and, every
 *                                       few frames, finds generated riders and
 *                                       drivers, hides them and seats real people.
 *   mountRealRider                      seats one person on one motorcycle (also used by tests).
 *
 * The player's own keke driver is a person from the same model, seated by KanoSceneUpgrade.
 * Other kekes get no driver: the generated one is hidden and the seat stays empty.
 *
 * Nothing here ever draws a made-up person: when the Man model or its clips are
 * not loaded yet, the generated figure stays hidden and the seat is empty until
 * they arrive.
 */
import * as THREE from 'three';

const SCAN_EVERY = 20; // frames
const RIDER_NAMES = /^(Kano motorcycle rider|KANO_STEP101_SEATED_OKADA_RIDER)$/;
const DRIVER_RIG = 'KANO_KEKE_SEATED_DRIVER';
const PERSON_KEY = 'passengerMan';
const STANDING_HEIGHT = 1.72; // metres

let skeletonUtils = null;
let clipApi = null;
const clipCache = new Map();

async function loadDeps() {
  skeletonUtils ||= import('three/addons/utils/SkeletonUtils.js');
  clipApi ||= import('./KanoLifeRootCauseRepair.js');
  return Promise.all([skeletonUtils, clipApi]);
}

/** Pick the sitting clip out of a person's clips. */
export function pickSittingClip(clips) {
  const list = Array.isArray(clips) ? clips : [];
  return list.find((clip) => /sitting/i.test(clip?.name || ''))
    || list.find((clip) => /\bsit|seated/i.test(clip?.name || ''))
    || null;
}

async function sittingClipFor(path) {
  if (!path) return null;
  if (!clipCache.has(path)) {
    clipCache.set(path, loadDeps().then(([, api]) => api.embeddedClipsForPath(path)).then(pickSittingClip));
  }
  return clipCache.get(path);
}

/** One person from the project's models, with their own skeleton and materials. */
async function makeSeatedPerson(models, { height }) {
  const template = models?.cache?.get?.(PERSON_KEY);
  if (!template) return null;
  const clip = await sittingClipFor(template.userData?.modelPath);
  if (!clip) return null;
  const [utils] = await loadDeps();
  const model = utils.clone(template);
  model.userData.sharedGeometry = true;
  model.userData.modelManagerInstance = true;
  model.userData.modelKey = PERSON_KEY;
  model.userData.kanoRealRiderModel = true;
  model.traverse((object) => {
    if (!object.isMesh || !object.material) return;
    object.material = Array.isArray(object.material)
      ? object.material.map((material) => material?.clone() || material)
      : object.material.clone();
    object.castShadow = false;
    object.receiveShadow = false;
  });

  // Size the standing figure, then pose it. The pose is written into this
  // person's own bones once; the mixer is dropped without stop() so it stays.
  model.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
  if (!(size.y > 0.05)) return null;
  model.scale.multiplyScalar(height / size.y);
  // The "Sitting" clip starts standing and settles into the seat after a few
  // seconds, so read the pose from near its end (the very end would loop to 0).
  const mixer = new THREE.AnimationMixer(model);
  mixer.clipAction(clip).play();
  mixer.setTime(Math.max(0, (clip.duration || 0) * 0.97));
  model.updateMatrixWorld(true);
  return model;
}

/** Put the figure's hips at `hips` (in `parent`'s space) and face it along `yaw`. */
function seatAt(parent, model, hips, yaw) {
  const holder = new THREE.Group();
  holder.name = 'KANO_REAL_SEATED_PERSON';
  holder.rotation.y = yaw;
  holder.position.set(0, 0, 0);
  holder.add(model);
  parent.add(holder);
  parent.updateWorldMatrix(true, true);
  const bone = model.getObjectByName('Hips') || model.getObjectByName('Body');
  const at = new THREE.Vector3();
  if (bone) {
    bone.getWorldPosition(at);
    holder.worldToLocal(at);
    model.position.sub(at);
  }
  holder.position.copy(hips);
  return holder;
}

function visibleBox(root, skip) {
  const box = new THREE.Box3();
  const part = new THREE.Box3();
  root.updateWorldMatrix(true, true);
  root.traverseVisible((object) => {
    if (!object.isMesh || skip?.(object)) return;
    part.setFromObject(object);
    if (!part.isEmpty()) box.union(part);
  });
  return box;
}

function isInside(node, ancestor) {
  for (let n = node; n; n = n.parent) if (n === ancestor) return true;
  return false;
}

/** Seat a real person on a motorcycle. Resolves true once seated. */
export async function mountRealRider(models, bike, { seat } = {}) {
  if (!bike?.isObject3D || bike.userData.kanoRealRider || bike.userData.kanoRealRiderPending) return false;
  bike.userData.kanoRealRiderPending = true;
  try {
    const generated = (object) => object.userData?.kanoGeneratedPerson || isGeneratedPerson(object);
    const box = visibleBox(bike, generated);
    if (box.isEmpty()) return false;
    const size = box.getSize(new THREE.Vector3());
    const length = Math.max(size.x, size.z);
    const scale = bike.getWorldScale(new THREE.Vector3()).x || 1;
    const standing = STANDING_HEIGHT * THREE.MathUtils.clamp(length / 2.0, 0.8, 1.1) / scale;
    const model = await makeSeatedPerson(models, { height: standing });
    if (!model || !bike.parent) return false;

    // Where the hips go, in the bike's own space (it faces -z).
    const centre = bike.worldToLocal(box.getCenter(new THREE.Vector3()));
    const bottom = bike.worldToLocal(new THREE.Vector3(centre.x, box.min.y, centre.z)).y;
    const top = bike.worldToLocal(new THREE.Vector3(centre.x, box.max.y, centre.z)).y;
    const height = top - bottom;
    const lengthLocal = length / scale;
    const hips = seat
      ? seat.clone()
      : new THREE.Vector3(centre.x, bottom + Math.min(0.9 / scale, height * 0.66), centre.z + lengthLocal * 0.06);
    const holder = seatAt(bike, model, hips, Math.PI);
    holder.userData.kanoRealRider = true;
    bike.userData.kanoRealRider = holder;
    stats.ridersSeated += 1;
    return true;
  } catch (error) {
    stats.errors.push(String(error?.message || error).slice(0, 160));
    return false;
  } finally {
    bike.userData.kanoRealRiderPending = false;
  }
}

function isGeneratedPerson(object) {
  for (let n = object; n; n = n.parent) {
    if (n.userData?.kanoGeneratedPerson || RIDER_NAMES.test(n.name || '') || n.name === DRIVER_RIG) return true;
  }
  return false;
}

export const stats = { scans: 0, ridersHidden: 0, driversHidden: 0, ridersSeated: 0, driversSeated: 0, errors: [] };

/** Find generated people anywhere in the scene, hide them and seat real ones. */
export function sweepScene(scene, models, player) {
  stats.scans += 1;
  const riders = [];
  const rigs = [];
  scene.traverse((node) => {
    const name = node.name || '';
    if (RIDER_NAMES.test(name)) riders.push(node);
    else if (name === DRIVER_RIG) rigs.push(node);
  });

  for (const group of riders) {
    if (!group.userData.kanoGeneratedPerson) {
      group.userData.kanoGeneratedPerson = true;
      stats.ridersHidden += 1;
    }
    group.visible = false;
    const bike = group.parent;
    if (bike && !bike.userData.kanoRealRider) mountRealRider(models, bike);
  }
  for (const rig of rigs) {
    if (player && isInside(rig, player)) continue; // the player's own driver is handled by KanoSceneUpgrade
    if (!rig.userData.kanoGeneratedPerson) {
      rig.userData.kanoGeneratedPerson = true;
      stats.driversHidden += 1;
    }
    rig.visible = false;
  }
}

export function installRealPeople(webgl, getGame) {
  if (!webgl || typeof webgl.render !== 'function' || webgl.__kanoRealPeople) return;
  webgl.__kanoRealPeople = true;
  const original = webgl.render.bind(webgl);
  let frame = 0;
  let off = false;
  webgl.render = function kanoRealPeopleRender(scene, camera) {
    const game = !off && scene?.isScene ? getGame?.() : null;
    // Count only the game's own scene: other scenes (a preview, an overlay) must not eat the count.
    if (game && (!game.scene || scene === game.scene) && ++frame % SCAN_EVERY === 0) {
      try {
        if (game.models) sweepScene(scene, game.models, game.player);
      } catch (error) {
        off = true;
        stats.errors.push(String(error?.message || error).slice(0, 160));
        console.warn('[Kano real people] stopped', error);
      }
    }
    return original(scene, camera);
  };
  if (typeof window !== 'undefined') window.kanoRealPeople = stats;
}
