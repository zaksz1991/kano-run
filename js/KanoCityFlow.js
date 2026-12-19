/**
 * Kano Run: traffic that behaves like traffic.
 *
 * Before this, every vehicle kept its own speed and lane for ever, so a quick car coming up behind a slow truck drove
 * straight through it (vehicles overlapped in the same lane in about a third of the frames I sampled). Now:
 *  - a vehicle closing on a slower one ahead in its lane eases down and keeps a gap, and brakes harder when close;
 *  - a vehicle held up for a moment moves into a free neighbouring lane (the nose turns into the move) and passes;
 *  - a driver who is stuck behind someone honks (the audio layer plays your horn.mp3 for it);
 *  - in a market district more of the stops on the road are pick-ups.
 * Collisions, red lights, junction turns and the street-rhythm traffic count are left exactly as they were: this only
 * adjusts each vehicle's speed and lane before the game's own movement runs.
 */
import { Game } from './game.js';
import {
  DEPTH_METRES, followTargetKmh, easeSpeedKmh, laneIsFree, laneShiftVelocity, laneShiftYaw, smoothStep,
  vehicleLengthM, isMarketKm, isMarketRoute, marketIsOpen,
} from './KanoCityLifeRules.mjs';

const PATCH_KEY = Symbol.for('kano.city.flow.v1');
const SHIFT_SECONDS = 1.6;
const NO_SHIFT_TYPES = new Set(['truck', 'bus']);
const HONK_EVERY_S = 9;

const stats = { overtakes: 0, honks: 0, slowed: 0, errors: 0, installed: true };

function worldKm(game) {
  const km = Number(game?.kanoWorldDistanceKm);
  return Number.isFinite(km) ? km : Number(game?.s?.distance) || 0;
}

function minuteOfDay(game) {
  const cycle = game?.dayCycle || game?.s?.dayCycle || (typeof window !== 'undefined' ? window.kanoDayCycle : null);
  const m = Number(cycle?.state?.minuteOfDay);
  return Number.isFinite(m) ? m : null;
}

/** True while the road ahead is a market district (also used to favour pick-ups). */
export function marketAhead(game, aheadKm = 0.08) {
  if (!game?.s) return false;
  const open = marketIsOpen(minuteOfDay(game));
  return open && isMarketKm(worldKm(game) + aheadKm, { marketRoute: isMarketRoute(game.route?.name) });
}

function blockedByTurn(vehicle) {
  for (const key of Object.keys(vehicle)) if (key.startsWith('_kanoTurn') && vehicle[key]) return true;
  return false;
}

function playerWorldX(s) {
  return Math.max(-4.5, Math.min(4.5, (Number(s.steer) || 0) * 3 + (Number(s.pullOverSide) || 0) * 2.35));
}

function finishShift(vehicle) {
  if (vehicle.kfShift) vehicle.lane = vehicle.kfShift.to;
  vehicle.kfShift = null;
  vehicle.visualYaw = 0;
}

function abortShift(vehicle) {
  if (vehicle.kfShift) vehicle.lane = Math.round(Number(vehicle.lane) || 0);
  vehicle.kfShift = null;
  vehicle.visualYaw = 0;
}

function advanceShift(vehicle, dt) {
  const shift = vehicle.kfShift;
  shift.t += dt;
  const e = shift.t / shift.dur;
  if (e >= 1) { finishShift(vehicle); return; }
  vehicle.lane = shift.from + (shift.to - shift.from) * smoothStep(e);
  const forward = Math.max(5, (Number(vehicle.speedKmh) || 0) / 3.6);
  vehicle.visualYaw = laneShiftYaw(laneShiftVelocity(shift.from, shift.to, e, shift.dur), forward);
}

function chooseShiftLane(game, vehicle, list) {
  const lane = Math.round(Number(vehicle.lane) || 0);
  const twoWay = game.s.roadMode === 'twoway';
  const options = [lane - 1, lane + 1].filter((l) => l >= 0 && l <= 2 && !(twoWay && l === 0));
  const free = options.filter((l) => laneIsFree({
    lane: l, depth: vehicle.depth, type: vehicle.type, speedKmh: vehicle.speedKmh, vehicles: list, ignore: vehicle,
  }));
  if (!free.length) return null;
  // Not into the lane the player is driving in, right alongside.
  const px = playerWorldX(game.s);
  const safe = free.filter((l) => !(Math.abs((l - 1) * 3 - px) < 2.8 && vehicle.depth < 0.3));
  if (!safe.length) return null;
  return safe[Math.floor(Math.random() * safe.length)];
}

function honk(vehicle) {
  stats.honks += 1;
  try {
    window.dispatchEvent(new CustomEvent('kano:traffic-honk', {
      detail: { x: ((Number(vehicle.lane) || 1) - 1) * 3, depth: Number(vehicle.depth) || 0, type: vehicle.type },
    }));
  } catch (_) { /* optional */ }
}

