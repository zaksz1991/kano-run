/**
 * KANO LIFE — ADAPTIVE MOBILE QUALITY + WORLD LEVEL OF DETAIL
 *
 * Drop-in replacement for js/KanoAdaptiveQuality.js.
 * Keeps the constructor/update/setLevel/getDiagnostics/dispose API used by
 * js/main.js, while managing resolution and selectively culling distant,
 * decorative world actors when sustained low frame rate is detected.
 *
 * Gameplay-critical pickups, potholes, traffic state, the player keke, and
 * the separate life-scene dioramas are deliberately never culled by this file.
 */
import * as THREE from 'three';
import { getMobileTier, getMobileRatios, getMobileRenderBudget, getRenderSharpness } from './KanoDeviceTier.js';
import {
  buildAdaptiveQualityPlan,
  chooseAdaptiveQualityAction,
  classifyAdaptivePerformance,
} from './KanoAdaptiveQualityPolicy.js';
import { KanoSceneUpgrade } from './KanoSceneUpgrade.js';
import { KanoGLBAnimationManager } from './KanoAnimationTrafficUpgrade.js';

const clamp = (value, minimum, maximum) =>
  Math.max(minimum, Math.min(maximum, value));

const nowTime = () => globalThis.performance?.now?.() ?? Date.now();

const safeDevicePixelRatio = () => {
  const value = Number(globalThis.window?.devicePixelRatio) || 1;
  return Number.isFinite(value) && value > 0 ? value : 1;
};


// ============================================================
// REAL GLB MARKET CROWD + DIRECTION-SYNCHRONISED GAIT
// ============================================================
// The current market crowd is an InstancedMesh of featureless figures. The
// road-scroll update moves those figures along +Z/-Z, but their gait previously
// had no directional sign and their bodies never turned. This integration
// upgrades a small foreground pool with already-loaded character GLBs. Farther
// silhouettes remain instanced for mobile performance.

const KANO_CROWD_PATCH = Symbol.for('kano-life.real-model-crowd-direction.v1');
const KANO_CROWD_ANIMATION_PATCH = Symbol.for('kano-life.real-model-crowd-animation.v1');
const KANO_CHARACTER_KEYS = [
  'pedestrianWoman',
  'pedestrian',
  'passengerWoman',
  'passengerMan',
  'passenger',
];

function preferredCrowdModelKey(models, slotIndex) {
  const cache = models?.cache;
  if (!cache?.has) return null;
  const preferred = slotIndex % 2 === 0
    ? ['pedestrianWoman', 'passengerWoman', 'passenger', 'pedestrian', 'passengerMan']
    : ['pedestrian', 'passengerMan', 'passenger', 'pedestrianWoman', 'passengerWoman'];
  return preferred.find((key) => cache.has(key)) || null;
}

function disposeCrowdCharacter(root) {
  if (!root) return;
  root.parent?.remove(root);
  const materials = new Set();
  root.traverse?.((object) => {
    const list = Array.isArray(object.material)
      ? object.material
      : object.material
        ? [object.material]
        : [];
    for (const material of list) {
      if (!material || materials.has(material)) continue;
      materials.add(material);
      // ModelManager instances own cloned materials, but share cached GLB
      // geometry and textures. Dispose the clones only.
      material.dispose?.();
    }
  });
}

function installCrowdCharacter(instance, slotIndex, modelKey) {
  let actor = null;
  try {
    actor = instance.renderer?.models?.getInstance?.(modelKey) || null;
  } catch (error) {
    console.debug(`[Kano crowd] Could not clone ${modelKey}; retaining the lightweight crowd figure.`, error);
    return null;
  }
  if (!actor) return null;

  actor.name = `KANO_GLB_MARKET_PEDESTRIAN_${slotIndex}`;
  actor.userData.kanoModelCrowdActor = true;
  actor.userData.kanoCrowdSlot = slotIndex;
  actor.userData.kanoCrowdRole = 'walk';
  actor.traverse?.((object) => {
    if (!object.isMesh) return;
    object.castShadow = false;
    object.receiveShadow = false;
    object.frustumCulled = true;
  });
  instance.crowdRoot?.add(actor);
  return actor;
}

