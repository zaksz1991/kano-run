/**
 * Kano Run: street life you can see.
 *
 * What was wrong: the roadside people were pinned to fixed points of the route (the world-anchor module) and nothing
 * ever put them back on the road once the keke had passed them. In my test, after about 0.6 km of driving none of the
 * 14 pedestrians were left in view: the street was empty after the first few hundred metres.
 *
 * What this does, using only the models already in the game (your people and your market stalls):
 *  - every person the keke has passed is put back on the pavement ahead, out of sight, so the street stays populated;
 *  - they are not put back at random: they go to a market stall, a bus stop, a bench, or the kerb of a signalised
 *    junction, where they stand and look at it (customers, people waiting) and, at the junction, wait for red and cross;
 *  - market stretches (extra stalls from your market-stall models) come and go along the route: more on market routes,
 *    closed at night, with the customers gathered round them.
 * No new people are made. The same 14 are placed where life happens, so the cost on a phone does not change.
 */
import * as THREE from 'three';
import { Renderer3D } from './renderer3d.js';
import {
  WORLD_UNITS_PER_KM, chooseAttractor, facingYaw, isMarketKm, isMarketRoute, marketIsOpen, kmAtZ, clamp, stepHawker, pickStallZ,
} from './KanoCityLifeRules.mjs';

const PATCH_KEY = Symbol.for('kano.city.life.v1');
const STALL_KEYS = ['marketStallVeg', 'marketStallFish', 'marketStallPots', 'marketStallMeat1', 'marketStallMeat2', 'marketStallFood'];
const PEOPLE_X = [0, 0.45, 0.9];
const KERB_X = 6.1;
const CROSS_LOCAL_Z = 6.6; // the zebra stripes of a signalised junction, in the junction group's own space

const stats = { recycled: 0, atStall: 0, atBusStop: 0, atBench: 0, atCrossing: 0, crossed: 0, hawkers: 0, hawked: 0, stretchStalls: 0, stretchSkipped: 0, errors: 0 };
// Knobs that can be changed from the console while testing: window.kanoCityLife.tuning.hawkChance = 1
const tuning = { hawkChance: 0.3 };
const ORIGINAL = {};

const game = () => (typeof window !== 'undefined' ? (window.kanoGame || window.__KANO_ACTIVE_GAME__) : null);

function worldKm(g, state) {
  const candidates = [g?.kanoWorldDistanceKm, g?.s?.kanoWorldDistanceKm, state?.kanoWorldDistanceKm, state?.distance];
  for (const c of candidates) { const v = Number(c); if (Number.isFinite(v)) return v; }
  return 0;
}

function minuteOfDay(g) {
  const cycle = g?.dayCycle || g?.s?.dayCycle || (typeof window !== 'undefined' ? window.kanoDayCycle : null);
  const m = Number(cycle?.state?.minuteOfDay);
  return Number.isFinite(m) ? m : null;
}

/** The stretch of road ahead where a person can be put without anyone seeing them appear. */
function farWindow(R) {
  return { near: -92, far: R.mobile ? -165 : -230 };
}

// --------------------------------------------------------------------------------------------------------------------
// Market stretch: extra stalls from your own market-stall models
// --------------------------------------------------------------------------------------------------------------------

