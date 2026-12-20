import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDriveState, stepSpeed, stepSteer, stepBody, applyBump, collisionResponse, applyImpact,
  fullThrottleAccel, coastDecel, brakeLimit, tractionLimit, steerAgility, surfaceOf, playerMass, gearOf, TUNING,
} from '../js/KanoDrivingModel.mjs';

const DT = 1 / 60;
function run(seconds, fn) { for (let t = 0; t < seconds; t += DT) fn(t); }
const timeTo = (target, { vmax = 118, seats = 0, grip = 1 } = {}) => {
  const d = createDriveState(); let v = 0; let t = 0;
  while (v < target && t < 60) { v = stepSpeed(d, { speed: v, vmax, gas: true, grip, seats }, DT); t += DT; }
  return t;
};
const stopFrom = (speed, { grip = 1, seats = 0 } = {}) => {
  const d = createDriveState(); let v = speed; let t = 0; let dist = 0;
  while (v > 0.1 && t < 30) { v = stepSpeed(d, { speed: v, vmax: 118, brake: true, grip, seats }, DT); dist += v / 3.6 * DT; t += DT; }
  return { t, dist };
};

test('acceleration: a keke pulls from rest in a believable time and tapers to top speed', () => {
  const t40 = timeTo(40), t60 = timeTo(60), t100 = timeTo(100);
  assert.ok(t40 > 1.6 && t40 < 3.2, '0-40 ' + t40);
  assert.ok(t60 > 3 && t60 < 5.5, '0-60 ' + t60);
  assert.ok(t100 > 6 && t100 < 14, '0-100 ' + t100);
  assert.ok(t100 - t60 > 3 * (t60 - t40), 'the last 40 km/h take much longer than the first 20');
});

test('weight: passengers slow the pull and a worn engine pulls slower still', () => {
  assert.ok(timeTo(60, { seats: 4 }) > timeTo(60) * 1.15);
  const d = createDriveState();
  const worn = stepSpeed(d, { speed: 20, vmax: 118, gas: true, grip: 1, power: 0.58 }, DT) - 20;
  const d2 = createDriveState();
  const fine = stepSpeed(d2, { speed: 20, vmax: 118, gas: true, grip: 1, power: 1 }, DT) - 20;
  assert.ok(worn < fine * 0.85);
});

test('the gear changes cost a little pull and give a short jolt, never a stall', () => {
  const d = createDriveState(); let v = 0; const gears = new Set(); let minA = Infinity;
  run(12, () => { const n = stepSpeed(d, { speed: v, vmax: 118, gas: true, grip: 1 }, DT); minA = Math.min(minA, (n - v) / DT); v = n; gears.add(d.gear); });
  assert.deepEqual([...gears].sort(), [1, 2, 3, 4]);
  assert.ok(minA > 0, 'always speeding up on full throttle');
  assert.equal(gearOf(10), 1); assert.equal(gearOf(30), 2); assert.equal(gearOf(60), 3); assert.equal(gearOf(100), 4);
});

test('top speed: full throttle settles at the allowed top speed and an over-speed is eased back', () => {
  const d = createDriveState(); let v = 0;
  run(40, () => { v = stepSpeed(d, { speed: v, vmax: 100, gas: true, grip: 1 }, DT); });
  assert.ok(v > 98 && v <= 100.01, 'settled ' + v);
  let w = 140; run(3, () => { w = stepSpeed(d, { speed: w, vmax: 100, gas: true, grip: 1 }, DT); });
  assert.ok(w < 125);
});

test('braking: a progressive pedal, stops in a believable distance, and the road decides how far', () => {
  const dry = stopFrom(60), wet = stopFrom(60, { grip: 0.68 }), mud = stopFrom(60, { grip: 0.5 });
  assert.ok(dry.t > 1.3 && dry.t < 3, 'dry 60-0 ' + dry.t);
  assert.ok(dry.dist > 12 && dry.dist < 30, 'dry distance ' + dry.dist);
  assert.ok(wet.dist > dry.dist * 1.2, 'wet ' + wet.dist);
  assert.ok(mud.dist > wet.dist * 1.15, 'mud ' + mud.dist);
  assert.ok(stopFrom(60, { seats: 4 }).dist > dry.dist, 'a full load needs more road');
  // the pedal ramps in: the first frame brakes far less than full
  const d = createDriveState();
  const v = stepSpeed(d, { speed: 60, vmax: 118, brake: true, grip: 1 }, DT);
  assert.ok(60 - v < 0.2, 'first frame ' + (60 - v));
});

