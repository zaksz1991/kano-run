/**
 * Kano Run city life: the rules, with no browser or three.js in them so they can be tested on their own.
 *
 *  - traffic keeps a following distance and only changes lane when the next lane is really free
 *  - market districts come and go along the route
 *  - roadside people pick a place to be (a stall, a bus stop, the kerb at a crossing) when they are put back on the road
 *  - how often drivers honk, and how loud each kind of street sound should be
 */

export const WORLD_UNITS_PER_KM = 1008; // the renderer's road units in one kilometre
export const DEPTH_METRES = 88;         // one unit of traffic "depth" is 88 m of road

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// --------------------------------------------------------------------------------------------------------------------
// Traffic
// --------------------------------------------------------------------------------------------------------------------

/** Rough body length (m) of each traffic type, used for the gap between bumpers. */
export const VEHICLE_LENGTH_M = Object.freeze({
  keke: 2.7, motorcycle: 2.1, car: 4.5, taxi: 4.5, suv: 4.8, police: 4.7, karota: 4.7, truck: 7.8, bus: 9.4,
});
export const vehicleLengthM = (type) => VEHICLE_LENGTH_M[type] || 4.2;

/**
 * The speed (km/h) a follower should aim for. Free road: its own cruising speed. Closing on a slower vehicle:
 * ease down to the leader's speed so the gap is held instead of driving through it.
 */
export function followTargetKmh({ gapM, vFollowerKmh, vLeaderKmh, cruiseKmh }) {
  const cruise = Math.max(0, Number(cruiseKmh) || 0);
  const leader = Math.max(0, Number(vLeaderKmh) || 0);
  if (!Number.isFinite(gapM)) return cruise;
  const vf = Math.max(0, Number(vFollowerKmh) || 0) / 3.6;
  const wanted = 3 + 0.9 * vf;          // the gap a careful driver keeps, in metres
  const lookAhead = wanted * 2.4;
  if (gapM >= lookAhead || leader >= cruise) return cruise;
  if (gapM <= 1) return Math.max(0, leader - 4);   // nearly touching: drop back and open the gap
  const k = clamp((gapM - wanted * 0.55) / (lookAhead - wanted * 0.55), 0, 1);
  return Math.min(cruise, leader + k * (cruise - leader));
}

/** Eases the current speed (km/h) toward a target: gentle acceleration, firm braking, a hard stop when it is close. */
export function easeSpeedKmh(current, target, dt, gapM = Infinity) {
  const cur = Number(current) || 0;
  const goal = Number(target) || 0;
  const step = clamp(Number(dt) || 0, 0, 0.25);
  if (goal >= cur) return Math.min(goal, cur + 9 * step);
  const brake = gapM < 2.5 ? 90 : gapM < 6 ? 42 : 22; // km/h lost per second
  return Math.max(goal, cur - brake * step);
}

/** Is the lane free for a vehicle of this type at this depth? Other vehicles are { lane, depth, speedKmh, type }. */
export function laneIsFree({ lane, depth, type, speedKmh = 20, vehicles, ignore = null }) {
  const lenSelf = vehicleLengthM(type);
  for (const other of vehicles) {
    if (!other || other === ignore) continue;
    if (other.direction === -1) continue;
    const otherLane = Number(other.lane);
    if (!Number.isFinite(otherLane) || Math.abs(otherLane - lane) >= 0.72) continue;
    const metres = (Number(other.depth) - depth) * DEPTH_METRES;      // positive: the other one is ahead of us
    const half = (lenSelf + vehicleLengthM(other.type)) / 2;
    // A faster vehicle coming up from behind needs more room than a slower one.
    const closing = Math.max(0, (Number(other.speedKmh) || 0) - speedKmh) / 3.6;
    const behind = half + 5 + closing * 2.2;
    const ahead = half + 9;
    if (metres > -behind && metres < ahead) return false;
  }
  return true;
}

/** Sideways travel (m/s, + is to the right) of a smooth-step lane change at progress e (0..1). */
export function laneShiftVelocity(from, to, e, durationS, laneWidthM = 3) {
  const x = clamp(e, 0, 1);
  return (to - from) * laneWidthM * 6 * x * (1 - x) / Math.max(0.2, durationS);
}

/** The nose turns into the lane change. Positive yaw turns a vehicle to its left, so moving right is negative. */
export function laneShiftYaw(lateralMps, forwardMps) {
  return -Math.atan2(lateralMps, Math.max(5, forwardMps));
}

export const smoothStep = (e) => { const x = clamp(e, 0, 1); return x * x * (3 - 2 * x); };

// --------------------------------------------------------------------------------------------------------------------
// Market districts
// --------------------------------------------------------------------------------------------------------------------