function reconcileModelledCrowd(instance, now = nowTime()) {
  if (!instance || instance.disposed || !instance.renderer?.models?.cache?.has) return;
  if (now - (instance._kanoCrowdLastReconcileAt || 0) < 900) return;
  instance._kanoCrowdLastReconcileAt = now;

  const models = instance.renderer.models;
  // KanoInteractionReliability owns the sole real-person crowd pool. This
  // patch still fixes procedural gait direction but must not clone a second
  // overlapping set of GLB pedestrians.
  const targetCount = 0;
  instance._kanoCrowdModelPool ||= new Map();
  instance._kanoModelledWalkerIndices ||= new Set();
  const pool = instance._kanoCrowdModelPool;

  for (let slot = 0; slot < targetCount; slot += 1) {
    const bestKey = preferredCrowdModelKey(models, slot);
    if (!bestKey) continue; // Keep current placeholders if no character has loaded.

    const current = pool.get(slot);
    if (current?.modelKey === bestKey && current.actor?.parent) continue;

    const actor = installCrowdCharacter(instance, slot, bestKey);
    if (!actor) continue;

    if (current?.actor) disposeCrowdCharacter(current.actor);
    pool.set(slot, { slotIndex: slot, modelKey: bestKey, actor, walkerIndex: null });
  }

  for (const [slot, record] of [...pool.entries()]) {
    if (slot >= targetCount || !record.actor) {
      disposeCrowdCharacter(record.actor);
      pool.delete(slot);
    }
  }

  const walkers = Array.isArray(instance.walkers) ? instance.walkers : [];
  const records = [...pool.values()].sort((a, b) => a.slotIndex - b.slotIndex);
  const assignedIndices = new Set(
    records.map((record) => record.walkerIndex).filter(Number.isInteger),
  );

  // Recycle a modelled foreground actor only after it has moved well into the
  // distance. The replacement is chosen from an unmodelled nearby walker, so
  // the costly GLBs remain concentrated where the driver can see them clearly.
  for (const record of records) {
    const currentWalker = walkers.find((walker) => walker.index === record.walkerIndex);
    if (currentWalker && currentWalker.z > (instance.mobile ? -48 : -58)) continue;

    const replacement = walkers
      .filter((walker) => !assignedIndices.has(walker.index) && walker.z > -31)
      .sort((a, b) => b.z - a.z)[0];

    if (replacement) {
      if (Number.isInteger(record.walkerIndex)) assignedIndices.delete(record.walkerIndex);
      record.walkerIndex = replacement.index;
      assignedIndices.add(replacement.index);
    } else if (!currentWalker) {
      record.walkerIndex = null;
    }
  }

  // Initial assignment: put each real model on a different near-road walker.
  for (const record of records) {
    if (Number.isInteger(record.walkerIndex) && walkers.some((walker) => walker.index === record.walkerIndex)) continue;
    const replacement = walkers
      .filter((walker) => !assignedIndices.has(walker.index))
      .sort((a, b) => b.z - a.z)[0];
    if (!replacement) continue;
    record.walkerIndex = replacement.index;
    assignedIndices.add(replacement.index);
  }

  instance._kanoModelledWalkerIndices = new Set(
    records.map((record) => record.walkerIndex).filter(Number.isInteger),
  );
}

function updateModelledCrowdActors(instance) {
  const pool = instance?._kanoCrowdModelPool;
  if (!pool?.size || !Array.isArray(instance.walkers)) return;
  for (const record of pool.values()) {
    const actor = record.actor;
    const walker = instance.walkers.find((candidate) => candidate.index === record.walkerIndex);
    if (!actor || !walker) {
      if (actor) actor.visible = false;
      continue;
    }
    actor.visible = true;
    const sway = Math.sin(instance.elapsed * 1.1 + walker.phase) * (walker.sway || 0.04);
    actor.position.set(walker.x + sway, 0, walker.z);
    // Character GLBs in this game use -Z as their default forward axis.
    // A walker whose Z coordinate increases therefore faces +Z (yaw = PI).
    actor.rotation.y = walker.direction > 0 ? Math.PI : 0;
    actor.userData.kanoCrowdWalkerIndex = walker.index;
  }
}

