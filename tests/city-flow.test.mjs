import test from 'node:test';
import assert from 'node:assert/strict';

// The flow module patches Game.prototype when it loads; the browser shim lets game.js load in Node.
globalThis.window = globalThis;
const { flowStep } = await import('../js/KanoCityFlow.js');
const { vehicleLengthM, DEPTH_METRES } = await import('../js/KanoCityLifeRules.mjs');

const PLAYER_KMH = 32;
const make = (type, lane, depth, speedKmh, extra = {}) => ({ id: `${type}-${lane}-${depth}`, type, lane, direction: 1, depth, speedKmh, ...extra });

/** The game's own motion in miniature: depth falls by the closing speed. */
function advance(game, dt) {
  for (const v of game.s.traffic) v.depth -= ((PLAYER_KMH - v.speedKmh) / 3.6 / DEPTH_METRES) * dt;
}

function minBumperGap(game) {
  let min = Infinity;
  const list = game.s.traffic;
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i]; const b = list[j];
      if (Math.abs(a.lane - b.lane) >= 0.72) continue;
      const gap = Math.abs(a.depth - b.depth) * DEPTH_METRES - (vehicleLengthM(a.type) + vehicleLengthM(b.type)) / 2;
      if (gap < min) min = gap;
    }
  }
  return min;
}

test('a quick car behind a slow truck in the same lane no longer drives through it', () => {
  // all three lanes busy, so it cannot change lane and must hold its distance instead
  const game = { s: { roadMode: 'oneway', steer: 0, traffic: [
    make('truck', 1, 0.62, 16), make('car', 1, 0.34, 34),
    make('car', 0, 0.33, 22), make('keke', 0, 0.62, 22), make('keke', 2, 0.35, 22), make('keke', 2, 0.64, 22),
  ] } };
  let worst = Infinity;
  for (let i = 0; i < 60 * 25; i += 1) {
    flowStep(game, 1 / 60);
    advance(game, 1 / 60);
    worst = Math.min(worst, minBumperGap(game));
  }
  assert.ok(worst > 0.2, `vehicles overlapped: the smallest gap between bumpers was ${worst.toFixed(2)} m`);
});

test('the follower slows to the leader\'s speed instead of keeping its own', () => {
  const game = { s: { roadMode: 'oneway', steer: 0, traffic: [make('truck', 1, 0.60, 16), make('car', 1, 0.40, 34),
    make('car', 0, 0.40, 22), make('car', 2, 0.40, 22), make('keke', 0, 0.62, 22), make('keke', 2, 0.62, 22)] } };
  for (let i = 0; i < 60 * 20; i += 1) { flowStep(game, 1 / 60); advance(game, 1 / 60); }
  const car = game.s.traffic.find((v) => v.type === 'car' && v.lane === 1);
  assert.ok(car, 'the car is still in its lane (it had no free lane to pass in)');
  assert.ok(car.speedKmh < 20, `the car should have settled near the truck's 16 km/h, not ${car.speedKmh.toFixed(1)}`);
});

test('a vehicle held up with a free lane beside it changes lane, the nose turns, and it ends up straight in the new lane', () => {
  const game = { s: { roadMode: 'oneway', steer: 0, traffic: [make('truck', 1, 0.70, 14), make('car', 1, 0.42, 34, { kfCooldown: 0 })] } };
  const car = game.s.traffic[1];
  let sawYaw = false;
  let sawFraction = false;
  // the module only changes lane 7 times in 10 and picks the side at random: pin both so the test is not a coin toss
  const realRandom = Math.random;
  Math.random = () => 0.1;
  try {
    for (let i = 0; i < 60 * 14 && !(car.lane !== 1 && !car.kfShift); i += 1) {
      flowStep(game, 1 / 60);
      advance(game, 1 / 60);
      if (Math.abs(car.visualYaw || 0) > 0.01) sawYaw = true;
      if (car.lane !== Math.round(car.lane)) sawFraction = true;
    }
  } finally {
    Math.random = realRandom;
  }
  assert.ok(car.lane === 0 || car.lane === 2, `it should end in lane 0 or 2, not ${car.lane}`);
  assert.equal(car.visualYaw, 0, 'straight again after the change');
  assert.ok(sawYaw && sawFraction, 'it turned and slid across, it did not jump');
});