const MARKET_ROUTE = /market|kasuwa|kurmi|sabon\s*gari|dawanau|singer|rimi/i;
export const isMarketRoute = (name) => MARKET_ROUTE.test(String(name || ''));

/**
 * Is this point of the route inside a market district? Market routes are market for a bit over half the way, other
 * routes for under a third. The answer depends only on the position, so the same stretch is a market every time.
 */
export function isMarketKm(km, { marketRoute = false } = {}) {
  const period = marketRoute ? 1.4 : 2.4;
  const share = marketRoute ? 0.58 : 0.3;
  const k = Number(km);
  if (!Number.isFinite(k)) return false;
  const phase = (((k + 0.2) % period) + period) % period / period;
  return phase < share;
}

/** Stalls are open in the day. */
export function marketIsOpen(minuteOfDay) {
  if (minuteOfDay === null || minuteOfDay === undefined) return true; // no clock: open
  const m = Number(minuteOfDay);
  if (!Number.isFinite(m)) return true;
  return m >= 6 * 60 && m < 20 * 60 + 30;
}

export const isNight = (minuteOfDay) => {
  if (minuteOfDay === null || minuteOfDay === undefined) return false;
  const m = Number(minuteOfDay);
  return Number.isFinite(m) && (m >= 21 * 60 || m < 5 * 60);
};

/** Kilometres along the route of a roadside object at world z (see the renderer's world anchors). */
export const kmAtZ = (worldKm, z) => worldKm + (2 - z) / WORLD_UNITS_PER_KM;

// --------------------------------------------------------------------------------------------------------------------
// Roadside people
// --------------------------------------------------------------------------------------------------------------------

/** How many people may stand at each kind of place. Phones get fewer. */
export function attractorCapacity(type, mobile) {
  if (type === 'stall') return mobile ? 2 : 3;
  if (type === 'bus') return mobile ? 2 : 3;
  if (type === 'bench') return 1;
  if (type === 'cross') return mobile ? 2 : 4; // per kerb
  return 0;
}

const ATTRACTOR_WEIGHT = Object.freeze({ stall: 3, cross: 3, bus: 2, bench: 1 });

/**
 * Picks where a person who has just been put back on the road should be.
 * places: [{ type, z, side, taken }] — only places inside the window where nobody can see the person appear.
 * Returns the chosen place, or null to just walk the pavement.
 */
export function chooseAttractor(places, { mobile = false, roll = Math.random(), pick = Math.random(), chance = 0.78 } = {}) {
  const open = [];
  for (const place of places || []) {
    if (!place) continue;
    if ((place.taken || 0) >= attractorCapacity(place.type, mobile)) continue;
    open.push(place);
  }
  if (!open.length || roll > chance) return null;
  let total = 0;
  for (const place of open) total += ATTRACTOR_WEIGHT[place.type] || 1;
  let r = pick * total;
  for (const place of open) {
    r -= ATTRACTOR_WEIGHT[place.type] || 1;
    if (r <= 0) return place;
  }
  return open[open.length - 1];
}

/**
 * The yaw that turns a person to look the right way. `lookX` is +1 to face the right-hand kerb side, -1 for the left.
 * Some people models face +z and some -z (`frontSign`).
 */
export function facingYaw(lookX, frontSign = 1) {
  return (lookX >= 0 ? Math.PI / 2 : -Math.PI / 2) + (frontSign < 0 ? Math.PI : 0);
}

// --------------------------------------------------------------------------------------------------------------------
// Hawkers at a red light
// --------------------------------------------------------------------------------------------------------------------

export const HAWK_KERB_X = 6.1;
const HAWK_LANE_X = [-3, 0, 3];

/** Where a hawker stops next: the gap in front of one of the three waiting lanes, a little off its centre. */
export function pickHawkX(rng = Math.random) {
  const lane = HAWK_LANE_X[Math.min(2, Math.floor(rng() * 3))];
  return clamp(lane + (rng() * 2 - 1) * 1.1, -4.6, 4.6);
}

/**
 * One step of a hawker's work at a red light. `kc` is the person's state (mode wait | work | leave), `phase` is the light
 * ({state, left, redAge}) or null. They wait at the kerb until the light has been red a moment, walk out to a lane,
 * stay a few seconds facing the drivers, move to another lane, and leave for the kerb before the light turns green.
 * Returns { moving, look, done }: `look` is -1/+1 while walking sideways and 0 while standing facing the cars.
 */