test('braking on a slippery road locks the wheels; on a dry one it does not', () => {
  const dry = createDriveState(), mud = createDriveState();
  run(0.6, () => { stepSpeed(dry, { speed: 60, vmax: 118, brake: true, grip: 1 }, DT); stepSpeed(mud, { speed: 60, vmax: 118, brake: true, grip: 0.5 }, DT); });
  assert.ok(dry.lock < 0.12, 'dry ' + dry.lock);
  assert.ok(mud.lock > 0.4, 'mud ' + mud.lock);
  assert.ok(brakeLimit(0.5) < brakeLimit(1));
});

test('coasting: lifting off slows the keke steadily, not instantly and not forever', () => {
  assert.ok(coastDecel(100) > coastDecel(50) && coastDecel(50) > coastDecel(10));
  assert.equal(coastDecel(0), 0);
  const d = createDriveState(); let v = 80; let t = 0;
  while (v > 0.5 && t < 40) { v = stepSpeed(d, { speed: v, vmax: 118, grip: 1 }, DT); t += DT; }
  assert.ok(t > 5 && t < 14, 'coast 80-0 ' + t);
});

test('traction: on a slippery road the wheels spin and the pull is weaker; on a dry road they grip', () => {
  const dry = createDriveState(), mud = createDriveState(), rain = createDriveState();
  const a = stepSpeed(dry, { speed: 5, vmax: 118, gas: true, grip: 1 }, DT) - 5;
  const b = stepSpeed(mud, { speed: 5, vmax: 118, gas: true, grip: 0.5 }, DT) - 5;
  const c = stepSpeed(rain, { speed: 5, vmax: 118, gas: true, grip: 0.68 }, DT) - 5;
  assert.equal(dry.slip, 0);
  assert.ok(mud.slip > 0.5 && rain.slip > 0.1 && mud.slip > rain.slip);
  assert.ok(b < a * 0.8 && c < a);
  assert.ok(tractionLimit(1, 0.3) > tractionLimit(1, 0), 'weight shifts back under power');
});

test('steering: it eases into a lane change (no snap), settles without overshoot, and is capped', () => {
  const d = createDriveState(); let x = 0; const vel = []; let maxX = 0; let settled = null;
  run(2, (t) => { x = stepSteer(d, { steer: x, target: 1, speed: 50, vmax: 118, grip: 1, seats: 0, handling: 1 }, DT); vel.push(d.latV); maxX = Math.max(maxX, x); if (settled === null && x > 0.95) settled = t; });
  assert.ok(vel[0] < 0.25, 'starts gently ' + vel[0]);
  assert.ok(Math.max(...vel) < 3.6 && Math.max(...vel) > 2, 'peak sideways speed ' + Math.max(...vel));
  assert.ok(vel[0] < 0.2 && vel[5] < 2.2, 'eases in over several frames');
  assert.ok(maxX < 1.03, 'overshoot ' + maxX);
  assert.ok(settled > 0.35 && settled < 1.0, 'time to 95% ' + settled);
  assert.ok(Math.abs(x - 1) < 0.01);
});

test('steering: the old rule jumped to its top sideways speed at once; the new one ramps up', () => {
  const oldFirstFrame = (1 - 0) * Math.min(1, DT * 6.6) / DT;          // lanes/s on the first frame, old rule
  const d = createDriveState(); stepSteer(d, { steer: 0, target: 1, speed: 50, vmax: 118, grip: 1 }, DT);
  assert.ok(d.latV < oldFirstFrame * 0.1, `new ${d.latV} vs old ${oldFirstFrame}`);
});