function buildStretch(R) {
  if (R.kcStretch || !R.world || !Array.isArray(R.roadProps) || !R.roadProps.length) return;
  // The left side only. The right pavement already has the roadside vendors and the market street already has a row of
  // stalls on both sides, so extra stalls there would stand on top of them.
  const perSide = R.mobile ? 2 : 5;
  const taken = { '-1': [], 1: [] };
  for (const slot of R.roadProps) taken[slot.side]?.push(Number(slot.actor?.position?.z) || 0);
  const stretch = [];
  let n = 0;
  for (const side of [-1]) {
    for (let k = 0; k < perSide; k += 1) {
      let z = -150 + (k - (perSide - 1) / 2) * 13;
      for (let tries = 0; tries < 8 && taken[side].some((t) => Math.abs(t - z) < 9); tries += 1) z -= 9;
      taken[side].push(z);
      const group = new THREE.Group();
      group.position.set(side * 7.05, 0, z);
      group.rotation.y = side < 0 ? 0.10 : -0.10;
      group.visible = false;
      group.userData.proceduralRoadProp = true;
      group.userData.kanoMarketStretch = true;
      R.world.add(group);
      const modelKey = STALL_KEYS[(n * 2 + (side > 0 ? 1 : 0)) % STALL_KEYS.length];
      const slot = {
        key: 'marketStall', modelKey, side, actor: group,
        // The renderer's own replacement loop skips this slot: it is filled below, hidden from the first frame.
        replaced: true,
        targetHeight: /Meat/.test(modelKey) ? 1.9 : 2.2,
        kcStretch: true, kcOn: false, kcFilled: false,
      };
      R.roadProps.push(slot);
      stretch.push(slot);
      n += 1;
    }
  }
  R.kcStretch = stretch;
  stats.stretchStalls = stretch.length;
}

function cachedStallKeys(R) {
  const cache = R.models?.cache;
  return cache ? STALL_KEYS.filter((key) => cache.has(key)) : [];
}

function fillStall(R, slot, index) {
  const keys = cachedStallKeys(R);
  if (!keys.length) return false;
  const key = keys[index % keys.length];
  const model = R.models.getInstance(key);
  if (!model) return false;
  const normalized = model.userData?.targetHeight || slot.targetHeight;
  model.scale.multiplyScalar(slot.targetHeight / normalized);
  model.position.copy(slot.actor.position);
  model.rotation.y = (slot.side < 0 ? Math.PI / 2 : -Math.PI / 2) + (slot.actor.rotation.y || 0);
  model.userData.roadPropKey = 'marketStall';
  model.userData.kanoMarketStretch = true;
  model.visible = Boolean(slot.kcOn);
  R.world.remove(slot.actor);
  R.world.add(model);
  slot.actor = model;
  slot.modelKey = key;
  slot.kcFilled = true;
  return true;
}

/** Where the market street's own row of stalls stands now (it is evenly spaced, so one stall tells all of them). */
function marketRow() {
  try {
    const su = window.__KANO_LIFE_SCENE_UPGRADE__;
    const slots = su?.shopSlots;
    if (!slots?.length || !su.marketRoot?.visible) return null;
    const first = slots.find((s) => s.side === -1) || slots[0];
    const perSide = slots.length / 2;
    const spacing = su.loopLength / perSide;
    return Number.isFinite(first.z) && spacing > 0 ? { z0: first.z, spacing } : null;
  } catch (_) { return null; }
}

/** Slide an extra stall clear of the market street's stalls and the road's own, or return false if there is no room. */
function clearOfOtherStalls(R, slot) {
  const comb = marketRow();
  const others = [];
  for (const other of R.roadProps) {
    if (other === slot || other.key !== 'marketStall' || other.side !== slot.side) continue;
    const z = Number(other.actor?.position?.z);
    if (Number.isFinite(z)) others.push(z);
  }
  const pick = pickStallZ({ z: slot.actor.position.z, comb, others });
  if (!pick) { stats.stretchSkipped += 1; return false; }
  slot.actor.position.z = pick.z;
  return true;
}

