import { kanoLateBoundMethod } from './KanoLateBound.js';
import * as THREE from 'three';
import { createGLTFLoader } from './createGLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import {
  KANO_CHARACTER_STATIC_POSE_ENTER_DISTANCE,
  KANO_CHARACTER_STATIC_POSE_EXIT_DISTANCE,
  restoreSkinnedCharacterPose,
  updateSkinnedCharacterRenderLodState,
} from './KanoSkinnedCharacterRenderLOD.js';

const CHARACTER_KEYS = new Set([
  'passenger',
  'passengerWoman',
  'passengerMan',
  'passengerVIP',
  'security',
  'pedestrian',
  'pedestrianWoman',
]);

const PEDESTRIAN_MODEL_KEYS = [
  'pedestrianWoman',
  'pedestrian',
  'passengerWoman',
  'passengerMan',
  'passenger',
];

// Role-appropriate fallback order. The renderer's pedestrian index selects a
// preferred archetype, and this list supplies an already-loaded alternative
// only when that preferred model is unavailable.
const CHARACTER_FALLBACKS = {
  pedestrianWoman: [
    'pedestrianWoman', 'passengerWoman', 'pedestrian', 'passenger', 'passengerMan',
  ],
  pedestrian: [
    'pedestrian', 'passengerMan', 'passenger', 'pedestrianWoman', 'passengerWoman',
  ],
  passengerWoman: [
    'passengerWoman', 'pedestrianWoman', 'passenger', 'pedestrian', 'passengerMan',
  ],
  passengerMan: [
    'passengerMan', 'pedestrian', 'passenger', 'passengerWoman', 'pedestrianWoman',
  ],
  passenger: [
    'passenger', 'passengerMan', 'passengerWoman', 'pedestrian', 'pedestrianWoman',
  ],
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
// Mobile scenes can add/remove actors at runtime. Rebuild the animated-root
// inventory at 8 Hz instead of traversing every character hierarchy each frame.
const MOBILE_ANIMATION_ROOT_DISCOVERY_INTERVAL = 0.12;
// Recheck camera distance periodically; distant decorative rigs can animate at a lower cadence.
const MOBILE_ANIMATION_DISTANCE_CHECK_INTERVAL = 0.12;
const rand = (min, max) => min + Math.random() * (max - min);
const choose = (items) => items[Math.floor(Math.random() * items.length)];

function isCharacterModel(root) {
  return Boolean(root && CHARACTER_KEYS.has(root.userData?.modelKey));
}

function safeUrlForModel(relativePath) {
  const encodedPath = String(relativePath)
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  return new URL(`/assets/models/${encodedPath}`, window.location.origin).href;
}

function disposeTemporaryGLTFScene(root) {
  if (!root) return;

  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();

  root.traverse((object) => {
    if (object.geometry && !geometries.has(object.geometry)) {
      geometries.add(object.geometry);
      object.geometry.dispose();
    }

    const list = Array.isArray(object.material)
      ? object.material
      : object.material
        ? [object.material]
        : [];

    for (const material of list) {
      if (!material || materials.has(material)) continue;
      materials.add(material);

      for (const value of Object.values(material)) {
        if (value?.isTexture && !textures.has(value)) {
          textures.add(value);
          value.dispose();
        }
      }

      material.dispose();
    }
  });
}

/** Dispose a detached placeholder or model instance without destroying cached
 * GLB geometry/textures shared by other pedestrians or passengers. */
function disposeRemovedCharacter(root) {
  if (!root) return;

  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();

  const visit = (object, inheritedShared = false) => {
    const shared = inheritedShared ||
      object.userData?.sharedGeometry === true ||
      object.userData?.modelManagerInstance === true;

    if (object.geometry && (!shared || object.geometry.userData?.kanoOwnedGeometry === true) && !geometries.has(object.geometry)) {
      geometries.add(object.geometry);
      object.geometry.dispose?.();
    }

    const list = Array.isArray(object.material)
      ? object.material
      : object.material
        ? [object.material]
        : [];

    for (const material of list) {
      if (!material || materials.has(material)) continue;
      materials.add(material);

      if (!shared) {
        for (const value of Object.values(material)) {
          if (value?.isTexture && !textures.has(value)) {
            textures.add(value);
            value.dispose?.();
          }
        }
      }

      // Skeleton-safe clones receive independent materials, so their materials
      // can be disposed even when their geometry and textures are shared.
      material.dispose?.();
    }

    for (const child of object.children || []) visit(child, shared);
  };

  visit(root);
}

/**
 * Runtime add-on for safer animated character clones and lane-aware traffic.
 * Game remains authoritative for traffic movement, collision, fares, fuel,
 * vehicle condition and score. This module only directs traffic archetypes,
 * upgrades character fallback selection and advances available GLB clips.
 */
const KANO_PEOPLE_VARIANTS = {
  pedestrianWoman: 'hijabWomanA',
  passengerWoman: 'hijabWomanA',
  pedestrian: 'hausaMan',
  passengerMan: 'hausaMan',
};

export class KanoTrafficDirector {
  constructor({ game, mobile = false } = {}) {
    if (!game?.s) {
      throw new TypeError('KanoTrafficDirector requires an initialized Game instance.');
    }

    this.game = game;
    this.mobile = Boolean(mobile);
    this.elapsed = 0;
    this.disposed = false;
    this.originalSpawnTraffic = null;
    this.spawnWrapper = null;

    this.install();
  }

  install() {
    const game = this.game;
    const originalSpawn = kanoLateBoundMethod(game, 'spawnTraffic');

    if (typeof originalSpawn === 'function') {
      this.originalSpawnTraffic = originalSpawn;
      const director = this;

      this.spawnWrapper = function (...args) {
        const existing = new Set((this.s?.traffic || []).map((vehicle) => vehicle.id));
        const result = originalSpawn.apply(this, args);

        for (const vehicle of this.s?.traffic || []) {
          if (!existing.has(vehicle.id) && !vehicle.aiArchetype) {
            director.configureVehicle(vehicle);
          }
        }

        return result;
      };

      game.spawnTraffic = this.spawnWrapper;
    }

    // Game creates its first traffic pool before main.js constructs this
    // director, so configure that pool explicitly.
    for (const vehicle of game.s.traffic || []) {
      this.configureVehicle(vehicle);
    }
  }

  configureVehicle(vehicle) {
    if (!vehicle || vehicle.aiArchetype) return vehicle;

    const roll = Math.random();
    let type;
    let archetype;

    // Kano street traffic: mostly kekes and cars. The only two-wheeler model supplied (okada.glb / motorcycle.glb)
    // is a BICYCLE, so those are occasional slow cyclists. No bus model has been supplied, so no buses.
    if (roll < 0.46) {
      type = 'keke';
      archetype = 'keke';
    } else if (roll < 0.60) {
      type = 'motorcycle';
      archetype = 'okada';
    } else if (roll < 0.58) {
      type = 'bus';
      archetype = 'danfo';
    } else if (roll < 0.63) {
      type = 'truck';
      archetype = 'danfo';
    } else {
      type = choose(['car', 'taxi', 'suv']);
      archetype = 'car';
    }

    vehicle.type = type;
    vehicle.aiArchetype = archetype;
    vehicle.aiPhase = rand(0, Math.PI * 2);
    vehicle.aiClock = rand(0, 7);
    vehicle.aiLaneChangeCooldown = rand(1.2, 3.2);
    vehicle.aiBaseLane = Number.isFinite(vehicle.lane)
      ? Math.round(vehicle.lane)
      : Math.floor(rand(0, 3));
    vehicle.lane = vehicle.aiBaseLane;
    vehicle.aiTargetLane = vehicle.aiBaseLane;
    vehicle.aiBaseSpeed = this.baseSpeedFor(archetype, vehicle.direction);
    vehicle.speedKmh = vehicle.aiBaseSpeed;
    vehicle.aiBlockingWidth = archetype === 'danfo'
      ? 0.58
      : archetype === 'keke'
        ? 0.25
        : 0.32;

    // Lane 0 is opposing flow in two-way mode. Keep oncoming traffic there.
    if (vehicle.direction === -1) {
      vehicle.aiBaseLane = 0;
      vehicle.aiTargetLane = 0;
      vehicle.lane = 0;
    } else if (this.game.s.roadMode === 'twoway') {
      vehicle.aiBaseLane = clamp(vehicle.aiBaseLane, 1, 2);
      vehicle.aiTargetLane = vehicle.aiBaseLane;
      vehicle.lane = vehicle.aiBaseLane;
    }

    return vehicle;
  }

  baseSpeedFor(archetype, direction = 1) {
    if (archetype === 'okada') return rand(18, 30);
    if (archetype === 'danfo') return rand(15, 24);
    if (archetype === 'keke') return rand(17, 30);
    return rand(22, 39);
  }

  getAllowedLanes(vehicle) {
    if (vehicle.direction === -1) return [0];
    return this.game.s.roadMode === 'twoway'
      ? [1, 2]
      : [0, 1, 2];
  }

  trafficAhead(vehicle) {
    const pool = this.game.s.traffic || [];
    let closest = null;
    let closestGap = Infinity;

    for (const other of pool) {
      if (other === vehicle || other.direction !== vehicle.direction) continue;
      if (Math.abs((other.lane ?? 0) - (vehicle.lane ?? 0)) > 0.38) continue;

      const gap = (Number(other.depth) || 0) - (Number(vehicle.depth) || 0);
      if (gap > 0.015 && gap < 0.23 && gap < closestGap) {
        closest = other;
        closestGap = gap;
      }
    }

    return closest ? { vehicle: closest, gap: closestGap } : null;
  }

  laneIsClear(vehicle, lane) {
    for (const other of this.game.s.traffic || []) {
      if (other === vehicle || other.direction !== vehicle.direction) continue;
      if (Math.abs((other.lane ?? 0) - lane) > 0.42) continue;
      if (Math.abs((other.depth ?? 0) - (vehicle.depth ?? 0)) < 0.14) return false;
    }
    return true;
  }

  update(deltaSeconds) {
    if (this.disposed || !this.game?.s) return;

    const dt = clamp(Number(deltaSeconds) || 0, 0, 0.05);
    this.elapsed += dt;

    if (this.game.state !== 'PLAY' || this.game.s.event) return;

    for (const vehicle of this.game.s.traffic || []) {
      this.configureVehicle(vehicle);
      vehicle.aiClock = (vehicle.aiClock || 0) + dt;
      vehicle.aiLaneChangeCooldown = Math.max(
        0,
        (vehicle.aiLaneChangeCooldown || 0) - dt,
      );

      const archetype = vehicle.aiArchetype;
      const allowedLanes = this.getAllowedLanes(vehicle);
      const ahead = this.trafficAhead(vehicle);
      let target = Number.isFinite(vehicle.aiTargetLane)
        ? vehicle.aiTargetLane
        : vehicle.aiBaseLane;

      if (archetype === 'okada') {
        if (
          ahead &&
          vehicle.aiLaneChangeCooldown <= 0 &&
          vehicle.direction !== -1
        ) {
          const alternatives = allowedLanes.filter((lane) =>
            lane !== Math.round(vehicle.aiTargetLane) && this.laneIsClear(vehicle, lane),
          );

          if (alternatives.length) {
            target = choose(alternatives);
            vehicle.aiTargetLane = target;
            vehicle.aiLaneChangeCooldown = rand(1.7, 3.6);
          }
        }

        const weave = vehicle.direction === -1
          ? 0
          : Math.sin(vehicle.aiClock * 2.2 + vehicle.aiPhase) * 0.075;

        target = clamp(
          target + weave,
          Math.min(...allowedLanes),
          Math.max(...allowedLanes),
        );
        vehicle.lane += (target - vehicle.lane) * Math.min(1, dt * 1.25);
        vehicle.speedKmh = vehicle.aiBaseSpeed + Math.sin(vehicle.aiClock * 0.8 + vehicle.aiPhase) * 2.8;
      } else if (archetype === 'danfo') {
        target = vehicle.aiBaseLane;
        vehicle.lane += (target - vehicle.lane) * Math.min(1, dt * 2.2);
        vehicle.speedKmh = vehicle.aiBaseSpeed + Math.sin(vehicle.aiClock * 0.24 + vehicle.aiPhase) * 0.8;
      } else if (archetype === 'keke') {
        target = vehicle.aiBaseLane;
        vehicle.lane += (target - vehicle.lane) * Math.min(1, dt * 1.6);
        vehicle.speedKmh = vehicle.aiBaseSpeed + Math.sin(vehicle.aiClock * 0.38 + vehicle.aiPhase) * 1.5;
      } else {
        if (ahead && ahead.gap < 0.09) {
          vehicle.speedKmh = Math.min(
            vehicle.aiBaseSpeed,
            ahead.vehicle.speedKmh || vehicle.aiBaseSpeed,
          );
        } else {
          vehicle.speedKmh = vehicle.aiBaseSpeed + Math.sin(vehicle.aiClock * 0.31 + vehicle.aiPhase) * 1.7;
        }

        target = vehicle.aiBaseLane;
        vehicle.lane += (target - vehicle.lane) * Math.min(1, dt * 1.8);
      }

      vehicle.speedKmh = clamp(Number(vehicle.speedKmh) || 0, 8, 52);
      vehicle.lane = clamp(
        Number(vehicle.lane) || 0,
        Math.min(...allowedLanes),
        Math.max(...allowedLanes),
      );
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;

    if (this.originalSpawnTraffic && this.game.spawnTraffic === this.spawnWrapper) {
      this.game.spawnTraffic = this.originalSpawnTraffic;
    }
  }
}

/**
 * Animates GLB character clips, uses skeleton-safe model instances, and fixes
 * the renderer's one-choice-only pedestrian upgrade so an available GLB is
 * used when a preferred character asset is missing. Existing game physics and
 * rendering remain authoritative.
 */
export class KanoGLBAnimationManager {
  constructor({ renderer, models, mobile = false, debug = false } = {}) {
    if (!renderer || !models) {
      throw new TypeError('KanoGLBAnimationManager requires renderer and models.');
    }

    this.renderer = renderer;
    this.models = models;
    this.mobile = Boolean(mobile);
    this.debug = Boolean(debug);
    this.disposed = false;
    this.elapsed = 0;
    this.loader = createGLTFLoader();
    this.clipPromises = new Map();
    this.mixers = new Map();
    this.lastActiveRoots = new Set();
    // No-clip idle characters have no mixer entry; their far-distance (static pose) state lives here, keyed by root.
    this.fallbackLodStates = new Map();
    this.cachedActiveRoots = null;
    this.lastRootDiscoveryElapsed = -Infinity;
    this._mobileAnimationWorldPosition = new THREE.Vector3();
    this.originalGetInstance = models.getInstance;
    this.getInstanceWrapper = null;
    this.originalUpgradePedestrians = null;
    this.upgradePedestriansWrapper = null;
    this.originalSyncZones = null;
    this.syncZonesWrapper = null;

    if (typeof window !== 'undefined') window.__KANO_GLB_ANIMATION_MANAGER__ = this;   // read by the Performance Lab

    this.installSkeletonSafeCloning();
    this.installPedestrianModelFallbacks();
    this.installRoadsidePassengerModelFallbacks();
  }

  installSkeletonSafeCloning() {
    const manager = this;
    const original = this.originalGetInstance;
    if (typeof original !== 'function') return;

    this.getInstanceWrapper = function (key) {
      if (!CHARACTER_KEYS.has(key)) {
        return original.call(this, key);
      }

      if (this.disposed) return null;
      // Kano street people: alternate the plain model with the hijab woman / Hausa kaftan man when they are loaded.
      const kanoVariant = KANO_PEOPLE_VARIANTS[key];
      if (kanoVariant && this.cache?.has(kanoVariant)) {
        this.__kanoPeopleTurn = (this.__kanoPeopleTurn || 0) + 1;
        if (this.__kanoPeopleTurn % 2 === 0) key = kanoVariant;
      }
      const template = this.cache?.get(key);
      if (!template) return null;

      let clone;
      try {
        clone = cloneSkeleton(template);
      } catch (error) {
        if (manager.debug) {
          console.warn(
            `[Kano animation] skeleton-safe clone failed for ${key}; using standard clone`,
            error,
          );
        }
        return original.call(this, key);
      }

      clone.userData.sharedGeometry = true;
      clone.userData.modelManagerInstance = true;
      clone.userData.modelKey = key;
      clone.userData.modelPath = template.userData.modelPath;
      clone.userData.targetHeight = template.userData.targetHeight;

      // Independent materials, shared cached geometry/textures.
      clone.traverse((object) => {
        if (!object.isMesh || !object.material) return;
        object.material = Array.isArray(object.material)
          ? object.material.map((material) => material?.clone() || material)
          : object.material.clone();
      });

      if (key === 'hausaMan') {
        const ROBES = [0xf4f1e6, 0xe9e2cf, 0x9fc3d8, 0xc9c4b8, 0xb89e78, 0x8fa89a, 0xffffff];
        const robe = ROBES[Math.floor(Math.random() * ROBES.length)];
        clone.traverse((o) => {
          const c = o.isMesh && !Array.isArray(o.material) ? o.material?.color : null;
          if (c && c.g > c.r * 1.08 && c.g > c.b * 1.0) c.setHex(robe);   // repaint the green kaftan only, not skin or cap
        });
      }

      return clone;
    };

    this.models.getInstance = this.getInstanceWrapper;
  }

  installPedestrianModelFallbacks() {
    const renderer = this.renderer;
    if (typeof renderer.upgradePedestrians !== 'function') return;

    this.originalUpgradePedestrians = renderer.upgradePedestrians;
    const manager = this;

    this.upgradePedestriansWrapper = function (...args) {
      const modelCache = manager.models?.cache;

      for (const pedestrian of this.pedestrians || []) {
        if (!pedestrian || pedestrian.usingModel) continue;

        const initialIndex = Number.isInteger(pedestrian.preferredModelIndex)
          ? pedestrian.preferredModelIndex
          : Number.isInteger(pedestrian.index)
            ? pedestrian.index % PEDESTRIAN_MODEL_KEYS.length
            : 0;

        pedestrian.preferredModelIndex = initialIndex;

        const preferredKey = PEDESTRIAN_MODEL_KEYS[initialIndex];
        const orderedKeys = CHARACTER_FALLBACKS[preferredKey] || PEDESTRIAN_MODEL_KEYS;
        const availableKey = orderedKeys.find((key) => modelCache?.has(key));

        if (availableKey) {
          // Renderer3D.upgradePedestrians() uses this index to request the
          // selected key. Store the original preference separately so it is
          // not lost while asynchronous asset batches are still loading.
          pedestrian.index = PEDESTRIAN_MODEL_KEYS.indexOf(availableKey);
        }
      }

      return manager.originalUpgradePedestrians.apply(this, args);
    };

    renderer.upgradePedestrians = this.upgradePedestriansWrapper;
  }

  /**
   * Renderer3D.syncZones currently tries only the preferred passenger model
   * and then the generic `passenger` key. If those are unavailable, an already
   * loaded `pedestrianWoman`, `pedestrian`, or `passengerMan` model is ignored
   * and the procedural placeholder stays visible. This hook retries on every
   * sync so late-loading GLBs replace the placeholder without editing the
   * large renderer source file.
   */
  installRoadsidePassengerModelFallbacks() {
    const renderer = this.renderer;
    if (typeof renderer.syncZones !== 'function') return;

    // Resolve the class method at call time: later-loaded modules wrap
    // Renderer3D.prototype.syncZones after this instance was built, and a
    // captured reference would silently bypass all of them (crowds, queues).
    this.originalSyncZones = function kanoDynamicProtoSyncZones(...args) {
      const proto = Object.getPrototypeOf(renderer);
      return proto.syncZones.apply(this, args);
    };
    const manager = this;

    this.syncZonesWrapper = function (...args) {
      const result = manager.originalSyncZones.apply(this, args);
      manager.upgradeRoadsidePassengerModels();
      return result;
    };

    renderer.syncZones = this.syncZonesWrapper;
  }

  upgradeRoadsidePassengerModels() {
    if (this.disposed) return;

    const modelCache = this.models?.cache;
    if (!modelCache?.has) return;

    for (const actor of this.renderer.zoneActors?.values?.() || []) {
      if (!actor?.isObject3D || actor.userData?.zoneType !== 'pickup') continue;

      const waitingActors = actor.userData?.waitingActors;
      const oldPerson = waitingActors?.[0];
      if (!oldPerson?.isObject3D) continue;

      // A real GLB person already stands here. KanoInteractionReliability ranks the loaded
      // models for every stop, so this fallback only replaces procedural placeholders.
      // Without this, the two modules swapped the person back and forth on every frame
      // (flicker, plus thousands of wasted model clones and GPU uploads).
      if (oldPerson.userData?.modelManagerInstance) {
        actor.userData.waitingUsingModel = true;
        continue;
      }

      const preferredKey = actor.userData.waitingModelKey || 'passenger';
      const orderedKeys = CHARACTER_FALLBACKS[preferredKey] ||
        CHARACTER_FALLBACKS.passenger;
      const availableKey = orderedKeys.find((key) => modelCache.has(key));
      if (!availableKey) continue;

      const currentKey = oldPerson.userData?.modelKey ||
        actor.userData.waitingActiveModelKey || null;

      // Keep the best available role-appropriate model. This also lets a
      // preferred female/male GLB replace a generic model that loaded first.
      if (currentKey) {
        // Never swap a person who is already standing there (it changed their shirt and face in view).
        actor.userData.waitingUsingModel = true;
        actor.userData.waitingActiveModelKey = currentKey;
        continue;
      }

      let person = null;
      try {
        person = this.models.getInstance(availableKey);
      } catch (error) {
        if (this.debug) {
          console.warn(`[Kano characters] Could not clone ${availableKey}`, error);
        }
      }
      if (!person) continue;

      // Preserve the exact local transform set by Renderer3D.syncZones so
      // alignment with the roadside marker remains unchanged.
      person.position.copy(oldPerson.position);
      person.rotation.copy(oldPerson.rotation);
      person.scale.copy(oldPerson.scale);
      person.userData.characterType = availableKey;

      actor.remove(oldPerson);
      disposeRemovedCharacter(oldPerson);
      actor.add(person);

      actor.userData.waitingActors = [person];
      actor.userData.waitingUsingModel = true;
      actor.userData.waitingActiveModelKey = availableKey;

      if (this.debug) {
        console.info(`[Kano characters] roadside passenger model active: ${availableKey}`);
      }
    }
  }

  loadClips(relativePath) {
    if (!relativePath || this.disposed) return Promise.resolve([]);

    if (this.clipPromises.has(relativePath)) {
      return this.clipPromises.get(relativePath);
    }

    const url = safeUrlForModel(relativePath);
    const promise = this.loader.loadAsync(url)
      .then((gltf) => {
        const clips = Array.isArray(gltf.animations) ? [...gltf.animations] : [];
        disposeTemporaryGLTFScene(gltf.scene);

        if (this.debug) {
          console.info(`[Kano animation] ${clips.length} clip(s) in ${relativePath}`);
        }

        return clips;
      })
      .catch((error) => {
        if (this.debug) {
          console.info(
            `[Kano animation] no clip library for ${relativePath}`,
            error?.message || error,
          );
        }
        return [];
      });

    this.clipPromises.set(relativePath, promise);
    return promise;
  }

  chooseClip(clips, role) {
    if (!Array.isArray(clips) || clips.length === 0) return null;

    if (role === 'walk') {
      const movementPatterns = [
        /walk/i,
        /run/i,
        /jog/i,
        /locomotion/i,
        /move/i,
      ];

      for (const pattern of movementPatterns) {
        const match = clips.find((clip) => pattern.test(clip.name || ''));
        if (match) return match;
      }

      // Traffic actors may use the first available movement clip when the
      // source asset has unnamed animation tracks.
      return clips[0] || null;
    }

    // Ambient roadside pedestrians and waiting passengers are carried
    // toward the camera by the scrolling-world illusion. Playing a walk
    // cycle on them makes their feet cycle against that movement, creating
    // the appearance of walking backwards. Only use a genuine idle/wait clip
    // for these stationary scene actors. The caller applies a restrained
    // idle sway when the model has no matching clip.
    const idlePatterns = [
      /idle/i,
      /stand/i,
      /wait/i,
      /breath/i,
      /look/i,
      /shift/i,
      /sit/i,
      /talk/i,
    ];

    for (const pattern of idlePatterns) {
      const match = clips.find((clip) => pattern.test(clip.name || ''));
      if (match) return match;
    }

    return null;
  }

  collectAnimatedRoots() {
    const roots = new Map();
    const add = (root, role = 'walk') => {
      if (!root?.isObject3D || !root.userData?.modelPath || !isCharacterModel(root)) return;
      roots.set(root, role);
    };

    for (const pedestrian of this.renderer.pedestrians || []) {
      // These are roadside set-dressing actors moved by renderer world-scroll,
      // not actors with their own world-space locomotion. Use idle clips so
      // walking root motion cannot make them appear to moonwalk backwards.
      if (pedestrian.usingModel) add(pedestrian.actor, 'idle');
    }

    // Character models used by traffic actors.
    for (const actor of this.renderer.trafficActors?.values?.() || []) {
      add(actor, 'walk');
    }

    // Roadside passenger models are children of zone actors. Include them so
    // idle clips can play while the passenger waits for the keke.
    for (const actor of this.renderer.zoneActors?.values?.() || []) {
      if (!actor?.isObject3D) continue;
      actor.traverse((object) => add(object, 'idle'));
    }

    // The bedroom, breakfast, walk and school dioramas are hidden during the
    // road-driving scene. Do not traverse or bind their GLB rigs every frame.
    // Only discover rigs in the currently active life scene; road traffic and
    // roadside passengers above remain unaffected.
    const activeLifeScene = this.renderer.lifeScene;
    if (activeLifeScene && activeLifeScene !== 'road' && activeLifeScene !== 'garage') {
      const activeGroup = this.renderer.lifeSceneGroups?.get?.(activeLifeScene);
      activeGroup?.traverse((object) => {
        if (object.userData?.modelPath && isCharacterModel(object)) add(object, 'idle');
      });
    }

    return roots;
  }

  attach(root, role) {
    if (this.disposed || this.mixers.has(root) || root.userData.kanoAnimationState) return;

    const path = root.userData.modelPath;
    if (!path) return;

    root.userData.kanoAnimationState = 'loading';
    this.loadClips(path).then((clips) => {
      if (this.disposed || !root) return;

      const clip = this.chooseClip(clips, role);
      if (!clip) {
        root.userData.kanoAnimationState = 'no-clips';
        root.userData.kanoFallbackAnimation = {
          baseY: root.position.y,
          baseZ: root.rotation.z,
          phase: Math.random() * Math.PI * 2,
        };
        return;
      }

      try {
        const mixer = new THREE.AnimationMixer(root);
        const action = mixer.clipAction(clip);
        action.enabled = true;
        action.clampWhenFinished = false;
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.play();
        this.mixers.set(root, {
          mixer,
          action,
          clip,
          role,
          pendingElapsed: 0,
          lastMixerUpdateElapsed: -Infinity,
          nextDistanceCheckAt: -Infinity,
          mobileUpdateInterval: 0,
          mobileDistanceSquared: NaN,
          staticPoseActive: false,
          staticPoseMeshCount: 0,
          staticPoseBakeAttempted: false,
          staticPoseBakeFailure: null,
        });
        root.userData.kanoAnimationState = 'playing';
      } catch (error) {
        root.userData.kanoAnimationState = 'failed';
        if (this.debug) {
          console.warn('[Kano animation] Could not bind GLB clip', error);
        }
      }
    });
  }

  mobileAnimationInterval(root, entry) {
    if (!this.mobile) return 0;

    if (this.elapsed < entry.nextDistanceCheckAt) {
      return entry.mobileUpdateInterval;
    }

    entry.nextDistanceCheckAt = this.elapsed + MOBILE_ANIMATION_DISTANCE_CHECK_INTERVAL;

    const cameraPosition = this.renderer.camera?.position;
    if (!cameraPosition || typeof root?.getWorldPosition !== 'function') {
      entry.mobileUpdateInterval = 1 / 30;
      entry.mobileDistanceSquared = NaN;
      return entry.mobileUpdateInterval;
    }

    // Reuse one vector and sample distance at 8 Hz, rather than adding camera
    // matrix work or allocations to every render frame. Close characters retain
    // full-rate animation; farther decorative rigs use lower update cadences.
    const position = root.getWorldPosition(this._mobileAnimationWorldPosition);
    const dx = position.x - cameraPosition.x;
    const dy = position.y - cameraPosition.y;
    const dz = position.z - cameraPosition.z;
    const distanceSquared = dx * dx + dy * dy + dz * dz;
    entry.mobileDistanceSquared = distanceSquared;   // also drives the far-idle static-pose LOD

    entry.mobileUpdateInterval = distanceSquared < 256
      ? 0
      : distanceSquared < 1024
        ? 1 / 30
        : distanceSquared < 2704
          ? 1 / 20
          : 1 / 12;

    return entry.mobileUpdateInterval;
  }

  update(deltaSeconds) {
    if (this.disposed) return;

    const dt = clamp(Number(deltaSeconds) || 0, 0, 0.05);
    this.elapsed += dt;

    // collectAnimatedRoots() walks pedestrian actors, traffic actors, roadside
    // zone descendants and the active life scene. Doing that full inventory on
    // every mobile frame adds CPU cost even when the scene has not changed.
    // On phones, refresh the inventory every 120 ms; animation mixers still
    // advance every update, and detached roots are still removed immediately
    // by the parent check below. Desktop keeps per-frame discovery.
    let activeRoots;
    const shouldDiscoverRoots = !this.mobile
      || !this.cachedActiveRoots
      || this.elapsed - this.lastRootDiscoveryElapsed >= MOBILE_ANIMATION_ROOT_DISCOVERY_INTERVAL;

    if (shouldDiscoverRoots) {
      activeRoots = this.collectAnimatedRoots();
      if (this.mobile) {
        this.cachedActiveRoots = activeRoots;
        this.lastRootDiscoveryElapsed = this.elapsed;
      }
    } else {
      activeRoots = this.cachedActiveRoots;
    }

    // Reuse the membership set instead of allocating a new Set every frame.
    this.lastActiveRoots.clear();
    for (const root of activeRoots.keys()) this.lastActiveRoots.add(root);

    for (const [root, role] of activeRoots) {
      this.attach(root, role);
    }

    for (const [root, entry] of this.mixers) {
      if (!this.lastActiveRoots.has(root) || !root.parent) {
        if (entry.staticPoseActive) restoreSkinnedCharacterPose(root);
        entry.action.stop();
        entry.mixer.stopAllAction();
        entry.mixer.uncacheRoot(root);
        this.mixers.delete(root);
        try {
          delete root.userData.kanoAnimationState;
        } catch {
          // Detached roots may already be disposed.
        }
        continue;
      }

      let visible = root.visible;
      let parent = root.parent;
      while (visible && parent) {
        visible = parent.visible;
        parent = parent.parent;
      }

      if (!visible) {
        // Do not accumulate time while hidden; when the rig reappears it can
        // resume smoothly without a large catch-up animation step.
        entry.pendingElapsed = 0;
        continue;
      }

      if (!this.mobile) {
        entry.mixer.update(dt);
        continue;
      }

      const animationInterval = this.mobileAnimationInterval(root, entry);
      // Far idle people keep their real model but stop being skinned: the current pose is baked once and the mixer is skipped.
      updateSkinnedCharacterRenderLodState(root, entry, {
        mobile: true,
        role: entry.role,
        distanceSquared: entry.mobileDistanceSquared,
        THREE,
      });
      if (entry.staticPoseActive) {
        entry.pendingElapsed = 0;
        continue;
      }
      entry.pendingElapsed = Math.min(0.25, entry.pendingElapsed + dt);
      if (
        animationInterval <= 0 ||
        this.elapsed - entry.lastMixerUpdateElapsed >= animationInterval
      ) {
        // Pass accumulated time to the mixer so lower-rate background animation
        // does not run in slow motion.
        entry.mixer.update(entry.pendingElapsed);
        entry.pendingElapsed = 0;
        entry.lastMixerUpdateElapsed = this.elapsed;
      }
    }

    // Release the far-pose state of no-clip characters that left the scene.
    for (const [root, state] of this.fallbackLodStates) {
      if (!this.lastActiveRoots.has(root) || !root.parent) {
        if (state.staticPoseActive) restoreSkinnedCharacterPose(root);
        this.fallbackLodStates.delete(root);
      }
    }

    // Subtle idle motion for valid GLB characters whose source asset has no
    // animation clips. This is intentionally restrained and never substitutes
    // more geometry for a failed/missing model.
    for (const root of activeRoots.keys()) {
      if (
        root.userData.kanoAnimationState !== 'no-clips' ||
        !root.userData.kanoFallbackAnimation
      ) {
        continue;
      }

      let visible = root.visible;
      let parent = root.parent;
      while (visible && parent) {
        visible = parent.visible;
        parent = parent.parent;
      }
      if (!visible) continue;

      const fallback = root.userData.kanoFallbackAnimation;
      if (this.mobile) {
        const animationInterval = this.mobileAnimationInterval(root, fallback);
        // The same far-idle rule as mixer-backed people: no-clip idle characters also stop being skinned when far away.
        const role = activeRoots.get(root) || 'walk';
        this.fallbackLodStates.set(root, fallback);
        updateSkinnedCharacterRenderLodState(root, fallback, {
          mobile: true,
          role,
          distanceSquared: fallback.mobileDistanceSquared,
          THREE,
        });
        if (fallback.staticPoseActive) continue;
        if (
          animationInterval > 0 &&
          this.elapsed - (fallback.lastUpdateElapsed ?? -Infinity) < animationInterval
        ) {
          continue;
        }
        fallback.lastUpdateElapsed = this.elapsed;
      }

      const phase = this.elapsed * 3.2 + fallback.phase;
      root.position.y = fallback.baseY + Math.abs(Math.sin(phase)) * 0.012;
      root.rotation.z = fallback.baseZ + Math.sin(phase * 0.5) * 0.012;
    }
  }

  /**
   * Counts for the Performance Lab: how many characters are idle or walking, how many far idle ones are drawn as a baked
   * static pose instead of a skinned mesh, and why any bake was refused. Read-only; walks the active roots once per call.
   */
  getCharacterRenderLodDiagnostics() {
    const enterDistance = KANO_CHARACTER_STATIC_POSE_ENTER_DISTANCE;
    const exitDistance = KANO_CHARACTER_STATIC_POSE_EXIT_DISTANCE;
    const report = {
      activeCharacterRoots: 0, idleCharacterRoots: 0, walkCharacterRoots: 0,
      farIdleRoots: 0, nearIdleRoots: 0, hysteresisIdleRoots: 0,
      idleWithoutMixerRoots: 0, idleLoadingRoots: 0, idleNoClipRoots: 0, idleFailedRoots: 0,
      idleAwaitingDistanceRoots: 0, idleBakeNotAttemptedRoots: 0,
      idleFallbackLodRoots: 0, idleFallbackBakedRoots: 0, idleFallbackBakeFailures: 0,
      staticPoseCharacterRoots: 0, staticPoseMeshes: 0, staticPoseBakeFailures: 0, staticPoseBakeFailureReasons: {},
      renderedSkinnedMeshes: 0, remainingSkinnedMeshes: 0,
      nearestIdleDistance: null, farthestIdleDistance: null,
      mobile: this.mobile,
    };
    if (this.disposed) return report;

    const roots = this.cachedActiveRoots || this.collectAnimatedRoots();
    for (const [root, role] of roots) {
      report.activeCharacterRoots += 1;
      const mixerEntry = this.mixers.get(root);
      const fallback = this.fallbackLodStates.get(root) || null;
      const state = mixerEntry || fallback;

      if (state?.staticPoseActive) {
        report.staticPoseCharacterRoots += 1;
        report.staticPoseMeshes += Number(state.staticPoseMeshCount) || 0;
      }
      if (state?.staticPoseBakeFailure) {
        report.staticPoseBakeFailures += 1;
        const reason = String(state.staticPoseBakeFailure);
        report.staticPoseBakeFailureReasons[reason] = (report.staticPoseBakeFailureReasons[reason] || 0) + 1;
      }
      if (fallback) {
        report.idleFallbackLodRoots += 1;
        if (fallback.staticPoseActive) report.idleFallbackBakedRoots += 1;
        if (fallback.staticPoseBakeFailure) report.idleFallbackBakeFailures += 1;
      }

      root.traverse((node) => {
        if (!node.isSkinnedMesh) return;
        // A baked source stays in the hierarchy (off the camera layer) so it can be restored: it is retained, not drawn.
        if (node.userData?.kanoStaticPoseLodState) report.remainingSkinnedMeshes += 1;
        else report.renderedSkinnedMeshes += 1;
      });

      if (role !== 'idle') { report.walkCharacterRoots += 1; continue; }
      report.idleCharacterRoots += 1;
      if (!mixerEntry) {
        report.idleWithoutMixerRoots += 1;
        const animationState = root.userData?.kanoAnimationState;
        if (animationState === 'no-clips') report.idleNoClipRoots += 1;
        else if (animationState === 'failed') report.idleFailedRoots += 1;
        else report.idleLoadingRoots += 1;
      }

      const distanceSquared = Number(state?.mobileDistanceSquared);
      if (!Number.isFinite(distanceSquared)) { report.idleAwaitingDistanceRoots += 1; continue; }
      const distance = Math.sqrt(distanceSquared);
      if (report.nearestIdleDistance === null || distance < report.nearestIdleDistance) report.nearestIdleDistance = Number(distance.toFixed(1));
      if (report.farthestIdleDistance === null || distance > report.farthestIdleDistance) report.farthestIdleDistance = Number(distance.toFixed(1));
      if (distance >= enterDistance) {
        report.farIdleRoots += 1;
        if (!state.staticPoseActive && !state.staticPoseBakeAttempted) report.idleBakeNotAttemptedRoots += 1;
      } else if (distance <= exitDistance) report.nearIdleRoots += 1;
      else report.hysteresisIdleRoots += 1;
    }
    return report;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;

    for (const [root, entry] of this.mixers) {
      if (entry.staticPoseActive) restoreSkinnedCharacterPose(root);
      entry.action.stop();
      entry.mixer.stopAllAction();
      entry.mixer.uncacheRoot(root);
      try {
        delete root.userData.kanoAnimationState;
        delete root.userData.kanoFallbackAnimation;
      } catch {
        // Root may have been removed during renderer disposal.
      }
    }

    // No-clip characters baked to a static pose get their real skinned meshes back before the state is released.
    for (const [root, state] of this.fallbackLodStates) {
      if (state.staticPoseActive) restoreSkinnedCharacterPose(root);
    }
    this.fallbackLodStates.clear();
    if (typeof window !== 'undefined' && window.__KANO_GLB_ANIMATION_MANAGER__ === this) delete window.__KANO_GLB_ANIMATION_MANAGER__;

    this.mixers.clear();
    this.clipPromises.clear();
    this.cachedActiveRoots?.clear?.();
    this.cachedActiveRoots = null;
    this.lastActiveRoots.clear();

    if (this.models.getInstance === this.getInstanceWrapper) {
      this.models.getInstance = this.originalGetInstance;
    }

    if (
      this.upgradePedestriansWrapper &&
      this.renderer.upgradePedestrians === this.upgradePedestriansWrapper
    ) {
      this.renderer.upgradePedestrians = this.originalUpgradePedestrians;
    }

    if (
      this.syncZonesWrapper &&
      this.renderer.syncZones === this.syncZonesWrapper
    ) {
      this.renderer.syncZones = this.originalSyncZones;
    }
  }
}