function patchedUpdateCrowdMatrices() {
  if (
    !Array.isArray(this.walkers) ||
    !this.walkers.length ||
    this.disposed ||
    !this.crowdTorso || !this.crowdHead || !this.crowdArms || !this.crowdLegs ||
    typeof this.writeMatrix !== 'function'
  ) {
    return;
  }

  // Road actor positions still advance every frame; only the decorative arm/
  // leg matrix uploads are capped to 15 Hz on mobile to reduce main-thread work.
  if (this.mobile) {
    const now = nowTime();
    if (now - (this._kanoCrowdMatricesAt || 0) < 1000 / 15) return;
    this._kanoCrowdMatricesAt = now;
  }

  reconcileModelledCrowd(this);
  updateModelledCrowdActors(this);
  const hidden = this._kanoModelledWalkerIndices || new Set();

  this.walkers.forEach((walker, index) => {
    const direction = Number(walker.direction) < 0 ? -1 : 1;
    const facingYaw = direction > 0 ? Math.PI : 0;
    const phase = this.elapsed * 6.8 * walker.speed + walker.phase;
    // Reverse the gait phase with the travel direction. This prevents the
    // procedural silhouette's feet cycling against its actual path.
    const step = Math.sin(phase) * 0.30 * direction;
    const stride = Math.cos(phase) * 0.22 * direction;
    const bob = Math.abs(step) * 0.035;
    const height = Number(walker.height) || 1;
    const x = walker.x + Math.sin(this.elapsed * 1.1 + walker.phase) * (walker.sway || 0.04);
    const z = walker.z;
    const scale = hidden.has(walker.index) ? 0.0001 : 1;

    this.writeMatrix(this.crowdTorso, index, x, 0.98 * height + bob, z, facingYaw, scale, height * scale, 0.90 * scale);
    this.writeMatrix(this.crowdHead, index, x, 1.58 * height + bob, z, facingYaw, scale, scale, 0.92 * scale);

    for (const side of [-1, 1]) {
      const partIndex = index * 2 + (side > 0 ? 1 : 0);
      const armRot = side * (0.10 + step * 0.45);
      this.writeMatrix(this.crowdArms, partIndex, x + side * 0.22, 1.02 * height + bob, z, facingYaw, scale, scale, scale);
      this.dummy.rotation.set(0, facingYaw, armRot);
      this.dummy.scale.set(scale, scale, scale);
      this.dummy.updateMatrix();
      this.crowdArms.setMatrixAt(partIndex, this.dummy.matrix);

      this.writeMatrix(this.crowdLegs, partIndex, x + side * 0.09, 0.44 * height, z, facingYaw, scale, scale, scale);
      this.dummy.rotation.set(stride * side, facingYaw, 0);
      this.dummy.scale.set(scale, scale, scale);
      this.dummy.updateMatrix();
      this.crowdLegs.setMatrixAt(partIndex, this.dummy.matrix);
    }
  });

  for (const mesh of [this.crowdTorso, this.crowdHead, this.crowdArms, this.crowdLegs]) {
    mesh.instanceMatrix.needsUpdate = true;
  }
}