export function stepHawker(kc, dt, phase, now, rng = Math.random) {
  const red = !!phase && phase.state === 'red';
  const goodToWork = red && phase.redAge > 1 && phase.left > 8;
  const walk = (toX, speed) => {
    const dir = Math.sign(toX - kc.x) || 1;
    kc.x += dir * speed * dt;
    if ((toX - kc.x) * dir <= 0) { kc.x = toX; return { arrived: true, dir }; }
    return { arrived: false, dir };
  };
  if (kc.mode === 'wait') {
    if (goodToWork) {
      if (kc.startAt == null) kc.startAt = now + rng() * 3;
      if (now >= kc.startAt) { kc.mode = 'work'; kc.targetX = pickHawkX(rng); kc.holdT = 0; kc.holding = false; }
    }
    return { moving: false, look: 0, done: false, facingKerb: true };
  }
  if (kc.mode === 'work') {
    if (!red || phase.left < 4) { kc.mode = 'leave'; return { moving: false, look: 0, done: false }; }
    if (!kc.holding) {
      const w = walk(kc.targetX, kc.speed);
      if (w.arrived) { kc.holding = true; kc.holdT = 0; kc.holdFor = 3 + rng() * 3; }
      return { moving: !w.arrived, look: w.arrived ? 0 : w.dir, done: false };
    }
    kc.holdT += dt;
    if (kc.holdT >= kc.holdFor) { kc.holding = false; kc.targetX = pickHawkX(rng); }
    return { moving: false, look: 0, done: false };
  }
  // leave: back to the kerb, a little faster, then back to ordinary walking
  const toX = kc.side * HAWK_KERB_X;
  const w = walk(toX, kc.speed * 1.5);
  return { moving: !w.arrived, look: w.dir, done: w.arrived };
}

// --------------------------------------------------------------------------------------------------------------------
// Street sound
// --------------------------------------------------------------------------------------------------------------------

/** Drivers honk more in thick traffic, in a jam at a red light and in the market; hardly at all at night. */
export function hornsPerMinute({ density = 1, redQueue = 0, market = false, night = false, jumuah = false } = {}) {
  let rate = 1.6 + 2.4 * clamp(density, 0.3, 2);
  rate += clamp(redQueue, 0, 5) * 1.3;
  if (market) rate *= 1.35;
  if (jumuah) rate *= 0.5;      // the Friday prayer hour is quiet
  if (night) rate *= 0.25;
  return clamp(rate, 0, 14);
}

/** Target levels (0..1) for the recorded street layers. */
export function bedLevels({ market = false, crowdNearby = 0, density = 1, night = false, jumuah = false } = {}) {
  const day = night ? 0 : 1;
  return {
    market: market && !night ? 1 : 0,
    crowd: clamp(crowdNearby / 6, 0, 1) * (night ? 0.2 : 1),
    street: clamp(density / 1.3, 0.25, 1) * (night ? 0.3 : 1) * (jumuah ? 0.5 : 1),
    night: night ? 1 : 0,
    azan: 0 * day,
  };
}

/** Pan (-1..1) for a sound coming from road x (metres, the player is near 0). */
export const panForX = (x) => clamp((Number(x) || 0) / 9, -0.9, 0.9);

// --------------------------------------------------------------------------------------------------------------------
// Where an extra market stall may stand without sitting on one that is already there
// --------------------------------------------------------------------------------------------------------------------

/** Distance between two positions on a road that loops every `loop` metres. */
export function loopDistance(a, b, loop = 245) {
  const d = Math.abs(Number(a) - Number(b)) % loop;
  return Math.min(d, loop - d);
}

/**
 * The scene already has a row of market stalls on each side (evenly spaced, `comb.spacing` apart, one standing at
 * `comb.z0`) and the road's own stalls (`others`, positions on the 245 m loop). Look for the spot within `reach`
 * metres of `z` that is furthest from all of them. Returns { z, gap, shift }, or null when no spot is at least
 * `minGap` from every stall (then the extra stall stays away for this lap).
 */
export function pickStallZ({ z, comb = null, others = [], loop = 245, reach = 7.5, step = 0.5, minGap = 4.5 }) {
  let best = null;
  for (let d = 0; d <= reach + 1e-9; d += step) {
    for (const sign of d === 0 ? [1] : [1, -1]) {
      const zz = z + sign * d;
      let gap = Infinity;
      if (comb && comb.spacing > 0) {
        const m = (((zz - comb.z0) % comb.spacing) + comb.spacing) % comb.spacing;
        gap = Math.min(m, comb.spacing - m);
      }
      for (const o of others) gap = Math.min(gap, loopDistance(zz, o, loop));
      if (!best || gap > best.gap + 1e-9) best = { z: zz, gap, shift: sign * d };
    }
  }
  return best && best.gap >= minGap ? best : null;
}
