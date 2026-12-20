/**
 * Kano Run: driving model ("arcade realism").
 *
 * Plain functions with no browser in them, so every number can be tested in Node. Speeds are in km/h, times in
 * seconds, positions across the road in lane units (one lane = 3 m), angles in radians.
 *
 *  - Engine: a torque curve with four gears. A keke pulls hard from rest, tapers towards top speed, and loses a
 *    little pull (and a short jolt) at each gear change. A full load pulls slower.
 *  - Brakes: the pedal ramps in, not a switch. Stopping power is limited by the road's grip, so wet and mud stop longer.
 *  - Coasting: engine braking and drag, not an instant stop when you lift off the gas.
 *  - Traction: the rear wheels can only push as hard as the road allows (weight shifts back under power). Beyond
 *    that they spin: slower pull and a small wiggle. Under heavy braking on a slippery road they lock.
 *  - Steering: a damped spring from where the keke is to the lane you chose, with a cap on sideways speed, so it
 *    eases in instead of snapping. Less agile at speed, on a slippery road, with a heavy load and right after a knock.
 *  - Body: a soft spring on heave, pitch and roll. Braking dips the nose, pulling away squats it, a lane change rolls the
 *    body outwards, rough road and potholes bounce it, passengers sag it. Collisions kick all of it.
 *
 * Nothing here changes the game's own rules (fuel, damage, fares): it only decides how the keke moves and leans.
 */

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : 0));

/** km/h per second of deceleration that 1 g of grip gives. */
export const KMH_PER_S_PER_G = 35.3;

export const TUNING = Object.freeze({
  launchAccel: 20,        // km/h/s at a standstill on a dry road, empty keke (0-60 in about 4 s)
  accelCurve: 1.6,        // how quickly the pull fades towards top speed
  gearTops: [24, 46, 74], // km/h at which gears 1, 2, 3 end (gear 4 above)
  gearPullLoss: 0.18,     // pull lost across one gear
  shiftCutS: 0.09,        // short torque cut at each change
  loadPull: 0.055,        // pull lost per seat taken (same as before)
  brakeMax: 36,           // km/h/s the pedal asks for at full press
  brakeRampUp: 0.13,      // s for the pedal to bite
  brakeRampDown: 0.07,
  brakeLoadFade: 0.04,    // braking lost per seat taken (same as before)
  brakeGrip: 0.95,        // share of the road's grip the brakes can use
  rearShare: 0.7,         // share of weight on the driven rear wheels
  steerOmega: 9.2,        // rad/s of the steering spring on a dry road at low speed
  steerZeta: 0.95,
  steerAccMax: 30,        // lanes/s2: the most the keke can push itself sideways (on a dry road)
  steerJerk: 360,         // lanes/s3: how fast that push can build, so a lane change eases in
  heave: { f: 1.9, z: 0.32 },  // Hz, damping ratio
  pitch: { f: 2.1, z: 0.38 },
  roll: { f: 2.4, z: 0.34 },
});

// ---------------------------------------------------------------------------------------------------------------------
// Surfaces
// ---------------------------------------------------------------------------------------------------------------------

/** grip: 1 = dry asphalt. rough: how much the road shakes the body (0-1). */
export const SURFACES = Object.freeze({
  clear: { grip: 1.0, rough: 0.12 },
  harmattan: { grip: 0.95, rough: 0.12 },
  rainPuddles: { grip: 0.68, rough: 0.22 },
  muddy: { grip: 0.5, rough: 0.45 },
  badRoad: { grip: 0.88, rough: 0.7 },
});
export const surfaceOf = (environment) => SURFACES[environment] || SURFACES.clear;

// ---------------------------------------------------------------------------------------------------------------------
// Mass
// ---------------------------------------------------------------------------------------------------------------------

export const MASS_KG = Object.freeze({
  keke: 520, car: 1300, taxi: 1250, suv: 1900, police: 2200, karota: 2200,
  motorcycle: 190, truck: 8500, bus: 9500, ambulance: 3000,
});
/** Keke, driver and passengers. */
export const playerMass = (seats = 0) => 520 + 70 + 70 * Math.max(0, seats);

// ---------------------------------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------------------------------