function installRealCrowdPatch() {
  const scenePrototype = KanoSceneUpgrade?.prototype;
  if (scenePrototype && !scenePrototype[KANO_CROWD_PATCH]) {
    const originalBuild = scenePrototype.buildAmbientCrowd;
    const originalDispose = scenePrototype.dispose;
    scenePrototype.buildAmbientCrowd = function (...args) {
      this._kanoCrowdModelPool = new Map();
      this._kanoModelledWalkerIndices = new Set();
      this._kanoCrowdLastReconcileAt = 0;
      return originalBuild?.apply(this, args);
    };
    scenePrototype.updateCrowdMatrices = patchedUpdateCrowdMatrices;
    scenePrototype.dispose = function (...args) {
      for (const record of this._kanoCrowdModelPool?.values?.() || []) {
        disposeCrowdCharacter(record.actor);
      }
      this._kanoCrowdModelPool?.clear?.();
      this._kanoModelledWalkerIndices?.clear?.();
      return originalDispose?.apply(this, args);
    };
    Object.defineProperty(scenePrototype, KANO_CROWD_PATCH, { value: true });
    console.info('[Kano Life] Foreground crowd model upgrade installed; available GLBs will replace selected procedural figures.');
  }

  const animationPrototype = KanoGLBAnimationManager?.prototype;
  if (animationPrototype && !animationPrototype[KANO_CROWD_ANIMATION_PATCH]) {
    const originalCollect = animationPrototype.collectAnimatedRoots;
    animationPrototype.collectAnimatedRoots = function (...args) {
      const roots = originalCollect?.apply(this, args) || new Map();
      const crowdRoot = this.renderer?.scene?.getObjectByName?.('KANO_ANIMATED_MARKET_CROWD');
      crowdRoot?.traverse?.((object) => {
        if (
          object?.userData?.kanoModelCrowdActor &&
          object.userData.modelPath &&
          object.userData.modelKey &&
          KANO_CHARACTER_KEYS.includes(object.userData.modelKey)
        ) {
          roots.set(object, 'walk');
        }
      });
      return roots;
    };
    Object.defineProperty(animationPrototype, KANO_CROWD_ANIMATION_PATCH, { value: true });
  }
}

installRealCrowdPatch();

export class KanoAdaptiveQuality {
  constructor({ renderer, mobile = false, enabled = true } = {}) {
    if (
      !renderer?.renderer?.setPixelRatio ||
      !renderer?.renderer?.getPixelRatio
    ) {
      throw new TypeError(
        'KanoAdaptiveQuality requires a live Renderer3D instance.',
      );
    }

    this.renderer3d = renderer;
    this.webgl = renderer.renderer;
    this.mobile = Boolean(mobile);
    this.enabled = Boolean(enabled);
    this.disposed = false;

    this.originalRatio = Number(this.webgl.getPixelRatio()) || 1;
    this.deviceRatio = safeDevicePixelRatio();
    this.mobileTier = this.mobile ? getMobileTier() : 'desktop';
    const mobileRatios = this.mobile ? getMobileRatios(this.mobileTier) : null;
    const mobileRenderBudget = this.mobile ? getMobileRenderBudget(this.mobileTier) : null;

    // Start at a legible CSS-pixel scale. Under load, this controller lowers
    // decorative LOD and resolution gradually; it must not make the whole game
    // blurry just to keep a high frame-rate estimate in software-rendered tests.
    this.maximumRatio = this.mobile ? Math.min(mobileRatios.max, mobileRenderBudget.max) : 1.72;
    this.minimumRatio = this.mobile ? mobileRenderBudget.min : 0.84;
    this.startupRatio = this.mobile ? mobileRenderBudget.start : 1.30;
    this.maxSupportedRatio = Math.max(
      this.minimumRatio,
      Math.min(this.deviceRatio, this.maximumRatio),
    );
    this.baseRatio = this.maxSupportedRatio;

    // Last resort for weak phones: when every other step is used up and the phone still cannot keep up, the picture may
    // go slightly below 1 pixel per CSS pixel. Only on a low-tier phone, and only while the player's Sharpness is
    // Standard: choosing Sharp or Max means "do not blur my game".
    this.emergencyResolutionAllowed = this.mobile && this.mobileTier === 'low' && getRenderSharpness() === 'standard';
    this.emergencyResolutionFloor = this.emergencyResolutionAllowed ? 0.82 : null;

    this.plan = buildAdaptiveQualityPlan({
      baseRatio: this.baseRatio,
      minimumRatio: Math.min(this.baseRatio, this.minimumRatio),
      startupRatio: this.startupRatio,
      mobile: this.mobile,
      emergencyFloor: this.emergencyResolutionFloor,
    });
    this.minRatio = this.plan.minimumRatio;
    this.levels = this.plan.levels.length ? this.plan.levels : [this.baseRatio];
    this.lodDistances = this.plan.lodDistances;

    const targetStart = Math.min(this.baseRatio, this.plan.startupRatio);
    let startIndex = this.levels.findIndex(
      (ratio) => ratio <= targetStart + 0.01,
    );
    if (startIndex < 0) startIndex = this.levels.length - 1;

    this.levelIndex = startIndex;
    this.currentRatio = this.levels[this.levelIndex] ?? targetStart;
    this.currentLodDistance = this.distanceForLevel(this.levelIndex);

    // Frame sampling. Only frames that really were rendered count: a hidden tab, a long resume stall or a change of
    // game state must never be read as a slow phone.
    this.windowTime = 0;
    this.windowFrames = 0;
    this.lastFrameAt = null;
    this.stallRun = 0;
    this.frameTimeEma = 16.7;
    this.lastGameState = null;
    this.slowWindows = 0;
    this.fastWindows = 0;
    this.lastChangeAt = 0;
    this.lastFps = 60;
    this.lastTierEventAt = 0;
    this.lastLodUpdateAt = 0;

    this.worldPosition = new THREE.Vector3();
    this.cameraPosition = new THREE.Vector3();
    this.visibilityRecords = new Map();
    this.lodVisibilityStates = new Map();   // actor -> 'shown' | 'hidden' (distance hysteresis)
    this.characterActors = new Set();       // people picked up by the last scene scan
    this.hiddenWaiting = new Set();         // waiting passengers this controller hid by distance

    this.applyRatio(this.currentRatio);
    this.applySceneLod(true);
  }