function updateStretch(R, g, km) {
  if (!R.kcStretch) return;
  const marketRoute = isMarketRoute(g.route?.name);
  const open = marketIsOpen(minuteOfDay(g));
  let anyOn = false;
  R.kcStretch.forEach((slot, index) => {
    const z = Number(slot.actor?.position?.z);
    if (!Number.isFinite(z)) return;
    // A stall changes between open and closed only when the world loop carries it to the far end, out of sight.
    if (slot.kcLastZ === undefined || z < slot.kcLastZ - 60) {
      slot.kcOn = open && isMarketKm(kmAtZ(km, z), { marketRoute });
      if (slot.kcOn && !clearOfOtherStalls(R, slot)) slot.kcOn = false; // no room beside the existing stalls this lap
    }
    slot.kcLastZ = Number(slot.actor.position.z);
    if (slot.kcOn) anyOn = true;
    if (slot.kcOn && !slot.kcFilled) fillStall(R, slot, index);
    if (slot.actor.visible !== slot.kcOn) slot.actor.visible = slot.kcOn;
  });
  // The first time a market stretch is on, quietly ask for the other stall models so the stalls differ.
  if (anyOn && !R.kcAskedStalls) {
    R.kcAskedStalls = true;
    for (const key of STALL_KEYS) { try { R.models?.load?.(key)?.catch?.(() => {}); } catch (_) { /* optional */ } }
  }
}

// --------------------------------------------------------------------------------------------------------------------
// Roadside people
// --------------------------------------------------------------------------------------------------------------------

function frontSignOf(actor) {
  return actor?.children?.[0]?.userData?.kanoFrontSign || 1;
}

function occupancy(R, predicate) {
  let n = 0;
  for (const p of R.pedestrians || []) if (p.kc && predicate(p.kc)) n += 1;
  return n;
}

function gatherPlaces(R) {
  const win = farWindow(R);
  const places = [];
  for (const slot of R.roadProps || []) {
    const z = Number(slot.actor?.position?.z);
    if (!Number.isFinite(z) || z > win.near || z < win.far) continue;
    let type = null;
    if (slot.key === 'marketStall' && (!slot.kcStretch || slot.kcOn)) type = 'stall';
    else if (slot.key === 'busStop') type = 'bus';
    else if (slot.key === 'bench') type = 'bench';
    if (!type) continue;
    places.push({ type, z, side: slot.side, slot, taken: occupancy(R, (kc) => kc.slot === slot) });
  }
  const J = typeof window !== 'undefined' ? window.kanoSignals?.current?.() : null;
  if (J?.group) {
    const z = J.group.position.z + CROSS_LOCAL_Z;
    if (z <= win.near && z >= win.far) {
      for (const side of [-1, 1]) {
        places.push({ type: 'cross', z, side, J, taken: occupancy(R, (kc) => kc.J === J && kc.side === side), hawks: occupancy(R, (kc) => kc.J === J && kc.type === 'hawk') });
      }
    }
  }
  return places;
}

function putWalkerOnPavement(R) {
  const win = farWindow(R);
  const side = Math.random() < 0.5 ? -1 : 1;
  const z = win.near - Math.random() * (win.near - win.far);
  const x = side * (7.0 + PEOPLE_X[Math.floor(Math.random() * 3)]);
  return { z, x, side, kc: null };
}

function putWalkerAt(place, p, frontSign) {
  const side = place.side;
  const jitter = (a) => (Math.random() * 2 - 1) * a;
  if (place.type === 'stall') {
    return {
      z: place.z + jitter(1.8), x: side * (5.95 + Math.random() * 0.5), side,
      kc: { type: 'stall', slot: place.slot, x: side * (5.95 + Math.random() * 0.5), look: side },
    };
  }
  if (place.type === 'bus' || place.type === 'bench') {
    const x = side * (6.0 + Math.random() * 0.4);
    return { z: place.z + jitter(1.2), x, side, kc: { type: place.type, slot: place.slot, x, look: -side } };
  }
  // the kerb of a signalised junction: wait there, cross on red
  const x = side * (KERB_X + Math.random() * 0.4);
  if ((place.hawks || 0) < 2 && Math.random() < tuning.hawkChance) {
    // a hawker: works the gaps in front of the waiting cars while the light is red
    return {
      z: place.z + 1.3, x, side,
      kc: { type: 'hawk', J: place.J, jIndex: place.J.index, side, mode: 'wait', x, look: -side, speed: 0.9 + Math.random() * 0.3, startAt: null },
    };
  }
  return {
    z: place.z + jitter(1.1), x, side,
    kc: {
      type: 'cross', J: place.J, jIndex: place.J.index, side, mode: 'wait', x, target: -side * KERB_X,
      look: -side, speed: 1.25 + Math.random() * 0.25, startAt: null, afterT: 0,
    },
  };
}