test('steering: less agile at speed, on a slippery road, with a full load and right after a knock', () => {
  const base = steerAgility({ speed: 10 });
  assert.ok(steerAgility({ speed: 110 }) < base);
  assert.ok(steerAgility({ speed: 10, grip: 0.5 }) < base);
  assert.ok(steerAgility({ speed: 10, seats: 4 }) < base);
  assert.ok(steerAgility({ speed: 10, stagger: 0.3 }) < base * 0.7);
});

test('the body: braking dips the nose, pulling away squats it, a lane change rolls it outwards', () => {
  const brake = createDriveState(), launch = createDriveState(), lane = createDriveState();
  let v = 60;
  run(0.6, () => { v = stepSpeed(brake, { speed: v, vmax: 118, brake: true, grip: 1 }, DT); stepBody(brake, { speed: v, distanceDelta: 0, seats: 0, rough: 0 }, DT); });
  assert.ok(brake.pitch < -0.02, 'nose down under braking ' + brake.pitch);
  let u = 5;
  run(0.8, () => { u = stepSpeed(launch, { speed: u, vmax: 118, gas: true, grip: 1 }, DT); stepBody(launch, { speed: u, distanceDelta: 0, seats: 0, rough: 0 }, DT); });
  assert.ok(launch.pitch > 0.01, 'nose up when pulling away ' + launch.pitch);
  let x = 0, maxRoll = 0;
  run(1.2, () => { x = stepSteer(lane, { steer: x, target: 1, speed: 60, vmax: 118, grip: 1 }, DT); stepBody(lane, { speed: 60, distanceDelta: 0, seats: 0, rough: 0, latLanesPerS2: lane.latAcc }, DT); maxRoll = Math.max(maxRoll, lane.roll); });
  assert.ok(maxRoll > 0.02 && maxRoll < 0.15, 'rolls out of a right-hand move ' + maxRoll);
});

test('the body: passengers sag it, rough road shakes it, a pothole kicks it, and it settles again', () => {
  const empty = createDriveState(), full = createDriveState();
  run(2, () => { stepBody(empty, { speed: 0, seats: 0, rough: 0 }, DT); stepBody(full, { speed: 0, seats: 4, rough: 0 }, DT); });
  assert.ok(full.heave < empty.heave - 0.04, 'sag ' + (full.heave - empty.heave));
  const smooth = createDriveState(), rough = createDriveState(); let a = 0, b = 0;
  run(6, () => { stepBody(smooth, { speed: 50, distanceDelta: 50 / 3600 * DT, seats: 0, rough: 0.05 }, DT); stepBody(rough, { speed: 50, distanceDelta: 50 / 3600 * DT, seats: 0, rough: 0.7 }, DT); a = Math.max(a, Math.abs(smooth.heave)); b = Math.max(b, Math.abs(rough.heave)); });
  assert.ok(b > a * 4, `rough ${b} vs smooth ${a}`);
  const d = createDriveState(); applyBump(d, 1); let peak = 0;
  run(0.3, () => { stepBody(d, { speed: 0, seats: 0, rough: 0 }, DT); peak = Math.max(peak, Math.abs(d.heave)); });
  assert.ok(peak > 0.02, 'pothole kick ' + peak);
  run(3, () => stepBody(d, { speed: 0, seats: 0, rough: 0 }, DT));
  assert.ok(Math.abs(d.heave) < 0.002 && Math.abs(d.pitch) < 0.002, 'settles');
});

test('the body stays stable and bounded however it is driven (random inputs, any frame time)', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const dt of [1 / 144, 1 / 60, 1 / 30, 0.05]) {
    const d = createDriveState(); let v = 0, x = 0;
    for (let i = 0; i < 4000; i += 1) {
      const gas = rnd() < 0.6, brake = !gas && rnd() < 0.5;
      v = stepSpeed(d, { speed: v, vmax: 118, gas, brake, grip: 0.5 + rnd() * 0.5, seats: Math.floor(rnd() * 5) }, dt);
      x = stepSteer(d, { steer: x, target: rnd() < 0.5 ? -1 : 1, speed: v, vmax: 118, grip: 0.7 }, dt);
      if (rnd() < 0.01) applyBump(d, rnd() * 1.5);
      stepBody(d, { speed: v, distanceDelta: v / 3600 * dt, seats: 2, rough: rnd(), latLanesPerS2: d.latAcc }, dt);
      for (const k of ['heave', 'pitch', 'roll', 'latV', 'wobble', 'rpm']) assert.ok(Number.isFinite(d[k]), `${k} at dt ${dt}`);
    }
    assert.ok(Math.abs(d.heave) <= 0.12 && Math.abs(d.pitch) <= 0.16 && Math.abs(d.roll) <= 0.2);
    assert.ok(v >= 0 && v <= 130 && Math.abs(x) < 3);
  }
});