  buildLevels() {
    return this.levels;
  }

  distanceForLevel(index) {
    if (index <= 0) return Infinity;
    const safeIndex = Math.min(index, this.lodDistances.length - 1);
    return this.lodDistances[safeIndex];
  }

  applyRatio(ratio) {
    if (this.disposed || !this.webgl) return false;
    const next = clamp(Number(ratio) || 1, this.minRatio, this.baseRatio);
    // Re-applying the SAME ratio rewrote canvas.width/height every ~1.2 s, which clears the canvas: the 'blinking while driving'.
    if (this.currentRatio && Math.abs(next - this.currentRatio) < 0.005) return true;
    // Every resolution change clears the canvas (the screen flashes the sky colour). Never do it while a run is
    // starting (models still loading make the first seconds slow) and not more than once every 40 s afterwards.
    if (this.currentRatio && typeof window !== 'undefined') {
      const game = window.kanoGame;
      const starting = game?.state === 'PLAY' && Number(game.s?.distance || 0) < 0.4;
      const recent = (typeof performance !== 'undefined' ? performance.now() : 0) - (this.lastRatioChangeAt || 0) < 40000;
      if (starting || (recent && this.lastRatioChangeAt)) return true;
    }
    try {
      this.lastRatioChangeAt = typeof performance !== 'undefined' ? performance.now() : 0;
      this.webgl.setPixelRatio(next);
      this.renderer3d?.resize?.();
      this.currentRatio = next;
      return true;
    } catch (error) {
      console.warn(
        '[Kano Life] adaptive render resolution change failed',
        error,
      );
      return false;
    }
  }

  getWorldPosition(actor) {
    if (!actor) return null;
    try {
      if (typeof actor.getWorldPosition === 'function') {
        actor.getWorldPosition(this.worldPosition);
        return this.worldPosition;
      }
      return actor.position || null;
    } catch {
      return actor.position || null;
    }
  }

  rememberVisibility(actor) {
    if (!actor || this.visibilityRecords.has(actor)) return;
    this.visibilityRecords.set(actor, actor.visible !== false);
  }

  setActorLodVisibility(actor, maxDistance, extraBuffer = 0) {
    if (!actor || actor.isInstancedMesh) return;
    this.rememberVisibility(actor);
    const originalVisible = this.visibilityRecords.get(actor);
    if (!originalVisible) {
      actor.visible = false;
      return;
    }

    if (!Number.isFinite(maxDistance)) {
      actor.visible = true;
      this.lodVisibilityStates.set(actor, 'shown');
      return;
    }

    const position = this.getWorldPosition(actor);
    if (!position || !Number.isFinite(position.z)) return;

    const camera = this.renderer3d?.camera;
    if (camera?.getWorldPosition) {
      camera.getWorldPosition(this.cameraPosition);
    } else {
      this.cameraPosition.copy(camera?.position || new THREE.Vector3(0, 0, 0));
    }

    const dx = Number(position.x || 0) - this.cameraPosition.x;
    const dz = Number(position.z || 0) - this.cameraPosition.z;
    const distance = Math.sqrt(dx * dx + dz * dz);
    const limit = maxDistance + extraBuffer;
    // Hysteresis: an actor hidden by distance has to come clearly inside the limit before it shows again, so something
    // sitting right at the edge does not flicker on and off while the road scrolls.
    const hysteresis = this.mobile ? 7 : 4;
    const wasHidden = this.lodVisibilityStates.get(actor) === 'hidden';
    const visible = wasHidden ? distance <= limit - hysteresis : distance <= limit;
    this.lodVisibilityStates.set(actor, visible ? 'shown' : 'hidden');
    actor.visible = visible;
  }