function recycleWalker(R, g, rec, km) {
  const p = rec.pedestrian;
  if (!p) return;
  if (p.kcWalkSpeed === undefined) p.kcWalkSpeed = p.walkSpeed;
  const actor = rec.node;
  const places = gatherPlaces(R);
  const place = chooseAttractor(places, { mobile: R.mobile });
  const spot = place ? putWalkerAt(place, p, frontSignOf(actor)) : putWalkerOnPavement(R);

  rec.anchorKm = place?.type === 'cross'
    ? place.J.atKm - (CROSS_LOCAL_Z + (spot.z - place.z)) / WORLD_UNITS_PER_KM
    : km + (2 - spot.z) / WORLD_UNITS_PER_KM;
  rec.walkOffsetZ = 0;
  actor.userData.kanoStep98AnchorKm = rec.anchorKm;
  actor.userData.kanoStreetWalkBaseX = spot.x;
  actor.position.x = spot.x;
  p.side = spot.side;
  p.kc = spot.kc;
  if (spot.kc) {
    p.walkSpeed = 0;
    p.kcFaceYaw = facingYaw(spot.kc.look, frontSignOf(actor));
  } else {
    p.walkSpeed = p.kcWalkSpeed;
    p.kcFaceYaw = undefined;
    p.walkDirection = Math.random() < 0.5 ? 1 : -1;
  }
  stats.recycled += 1;
  if (spot.kc?.type === 'stall') stats.atStall += 1;
  else if (spot.kc?.type === 'bus') stats.atBusStop += 1;
  else if (spot.kc?.type === 'bench') stats.atBench += 1;
  else if (spot.kc?.type === 'cross') stats.atCrossing += 1;
  else if (spot.kc?.type === 'hawk') stats.hawkers += 1;
}

function holdWalker(R, rec, p, dt, now) {
  const kc = p.kc;
  const actor = rec.node;
  rec.walkOffsetZ = 0; // a person at a stall or a kerb does not drift along the pavement
  const frontSign = frontSignOf(actor);

  if (kc.type === 'hawk') {
    const sig = typeof window !== 'undefined' ? window.kanoSignals : null;
    const ph = sig?.phase ? sig.phase(kc.jIndex) : null;
    const before = kc.mode;
    const step = stepHawker(kc, dt, ph, now);
    if (before === 'wait' && kc.mode === 'work') stats.hawked += 1;
    if (step.done) {
      p.kc = null;
      p.kcFaceYaw = undefined;
      p.walkSpeed = p.kcWalkSpeed;
      p.walkDirection = Math.random() < 0.5 ? 1 : -1;
      return;
    }
    p.walkSpeed = step.moving ? 0.3 : 0;
    actor.userData.kanoStreetWalkBaseX = kc.x;
    // at the kerb: face the road; walking: face the way they go; standing in a gap: face the drivers (towards the camera)
    p.kcFaceYaw = step.facingKerb ? facingYaw(-kc.side, frontSign)
      : (step.look ? facingYaw(step.look, frontSign) : (frontSign < 0 ? Math.PI : 0));
    return;
  }

  if (kc.type === 'cross') {
    const sig = typeof window !== 'undefined' ? window.kanoSignals : null;
    if (kc.mode === 'wait') {
      const ph = sig?.phase ? sig.phase(kc.jIndex) : null;
      if (ph && ph.state === 'red' && ph.redAge > 1.5 && ph.left > 15) {
        if (kc.startAt === null) kc.startAt = now + Math.random() * 3.5;
        if (now >= kc.startAt) { kc.mode = 'cross'; kc.look = Math.sign(kc.target - kc.x) || 1; }
      }
    } else if (kc.mode === 'cross') {
      const dir = Math.sign(kc.target - kc.x) || 1;
      kc.x += dir * kc.speed * dt;
      if ((kc.target - kc.x) * dir <= 0) { kc.x = kc.target; kc.mode = 'after'; kc.afterT = 0; kc.look = -dir; stats.crossed += 1; }
    } else if (kc.mode === 'after') {
      kc.afterT += dt;
      if (kc.afterT > 2.4) {
        // across: carry on along this pavement like anyone else
        p.kc = null;
        p.kcFaceYaw = undefined;
        p.walkSpeed = p.kcWalkSpeed;
        p.walkDirection = Math.random() < 0.5 ? 1 : -1;
        return;
      }
    }
    p.walkSpeed = kc.mode === 'cross' ? 0.3 : 0;
  } else {
    p.walkSpeed = 0;
  }

  actor.userData.kanoStreetWalkBaseX = kc.x;
  p.kcFaceYaw = facingYaw(kc.look, frontSign);
}