export function flowStep(game, dtRaw) {
  const s = game?.s;
  const list = s?.traffic;
  if (!Array.isArray(list) || list.length < 2) return;
  const dt = Math.max(0, Math.min(0.1, Number(dtRaw) || 0));
  if (dt <= 0) return;

  for (const vehicle of list) {
    if (!vehicle || vehicle.direction === -1) continue;
    if (!Number.isFinite(vehicle.depth) || !Number.isFinite(Number(vehicle.lane))) continue;
    const speed = Number(vehicle.speedKmh);
    if (!Number.isFinite(speed)) continue;

    // Somebody else (a red light, an event) changed the speed since I last wrote it: that is the new cruising speed.
    if (vehicle.kfWritten === undefined || Math.abs(speed - vehicle.kfWritten) > 0.01) vehicle.kfBase = speed;

    if (vehicle.kfShift) {
      if (vehicle.passed || Number(vehicle.collisionKickTime) > 0) abortShift(vehicle);
      else advanceShift(vehicle, dt);
    }

    // The nearest vehicle ahead whose body overlaps this one's lane.
    const lane = Number(vehicle.lane);
    let leader = null;
    let gapM = Infinity;
    for (const other of list) {
      if (other === vehicle || !other || other.direction === -1) continue;
      const otherLane = Number(other.lane);
      if (!Number.isFinite(otherLane) || !Number.isFinite(other.depth)) continue;
      if (Math.abs(otherLane - lane) >= 0.72) continue;
      const centres = (other.depth - vehicle.depth) * DEPTH_METRES;
      if (centres <= 0) continue;
      const gap = centres - (vehicleLengthM(vehicle.type) + vehicleLengthM(other.type)) / 2;
      if (gap < gapM) { gapM = gap; leader = other; }
    }

    const cruise = Math.max(0, Number(vehicle.kfBase) || 0);
    let target = cruise;
    if (leader) {
      target = followTargetKmh({
        gapM, vFollowerKmh: speed, vLeaderKmh: Number(leader.speedKmh) || 0, cruiseKmh: cruise,
      });
    }
    const next = easeSpeedKmh(speed, target, dt, gapM);
    if (next < cruise - 0.5 && next < speed) stats.slowed += 1;
    vehicle.speedKmh = next;
    vehicle.kfWritten = next;

    // Held up behind something slower for a moment.
    const held = Boolean(leader) && gapM < 9 + speed / 3.6 * 0.9 * 1.6 && (Number(leader.speedKmh) || 0) < cruise - 3;
    vehicle.kfHeld = held ? (vehicle.kfHeld || 0) + dt : Math.max(0, (vehicle.kfHeld || 0) - dt * 2);
    vehicle.kfCooldown = Math.max(0, (vehicle.kfCooldown || 0) - dt);
    vehicle.kfHonkIn = Math.max(0, (vehicle.kfHonkIn || 0) - dt);

    if (held && vehicle.kfHeld > 2.6 && vehicle.kfHonkIn <= 0 && vehicle.depth > 0.05 && vehicle.depth < 0.9) {
      vehicle.kfHonkIn = HONK_EVERY_S + Math.random() * 6;
      honk(vehicle);
    }

    if (
      held && vehicle.kfHeld > 1.4 && !vehicle.kfShift && vehicle.kfCooldown <= 0
      && !NO_SHIFT_TYPES.has(vehicle.type) && !vehicle.signalOrig && !blockedByTurn(vehicle)
      && !vehicle.passed && vehicle.depth > 0.22 && vehicle.depth < 0.95
    ) {
      vehicle.kfCooldown = 6 + Math.random() * 4;
      if (Math.random() < 0.7) {
        const to = chooseShiftLane(game, vehicle, list);
        if (to !== null) {
          vehicle.kfShift = { from: Math.round(lane), to, t: 0, dur: SHIFT_SECONDS };
          stats.overtakes += 1;
        }
      }
    }
  }
}

if (!Game.prototype[PATCH_KEY]) {
  Object.defineProperty(Game.prototype, PATCH_KEY, { value: true, enumerable: false, configurable: false, writable: false });

  const originalMoveTraffic = Game.prototype.moveTraffic;
  if (typeof originalMoveTraffic === 'function') {
    Game.prototype.moveTraffic = function moveTrafficWithFlow(dt, ...args) {
      try {
        flowStep(this, dt);
      } catch (error) {
        stats.errors += 1;
        if (stats.errors === 1) console.warn('[Kano Run] Traffic flow skipped a step safely.', error);
      }
      return originalMoveTraffic.call(this, dt, ...args);
    };
  }

  // In a market district more of the stops are pick-ups (the existing market event already does this on its own).
  const originalSpawnZone = Game.prototype.spawnZone;
  if (typeof originalSpawnZone === 'function') {
    Game.prototype.spawnZone = function spawnZoneWithMarketDemand(initialIndex = null, opts = null, ...rest) {
      let options = opts;
      try {
        if (!options && Math.random() < 0.3 && marketAhead(this, 0.07)) options = { type: 'pickup' };
      } catch (_) { /* optional */ }
      return originalSpawnZone.call(this, initialIndex, options, ...rest);
    };
  }
}

if (typeof window !== 'undefined') {
  window.kanoCityFlow = { stats, step: flowStep, marketAhead };
}

console.info('[Kano Run] City traffic flow registered (following distance, lane changes, honking, market demand).');