  /**
   * Waiting passengers: only the character model's draw visibility is managed, and only for a model this controller
   * hid itself. Whatever else the game does with the person (boarding, hiding, moving) is never overridden, and the
   * pickup zone's own simulation is never touched.
   */
  setWaitingPassengerLod(person, maxDistance) {
    if (!person) return;
    const position = this.getWorldPosition(person);
    if (!position || !Number.isFinite(position.z)) return;
    const camera = this.renderer3d?.camera;
    if (camera?.getWorldPosition) camera.getWorldPosition(this.cameraPosition);
    else this.cameraPosition.copy(camera?.position || new THREE.Vector3(0, 0, 0));
    const dx = Number(position.x || 0) - this.cameraPosition.x;
    const dz = Number(position.z || 0) - this.cameraPosition.z;
    const distance = Math.sqrt(dx * dx + dz * dz);
    const hysteresis = this.mobile ? 7 : 4;
    if (this.hiddenWaiting.has(person)) {
      if (!Number.isFinite(maxDistance) || distance <= maxDistance - hysteresis) {
        person.visible = true;
        this.hiddenWaiting.delete(person);
      }
    } else if (Number.isFinite(maxDistance) && distance > maxDistance && person.visible !== false) {
      person.visible = false;
      this.hiddenWaiting.add(person);
    }
  }

  restoreWaitingPassengers() {
    for (const person of this.hiddenWaiting) {
      try { person.visible = true; } catch { /* disposed */ }
    }
    this.hiddenWaiting.clear();
  }

  restoreRecordedVisibility() {
    for (const [actor, visible] of this.visibilityRecords) {
      if (!actor) continue;
      try {
        actor.visible = visible;
      } catch {
        // Scene objects can be disposed during a renderer transition.
      }
    }
    this.lodVisibilityStates.clear();
    this.restoreWaitingPassengers();
  }

  collectDecorativeActors() {
    const renderer = this.renderer3d;
    const actors = new Set();
    this.characterActors.clear();

    for (const slot of renderer?.buildingSlots || []) {
      if (slot?.actor) actors.add(slot.actor);
    }
    for (const slot of renderer?.roadProps || []) {
      if (slot?.actor) actors.add(slot.actor);
    }
    // Flyovers are gameplay, not decoration: hiding one while the keke is still climbing or driving on it
    // made the deck vanish under the player. Their visibility is owned by the flyover system alone.

    // Only distant pedestrian models are LOD-managed. Their saved positions
    // and game-state updates remain untouched; only visual draw visibility changes.
    for (const pedestrian of renderer?.pedestrians || []) {
      const actor = pedestrian?.actor;
      if (!actor) continue;
      if (
        pedestrian.usingModel ||
        pedestrian.kanoAmbientCrowd ||
        actor.userData?.kanoAmbientCrowd ||
        actor.userData?.modelPath
      ) {
        actors.add(actor);
      }
    }

    // People waiting at the kerb for a keke (real GLB models only; a placeholder is never touched).
    for (const zone of renderer?.zoneActors?.values?.() || []) {
      for (const person of zone?.userData?.waitingActors || []) {
        if (!person?.isObject3D) continue;
        if (person.userData?.modelManagerInstance || person.userData?.modelPath) {
          this.characterActors.add(person);
        }
      }
    }

    return actors;
  }