function resetWalkers(R) {
  for (const p of R.pedestrians || []) {
    p.kc = null;
    p.kcFaceYaw = undefined;
    if (p.kcWalkSpeed !== undefined) p.walkSpeed = p.kcWalkSpeed;
  }
}

function tickWalkers(R, g, km, dt, now) {
  const records = R.kanoStep98WorldAnchors;
  if (!(records instanceof Map)) return;
  if (R.kcLastKm !== undefined && km < R.kcLastKm - 0.05) resetWalkers(R); // a new run
  R.kcLastKm = km;
  for (const rec of records.values()) {
    if (rec.kind !== 'sidewalk-pedestrian' || !rec.node?.parent || !rec.pedestrian) continue;
    const p = rec.pedestrian;
    if (p.kcWalkSpeed === undefined) p.kcWalkSpeed = p.walkSpeed;
    const z = Number(rec.node.position.z);
    // Behind the camera: out of sight. Put them back on the road ahead.
    if (z > 16) { recycleWalker(R, g, rec, km); continue; }
    if (p.kc) holdWalker(R, rec, p, dt, now);
  }
}

// --------------------------------------------------------------------------------------------------------------------

function cityTick(R, state, dt) {
  if (!R || R.disposed || R.lifeScene !== 'road' || !R.world || state?.paused === true) return;
  const g = game();
  if (!g?.s) return;
  const km = worldKm(g, state);
  buildStretch(R);
  updateStretch(R, g, km);
  tickWalkers(R, g, km, dt, performance.now() / 1000);
}

if (!Renderer3D.prototype[PATCH_KEY]) {
  ORIGINAL.draw = Renderer3D.prototype.draw;
  Renderer3D.prototype.draw = function kanoCityLifeDraw(state, deltaSeconds, ...rest) {
    try {
      cityTick(this, state, clamp(Number(deltaSeconds) || 0, 0, 0.05));
    } catch (error) {
      stats.errors += 1;
      if (stats.errors === 1) console.warn('[Kano Run] City life skipped a step safely.', error);
    }
    return ORIGINAL.draw.call(this, state, deltaSeconds, ...rest);
  };
  Object.defineProperty(Renderer3D.prototype, PATCH_KEY, { value: true, configurable: false });
}

if (typeof window !== 'undefined') {
  window.kanoCityLife = {
    stats,
    tuning,
    state() {
      const R = window.kanoRenderer;
      return {
        stalls: (R?.kcStretch || []).map((slot) => ({ on: slot.kcOn, filled: slot.kcFilled, z: Math.round(slot.actor?.position?.z ?? 0) })),
        held: (R?.pedestrians || []).filter((p) => p.kc).map((p) => ({ type: p.kc.type, mode: p.kc.mode || null })),
      };
    },
  };
}

console.info('[Kano Run] City life registered (people put back on the road, market stretches, stalls, bus stops and crossings).');