test('collisions: a truck stops the keke, a motorbike barely slows it, speed is never gained', () => {
  const truck = collisionResponse({ playerKmh: 60, otherKmh: 0, playerMass: playerMass(2), otherMass: 8500, side: 0 });
  const bike = collisionResponse({ playerKmh: 60, otherKmh: 0, playerMass: playerMass(2), otherMass: 190, side: 0 });
  assert.ok(truck.playerAfterKmh < 8 && bike.playerAfterKmh > 38);
  assert.ok(truck.severity > bike.severity);
  const slow = collisionResponse({ playerKmh: 40, otherKmh: 60, playerMass: playerMass(0), otherMass: 1300, side: 0, ahead: false });
  assert.ok(slow.playerAfterKmh <= 40, 'a hit from behind never adds speed');
});

test('collisions: the shove is away from the other vehicle, the body kicks, and a small touch does little', () => {
  const right = collisionResponse({ playerKmh: 50, otherKmh: 20, playerMass: playerMass(1), otherMass: 1300, side: 1 });
  const left = collisionResponse({ playerKmh: 50, otherKmh: 20, playerMass: playerMass(1), otherMass: 1300, side: -1 });
  assert.ok(right.latKick < 0 && left.latKick > 0 && Math.abs(right.latKick + left.latKick) < 1e-9);
  assert.ok(right.rollKick < 0 && left.rollKick > 0);
  assert.ok(right.pitchKick < 0 && right.heaveKick < 0 && right.stagger > 0.25);
  const touch = collisionResponse({ playerKmh: 30, otherKmh: 28, playerMass: playerMass(1), otherMass: 1300, side: 1 });
  assert.ok(touch.severity < 0.02 && Math.abs(touch.latKick) < 0.2 && touch.stagger === 0);
  const d = createDriveState(); applyImpact(d, right);
  assert.ok(d.latV < 0 && d.stagger > 0.25);
});

test('collisions are stable: a knock settles, steering authority returns, nothing blows up', () => {
  const d = createDriveState(); let x = 0.3;
  applyImpact(d, collisionResponse({ playerKmh: 70, otherKmh: 0, playerMass: playerMass(3), otherMass: 9500, side: 1 }));
  assert.ok(Math.abs(d.latV) <= 4);
  run(4, () => {
    x = stepSteer(d, { steer: x, target: 0, speed: 20, vmax: 118, grip: 1 }, DT);
    stepBody(d, { speed: 20, distanceDelta: 0, seats: 3, rough: 0.1, latLanesPerS2: d.latAcc }, DT);
  });
  assert.ok(Math.abs(x) < 0.02 && Math.abs(d.latV) < 0.05, 'back in lane ' + x);
  assert.equal(d.stagger, 0);
  assert.ok(Math.abs(d.roll) < 0.01 && Math.abs(d.pitch - 0.024) < 0.01, 'back to the loaded ride height: ' + d.pitch);
});

test('surfaces: the road decides the grip, and every surface is listed with a grip and a roughness', () => {
  assert.equal(surfaceOf('clear').grip, 1);
  assert.ok(surfaceOf('muddy').grip < surfaceOf('rainPuddles').grip && surfaceOf('rainPuddles').grip < surfaceOf('clear').grip);
  assert.ok(surfaceOf('badRoad').rough > surfaceOf('clear').rough);
  assert.deepEqual(surfaceOf('somethingNew'), surfaceOf('clear'));
  assert.ok(TUNING.launchAccel <= tractionLimit(1), 'a dry launch does not spin the wheels');
});