  applySceneLod(force = false) {
    if (this.disposed || !this.renderer3d) return;

    const renderer = this.renderer3d;
    const timestamp = nowTime();
    // A short cadence is enough because the road actors already have their own
    // update loop. Avoid adding per-frame scene traversal work on mobile.
    if (!force && timestamp - this.lastLodUpdateAt < 420) return;
    this.lastLodUpdateAt = timestamp;

    const isRoad = !renderer.lifeScene || renderer.lifeScene === 'road';
    if (!isRoad || renderer.world?.visible === false) {
      this.restoreRecordedVisibility();
      return;
    }

    const maxDistance = this.currentLodDistance;
    // On the deepest phone steps people are culled earlier too; at normal steps they stay visible out to 88 m.
    const deepMobileLod = this.mobile && Number.isFinite(maxDistance) && maxDistance <= 95;
    const pedestrianFloor = deepMobileLod ? 42 : 88;
    const pedestrianDistance = Number.isFinite(maxDistance)
      ? Math.max(pedestrianFloor, maxDistance - (this.mobile ? 18 : 4))
      : Infinity;

    const collected = this.collectDecorativeActors();
    for (const person of this.characterActors) this.setWaitingPassengerLod(person, pedestrianDistance);
    for (const person of this.hiddenWaiting) if (!this.characterActors.has(person)) { person.visible = true; this.hiddenWaiting.delete(person); }

    // Release actors that left the scene (a drive scrolls people and props in and out): holding them here would keep
    // every removed model alive for the rest of the session.
    for (const actor of this.visibilityRecords.keys()) {
      if (collected.has(actor)) continue;
      try { if (actor?.parent) actor.visible = this.visibilityRecords.get(actor); } catch { /* disposed */ }
      this.visibilityRecords.delete(actor);
      this.lodVisibilityStates.delete(actor);
    }
    for (const actor of this.lodVisibilityStates.keys()) {
      if (!collected.has(actor)) this.lodVisibilityStates.delete(actor);
    }

    for (const actor of collected) {
      if (this.characterActors.has(actor)) continue;
      const isCharacter = Boolean(
        actor.userData?.kanoAmbientCrowd ||
        actor.userData?.modelPath && /pedestrian|passenger|character/i.test(
          `${actor.userData?.characterType || ''} ${actor.userData?.modelPath || ''}`,
        ),
      );
      this.setActorLodVisibility(
        actor,
        isCharacter ? pedestrianDistance : maxDistance,
        isCharacter ? 0 : 8,
      );
    }

    // The player keke, traffic, pickups, fuel stops and potholes are deliberately
    // excluded from LOD, so gameplay and collision semantics cannot be altered.
  }

  /** Starts a fresh one-second sample. Used whenever the next frames would not describe normal play. */
  resetSample() {
    this.windowTime = 0;
    this.windowFrames = 0;
    this.stallRun = 0;
    this.slowWindows = 0;
    this.fastWindows = 0;
  }