export function createDriveState() {
  return {
    pedal: 0,            // brake pedal 0-1, ramped
    gear: 1, shiftT: 0,
    slip: 0,             // rear wheels spinning 0-1
    lock: 0,             // wheels locking under braking 0-1
    longAcc: 0,          // km/h/s, + speeding up
    longG: 0,            // smoothed, in g
    latV: 0, latAcc: 0,  // sideways speed (lanes/s) and acceleration of the steering spring
    stagger: 0,          // s of reduced steering authority after a knock
    heave: 0, heaveV: 0, // m
    pitch: 0, pitchV: 0, // rad, + nose up
    roll: 0, rollV: 0,   // rad, + right side up (body leans out of a right-hand move)
    wobble: 0,           // yaw wiggle from spinning wheels, rad
    phase: 0, distance: 0,
    rpm: 0.2,            // 0-1, for sound later
    wheelAngle: 0,       // front wheel steer angle, rad
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Engine, brakes, traction
// ---------------------------------------------------------------------------------------------------------------------

export function gearOf(speed) {
  const [a, b, c] = TUNING.gearTops;
  return speed < a ? 1 : speed < b ? 2 : speed < c ? 3 : 4;
}

/** Pull at full throttle (km/h/s, net of drag), ignoring gear changes. 0 at `vmax`, negative above it. */
export function fullThrottleAccel(speed, vmax) {
  const v = Math.max(0, speed);
  if (!(vmax > 1)) return 0;
  if (v >= vmax) return -Math.min(60, (v - vmax) * 1.2);
  const u = v / vmax;
  const gears = TUNING.gearTops;
  const g = gearOf(v);
  const lo = g === 1 ? 0 : gears[g - 2];
  const hi = g === 4 ? Math.max(vmax, lo + 1) : gears[g - 1];
  const pos = clamp((v - lo) / (hi - lo), 0, 1);
  const gearFactor = 1 - TUNING.gearPullLoss * pos * (g === 4 ? 0.5 : 1);
  return TUNING.launchAccel * (1 - Math.pow(u, TUNING.accelCurve)) * gearFactor;
}

/** Slowing when off the gas: engine braking, rolling resistance and drag. */
export const coastDecel = (speed) => {
  const v = Math.max(0, speed);
  return v <= 0.05 ? 0 : 5.5 + 0.04 * v + 0.0004 * v * v;
};

/** Most the rear wheels can push with on this surface, in km/h/s. Weight shifts back under power. */
export const tractionLimit = (grip, longG = 0) =>
  KMH_PER_S_PER_G * grip * clamp(TUNING.rearShare + 0.08 * longG, 0.55, 0.85);

/** Most the brakes can slow the keke with on this surface, in km/h/s. */
export const brakeLimit = (grip) => KMH_PER_S_PER_G * grip * TUNING.brakeGrip;

/**
 * One step of speed (forward gear). Returns the new speed and fills in `d` (gear, slip, lock, pedal, longAcc).
 * input: { speed, vmax, gas, brake, grip, seats, power (0-1), paceScale }
 */
export function stepSpeed(d, input, dt) {
  const v = Math.max(0, Number(input.speed) || 0);
  const seats = clamp(input.seats, 0, 4);
  const grip = clamp(input.grip ?? 1, 0.2, 1.1);
  const T = TUNING;

  const want = input.brake ? 1 : 0;
  d.pedal += (want - d.pedal) * Math.min(1, dt / (want > d.pedal ? T.brakeRampUp : T.brakeRampDown));
  if (d.pedal < 0.001) d.pedal = 0;

  const gearBefore = d.gear;
  d.gear = gearOf(v);
  if (d.gear > gearBefore && input.gas) d.shiftT = T.shiftCutS;
  d.shiftT = Math.max(0, d.shiftT - dt);

  let a = 0;
  d.slip = 0;
  d.lock = 0;
  if (input.brake) {
    const demand = (d.pedal * T.brakeMax) / (1 + T.brakeLoadFade * seats);
    const limit = brakeLimit(grip);
    d.lock = demand > limit ? clamp((demand - limit) / limit, 0, 1) : 0;
    const braking = d.lock > 0 ? limit * (1 - 0.22 * d.lock) : demand;
    a = -(braking + coastDecel(v) * 0.6);
  } else if (input.gas) {
    const power = clamp(input.power ?? 1, 0, 1);
    const pull = fullThrottleAccel(v, input.vmax) * (1 - T.loadPull * seats) * (input.paceScale ?? 1)
      * (d.shiftT > 0 ? 0.3 : 1) * (0.62 + 0.38 * power);
    if (pull > 0) {
      const limit = tractionLimit(grip, d.longG);
      if (pull > limit) {
        d.slip = clamp((pull - limit) / limit, 0, 1);
        a = limit + (pull - limit) * 0.3;
      } else {
        a = pull;
      }
    } else {
      a = pull; // above the allowed top speed: eased back
    }
  } else {
    a = -coastDecel(v);
  }
  const next = Math.max(0, v + a * dt);
  d.longAcc = dt > 0 ? (next - v) / dt : 0;
  d.longG += (d.longAcc / KMH_PER_S_PER_G - d.longG) * Math.min(1, dt * 6);
  const g = d.gear;
  const gears = T.gearTops;
  const lo = g === 1 ? 0 : gears[g - 2];
  const hi = g === 4 ? Math.max(input.vmax || 118, lo + 1) : gears[g - 1];
  d.rpm = 0.3 + 0.7 * clamp((next - lo) / (hi - lo), 0, 1) * (input.gas ? 1 : 0.7);
  return next;
}

// ---------------------------------------------------------------------------------------------------------------------
// Steering
// ---------------------------------------------------------------------------------------------------------------------

/** How willing the keke is to change lane: 1 at low speed on a dry road, less at speed, on a slippery road, loaded. */
export function steerAgility({ speed, vmax = 118, grip = 1, seats = 0, handling = 1, stagger = 0 }) {
  const u = clamp(speed / Math.max(vmax, 1), 0, 1.2);
  const lowSpeed = 0.7 + 0.3 * Math.min(1, speed / 12);
  return clamp(
    (1 - 0.28 * u) * lowSpeed * Math.sqrt(clamp(grip, 0.2, 1.1)) * handling / (1 + 0.03 * clamp(seats, 0, 4))
      * (stagger > 0 ? 0.6 : 1),
    0.15, 1.3,
  );
}

/**
 * One step of the sideways movement: a damped spring towards `target`, with a cap on sideways speed.
 * Returns the new position across the road (lane units). input: { steer, target, speed, vmax, grip, seats, handling }
 */
export function stepSteer(d, input, dt) {
  const agility = steerAgility({ ...input, stagger: d.stagger });
  const w = TUNING.steerOmega * agility;
  const x = Number(input.steer) || 0;
  const want = w * w * ((Number(input.target) || 0) - x) - 2 * TUNING.steerZeta * w * d.latV;
  const u = clamp((input.speed || 0) / Math.max(input.vmax || 118, 1), 0, 1.2);
  const grip = clamp(input.grip ?? 1, 0.2, 1.1);
  const cap = (3.6 - 1.3 * u) * Math.pow(grip, 0.6);
  const accMax = TUNING.steerAccMax * grip;
  const target = clamp(want, -accMax, accMax);
  // The push builds up at a limited rate, so a lane change eases in instead of jumping to full sideways speed.
  d.latAcc += clamp(target - d.latAcc, -TUNING.steerJerk * dt, TUNING.steerJerk * dt);
  d.latV = clamp(d.latV + d.latAcc * dt, -cap, cap);
  d.stagger = Math.max(0, d.stagger - dt);
  return x + d.latV * dt;
}

// ---------------------------------------------------------------------------------------------------------------------
// Body: suspension, weight transfer
// ---------------------------------------------------------------------------------------------------------------------

function spring(pos, vel, target, hz, zeta, dt) {
  const w = 2 * Math.PI * hz;
  const steps = Math.max(1, Math.ceil(dt / (1 / 90)));
  const h = dt / steps;
  for (let i = 0; i < steps; i += 1) {
    vel += (-w * w * (pos - target) - 2 * zeta * w * vel) * h;
    pos += vel * h;
  }
  return [pos, vel];
}

/**
 * One step of the body. input: { speed, distanceDelta (km), seats, rough (0-1), latLanesPerS2, steerRate, vmax }
 * Fills in d.heave/pitch/roll (+ velocities), d.wobble, d.wheelAngle.
 */
export function stepBody(d, input, dt) {
  const seats = clamp(input.seats, 0, 4);
  const speed = Math.max(0, input.speed || 0);
  const move = clamp(speed / 40, 0, 1);
  const soft = 1 / Math.sqrt(1 + 0.08 * seats);
  d.distance += Math.max(0, input.distanceDelta || 0) * 1000;        // metres
  d.phase = d.distance;

  // Rough road: two slow waves along the road, so it is the same every time and costs nothing.
  const rough = clamp(input.rough ?? 0, 0, 1) * move;
  const bump = rough * 0.045 * (Math.sin(d.phase * 3.3) + 0.6 * Math.sin(d.phase * 7.6 + 1.3));

  // Weight transfer: braking dips the nose, pulling away squats the tail; passengers sag the rear.
  const pitchT = clamp(d.longG, -1.2, 1.2) * 0.055 + 0.008 * seats + rough * 0.012 * Math.sin(d.phase * 2.1);
  // A lane change rolls the body outwards (more with a load, which sits higher).
  const rollT = clamp((input.latLanesPerS2 || 0) * 3 / 60, -1, 1) * (0.075 + 0.012 * seats) * (0.5 + 0.5 * clamp(speed / 60, 0, 1));
  const heaveT = bump - 0.015 * seats - Math.abs(clamp(d.longG, -1, 1)) * 0.008;

  [d.heave, d.heaveV] = spring(d.heave, d.heaveV, heaveT, TUNING.heave.f * soft, TUNING.heave.z, dt);
  [d.pitch, d.pitchV] = spring(d.pitch, d.pitchV, pitchT, TUNING.pitch.f * soft, TUNING.pitch.z, dt);
  [d.roll, d.rollV] = spring(d.roll, d.rollV, rollT, TUNING.roll.f * soft, TUNING.roll.z, dt);
  d.heave = clamp(d.heave, -0.12, 0.12);
  d.pitch = clamp(d.pitch, -0.16, 0.16);
  d.roll = clamp(d.roll, -0.2, 0.2);

  // Spinning wheels make the tail wiggle; locked wheels shudder.
  d.wobble = (d.slip * 0.035 + d.lock * 0.02) * Math.sin(d.phase * 1.7 + d.slip * 5);
  d.wheelAngle = clamp(d.latV * 0.12, -0.45, 0.45);
  return d;
}

/** A bump from the road (pothole, kerb): 0-1. Kicks the body, not the speed. */
export function applyBump(d, strength) {
  const s = clamp(strength, 0, 1.5);
  d.heaveV -= 0.9 * s;
  d.pitchV += 0.9 * s;
  d.rollV += (d.latV >= 0 ? 1 : -1) * 0.5 * s;
}

// ---------------------------------------------------------------------------------------------------------------------
// Collisions
// ---------------------------------------------------------------------------------------------------------------------

/**
 * What a knock does. Same momentum rule as before (a heavy vehicle stops you, a light one barely slows you, never a
 * gain in speed), plus the shove and the body kick.
 * side: +1 when the other vehicle is on the keke's right, -1 on its left, 0 straight ahead/behind.
 * ahead: true when it is in front (we ran into it), false when it hit us from behind.
 */
export function collisionResponse({ playerKmh, otherKmh, playerMass: m1, otherMass: m2, side = 0, ahead = true, restitution = 0.25 }) {
  const total = m1 + m2;
  const after = (m1 * playerKmh + m2 * otherKmh + m2 * restitution * (otherKmh - playerKmh)) / total;
  const closing = Math.abs(playerKmh - otherKmh);
  const massRatio = m2 / total;
  const severity = clamp((closing - 6) / 55, 0, 1.2) * (0.6 + 0.8 * massRatio);
  const push = clamp(closing / 40, 0, 1) * (0.9 + 2.2 * massRatio);
  return {
    playerAfterKmh: clamp(after, 0, Math.max(0, playerKmh)),
    closingKmh: closing,
    massRatio,
    severity,
    latKick: -side * push,                       // lanes/s, away from the other vehicle
    rollKick: -side * 1.6 * severity,            // body tips towards the side that was hit
    pitchKick: (ahead ? -1 : 1) * 1.4 * severity, // nose dips when we run in, lifts when we are hit from behind
    heaveKick: -0.9 * severity,
    stagger: severity > 0.05 ? 0.25 + 0.35 * clamp(severity, 0, 1) : 0,
  };
}

export function applyImpact(d, r) {
  d.latV = clamp(d.latV + r.latKick, -4, 4);
  d.rollV += r.rollKick;
  d.pitchV += r.pitchKick;
  d.heaveV += r.heaveKick;
  d.stagger = Math.max(d.stagger, r.stagger);
}