test('a lane change is never made into a lane that is occupied, nor into the oncoming lane on a two-way road', () => {
  const blocked = { s: { roadMode: 'oneway', steer: 0, traffic: [make('truck', 1, 0.70, 14), make('car', 1, 0.42, 34),
    make('keke', 0, 0.43, 20), make('keke', 2, 0.41, 20)] } };
  for (let i = 0; i < 60 * 10; i += 1) { flowStep(blocked, 1 / 60); advance(blocked, 1 / 60); }
  assert.equal(blocked.s.traffic[1].kfShift ?? null, null);
  assert.equal(blocked.s.traffic[1].lane, 1);

  const twoWay = { s: { roadMode: 'twoway', steer: 0, traffic: [make('truck', 1, 0.70, 14), make('car', 1, 0.42, 34), make('keke', 2, 0.43, 20)] } };
  for (let i = 0; i < 60 * 10; i += 1) { flowStep(twoWay, 1 / 60); advance(twoWay, 1 / 60); }
  assert.notEqual(twoWay.s.traffic[1].lane, 0, 'lane 0 carries oncoming traffic on a two-way road');
});

test('trucks and buses do not weave, and a vehicle stopped at a red light stays stopped', () => {
  const game = { s: { roadMode: 'oneway', steer: 0, traffic: [make('bus', 1, 0.42, 34), make('truck', 1, 0.7, 14)] } };
  for (let i = 0; i < 60 * 10; i += 1) { flowStep(game, 1 / 60); advance(game, 1 / 60); }
  assert.equal(game.s.traffic[0].lane, 1);

  const light = { s: { roadMode: 'oneway', steer: 0, traffic: [make('car', 1, 0.5, 0, { signalOrig: 20 }), make('car', 2, 0.5, 20)] } };
  for (let i = 0; i < 60 * 3; i += 1) flowStep(light, 1 / 60);
  assert.equal(light.s.traffic[0].speedKmh, 0, 'the red-light hold is respected');
});

test('another module changing a vehicle\'s speed (a green light) becomes its new cruising speed', () => {
  const game = { s: { roadMode: 'oneway', steer: 0, traffic: [make('car', 1, 0.5, 0, { signalOrig: 22 }), make('keke', 2, 0.9, 20)] } };
  for (let i = 0; i < 30; i += 1) flowStep(game, 1 / 60);
  game.s.traffic[0].speedKmh = 22; // the light goes green and restores the speed
  for (let i = 0; i < 60 * 4; i += 1) flowStep(game, 1 / 60);
  assert.ok(game.s.traffic[0].speedKmh > 20, `it should move off again, not stay at ${game.s.traffic[0].speedKmh}`);
});

test('a driver held up for a while honks, and a free road is quiet', () => {
  const honks = [];
  globalThis.dispatchEvent = (event) => honks.push(event);
  globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
  try {
    const stuck = { s: { roadMode: 'oneway', steer: 0, traffic: [make('truck', 1, 0.60, 14), make('car', 1, 0.50, 34),
      make('car', 0, 0.50, 22), make('car', 2, 0.50, 22), make('keke', 0, 0.62, 22), make('keke', 2, 0.62, 22)] } };
    for (let i = 0; i < 60 * 14; i += 1) { flowStep(stuck, 1 / 60); advance(stuck, 1 / 60); }
    assert.ok(honks.length >= 1, 'a driver stuck behind a truck should honk');
    assert.equal(honks[0].type, 'kano:traffic-honk');
    assert.ok(Number.isFinite(honks[0].detail.x) && Number.isFinite(honks[0].detail.depth));
    honks.length = 0;
    const free = { s: { roadMode: 'oneway', steer: 0, traffic: [make('car', 0, 0.5, 30), make('car', 1, 0.5, 30), make('car', 2, 0.5, 30)] } };
    for (let i = 0; i < 60 * 14; i += 1) { flowStep(free, 1 / 60); advance(free, 1 / 60); }
    assert.equal(honks.length, 0);
  } finally {
    delete globalThis.dispatchEvent;
    delete globalThis.CustomEvent;
  }
});

test('oncoming traffic and broken records are left alone', () => {
  const game = { s: { roadMode: 'twoway', steer: 0, traffic: [make('car', 0, 0.5, 30, { direction: -1 }), make('car', 0, 0.5, 20, { direction: -1 }), { type: 'car' }, null] } };
  assert.doesNotThrow(() => { for (let i = 0; i < 120; i += 1) flowStep(game, 1 / 60); });
  assert.equal(game.s.traffic[0].speedKmh, 30);
});