  update(now = nowTime(), renderMode = '3D', gameState = 'PLAY') {
    if (
      this.disposed ||
      !this.enabled ||
      renderMode !== '3D' ||
      this.renderer3d?.disposed ||
      !this.webgl
    ) {
      return;
    }

    this.applySceneLod();

    // A hidden tab renders nothing, and the first frame after it comes back reports the whole time away as one frame.
    if (globalThis.document?.hidden) {
      this.lastFrameAt = null;
      this.resetSample();
      return;
    }
    const frameDelta = this.lastFrameAt === null ? NaN : now - this.lastFrameAt;
    this.lastFrameAt = now;
    // Only driving is measured: menus, pauses and scene changes have a different cost and must not move the quality level.
    if (this.lastGameState !== gameState) {
      this.lastGameState = gameState;
      this.resetSample();
      return;
    }
    if (!(frameDelta > 0)) return;

    if (frameDelta <= 250) {
      this.stallRun = 0;
    } else {
      // One long frame is a resume stall or a timer jump, not slow rendering. A phone that keeps producing them
      // (four in a row, under 4 fps) really is that slow, so those frames count.
      this.stallRun += 1;
      if (this.stallRun < 4) return;
    }
    this.frameTimeEma += (Math.min(frameDelta, 1000) - this.frameTimeEma) * 0.08;
    this.windowFrames += 1;
    this.windowTime += Math.min(frameDelta, 1000);
    if (this.windowTime < 1000) return;

    this.lastFps = (this.windowFrames * 1000) / this.windowTime;
    this.windowFrames = 0;
    this.windowTime = 0;

    if (gameState !== 'PLAY') {
      this.slowWindows = 0;
      this.fastWindows = 0;
      return;
    }

    const profile = classifyAdaptivePerformance(this.lastFps, { mobile: this.mobile });
    if (profile === 'critical' || profile === 'slow') {
      this.slowWindows += 1;
      this.fastWindows = 0;
    } else if (profile === 'headroom') {
      this.fastWindows += 1;
      this.slowWindows = 0;
    } else {
      this.slowWindows = Math.max(0, this.slowWindows - 1);
      this.fastWindows = 0;
    }

    const action = chooseAdaptiveQualityAction({
      fps: this.lastFps,
      slowWindows: this.slowWindows,
      fastWindows: this.fastWindows,
      sinceChangeMs: now - this.lastChangeAt,
      levelIndex: this.levelIndex,
      levelCount: this.levels.length,
      mobile: this.mobile,
    });
    if (action === 'reduce') this.setLevel(this.levelIndex + 1, now, 'performance');
    else if (action === 'restore') this.setLevel(this.levelIndex - 1, now, 'headroom');
    else if (Math.abs(this.currentRatio - this.levels[this.levelIndex]) > 0.01) {
      // The canvas may only be resized now and then (a resize clears the picture), so a level reached during a quick
      // run of steps can still be waiting for its resolution. Apply it as soon as that is allowed.
      this.applyRatio(this.levels[this.levelIndex]);
    }
  }

  setLevel(index, now = nowTime(), reason = 'manual') {
    const nextIndex = clamp(
      Math.floor(Number(index) || 0),
      0,
      this.levels.length - 1,
    );
    if (nextIndex === this.levelIndex) return false;
    if (!this.applyRatio(this.levels[nextIndex])) return false;

    this.levelIndex = nextIndex;
    this.currentLodDistance = this.distanceForLevel(nextIndex);
    this.lastChangeAt = now;
    this.slowWindows = 0;
    this.fastWindows = 0;
    this.applySceneLod(true);

    if (now - this.lastTierEventAt > 1000) {
      this.lastTierEventAt = now;
      try {
        globalThis.window?.dispatchEvent?.(
          new CustomEvent('kano:adaptive-quality', {
            detail: {
              ratio: this.currentRatio,
              level: this.levelIndex + 1,
              levels: this.levels.length,
              fps: Math.round(this.lastFps),
              reason,
              lodDistance: Number.isFinite(this.currentLodDistance)
                ? this.currentLodDistance
                : 'full',
            },
          }),
        );
      } catch {
        // Telemetry is optional; rendering must continue if unavailable.
      }
    }
    return true;
  }

  getDiagnostics() {
    return {
      enabled: this.enabled,
      fps: Math.round(this.lastFps),
      ratio: Number(this.currentRatio.toFixed(2)),
      level: this.levelIndex + 1,
      levels: this.levels.length,
      frameTimeMs: Number(this.frameTimeEma.toFixed(2)),
      qualityProfile: this.currentRatio < 1 ? 'emergency-resolution' : this.currentRatio < this.baseRatio - 0.01 ? 'reduced-resolution' : 'full-resolution',
      emergencyResolution: this.emergencyResolutionAllowed,
      minimumRatio: Number(this.minRatio.toFixed(2)),
      maximumRatio: Number(this.baseRatio.toFixed(2)),
      devicePixelRatio: Number(this.deviceRatio.toFixed(2)),
      lodDistance: Number.isFinite(this.currentLodDistance)
        ? this.currentLodDistance
        : 'full',
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.restoreRecordedVisibility();
    this.visibilityRecords.clear();
    this.lodVisibilityStates.clear();
    this.characterActors.clear();

    try {
      if (this.webgl && !this.renderer3d?.disposed) {
        this.webgl.setPixelRatio(this.originalRatio);
        this.renderer3d?.resize?.();
      }
    } catch {
      // Renderer may already have been destroyed after WebGL context loss.
    }

    this.renderer3d = null;
    this.webgl = null;
  }
}
