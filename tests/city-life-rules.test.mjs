import test from 'node:test';
import assert from 'node:assert/strict';
import {
  followTargetKmh, easeSpeedKmh, laneIsFree, laneShiftYaw, laneShiftVelocity, smoothStep, vehicleLengthM,
  isMarketKm, isMarketRoute, marketIsOpen, isNight, kmAtZ, attractorCapacity, chooseAttractor, facingYaw,
  hornsPerMinute, bedLevels, panForX, WORLD_UNITS_PER_KM, stepHawker, pickHawkX, HAWK_KERB_X, pickStallZ, loopDistance } from '../js/KanoCityLifeRules.mjs';

test('a free road lets a vehicle keep its own speed; closing on a slower one eases it down to the leader', () => {
  assert.equal(followTargetKmh({ gapM: 80, vFollowerKmh: 34, vLeaderKmh: 16, cruiseKmh: 34 }), 34);
  assert.equal(followTargetKmh({ gapM: 3, vFollowerKmh: 34, vLeaderKmh: 40, cruiseKmh: 34 }), 34, 'a faster leader needs no braking');
  const near = followTargetKmh({ gapM: 6, vFollowerKmh: 34, vLeaderKmh: 16, cruiseKmh: 34 });
  assert.ok(near <= 18, `close behind a 16 km/h truck it should be near 16 km/h, got ${near}`);
  const touching = followTargetKmh({ gapM: 0.5, vFollowerKmh: 20, vLeaderKmh: 16, cruiseKmh: 34 });
  assert.ok(touching < 16, 'nearly touching: drop back below the leader to open the gap');
  const mid = followTargetKmh({ gapM: 18, vFollowerKmh: 34, vLeaderKmh: 16, cruiseKmh: 34 });
  assert.ok(mid > near && mid < 34, 'in between it eases');
});

test('speed eases: gentle acceleration, firm braking, a hard stop when close', () => {
  assert.ok(Math.abs(easeSpeedKmh(10, 30, 0.1) - 10.9) < 1e-9, 'accelerates 9 km/h per second');
  assert.equal(easeSpeedKmh(10, 10.4, 0.1), 10.4);
  assert.ok(Math.abs(easeSpeedKmh(30, 10, 0.1, 50) - 27.8) < 1e-9, 'brakes 22 km/h per second on an open road');
  assert.ok(Math.abs(easeSpeedKmh(30, 10, 0.1, 4) - 25.8) < 1e-9, 'brakes harder when the gap is short');
  assert.ok(Math.abs(easeSpeedKmh(30, 0, 0.1, 1.5) - 21) < 1e-9, 'and hardest when nearly touching');
  assert.equal(easeSpeedKmh(30, 29.9, 0.1, 50), 29.9, 'never goes below the target');
  assert.equal(easeSpeedKmh(30, 0, 5, 1.5), 7.5, 'one step is capped, so a long frame cannot jump the speed');
});

test('a lane is free only when nobody is where the vehicle would end up', () => {
  const vehicles = [{ lane: 2, depth: 0.50, speedKmh: 20, type: 'car' }, { lane: 0, depth: 0.52, speedKmh: 20, type: 'keke' }];
  assert.equal(laneIsFree({ lane: 2, depth: 0.50, type: 'car', speedKmh: 20, vehicles }), false);
  assert.equal(laneIsFree({ lane: 1, depth: 0.50, type: 'car', speedKmh: 20, vehicles }), true);
  assert.equal(laneIsFree({ lane: 2, depth: 0.80, type: 'car', speedKmh: 20, vehicles }), true);
  // a fast vehicle coming up from behind in that lane needs more room than a slow one
  const closing = [{ lane: 1, depth: 0.465, speedKmh: 36, type: 'car' }];
  const idle = [{ lane: 1, depth: 0.465, speedKmh: 20, type: 'car' }];
  assert.equal(laneIsFree({ lane: 1, depth: 0.50, type: 'car', speedKmh: 20, vehicles: closing }), false);
  assert.equal(laneIsFree({ lane: 1, depth: 0.50, type: 'car', speedKmh: 20, vehicles: idle }), false);
  const further = [{ lane: 1, depth: 0.38, speedKmh: 20, type: 'car' }];
  assert.equal(laneIsFree({ lane: 1, depth: 0.50, type: 'car', speedKmh: 20, vehicles: further }), true);
  // oncoming vehicles are not in this lane's queue
  assert.equal(laneIsFree({ lane: 0, depth: 0.52, type: 'car', vehicles: [{ lane: 0, depth: 0.52, direction: -1, type: 'car' }] }), true);
});

test('the nose turns into a lane change: right is negative yaw, left is positive', () => {
  const e = 0.5;
  const right = laneShiftYaw(laneShiftVelocity(1, 2, e, 1.6), 6);
  const left = laneShiftYaw(laneShiftVelocity(2, 1, e, 1.6), 6);
  assert.ok(right < 0 && left > 0);
  assert.ok(Math.abs(right) < 0.5, 'a gentle angle, never a spin');
  assert.equal(laneShiftVelocity(1, 2, 0, 1.6), 0);
  assert.equal(laneShiftVelocity(1, 2, 1, 1.6), 0);
  assert.equal(smoothStep(0), 0);
  assert.equal(smoothStep(1), 1);
});

test('vehicle lengths are real: a bus is longer than a car, a car longer than a motorcycle', () => {
  assert.ok(vehicleLengthM('bus') > vehicleLengthM('truck'));
  assert.ok(vehicleLengthM('truck') > vehicleLengthM('car'));
  assert.ok(vehicleLengthM('car') > vehicleLengthM('keke'));
  assert.ok(vehicleLengthM('keke') > vehicleLengthM('motorcycle'));
  assert.ok(vehicleLengthM('unknown-type') > 3);
});

test('market districts: more of a market route, fewer elsewhere, same answer for the same place', () => {
  const share = (marketRoute) => {
    let on = 0;
    const n = 4000;
    for (let i = 0; i < n; i += 1) if (isMarketKm(i * 0.01, { marketRoute })) on += 1;
    return on / n;
  };
  const market = share(true);
  const other = share(false);
  assert.ok(market > 0.5 && market < 0.65, `market route share ${market}`);
  assert.ok(other > 0.25 && other < 0.35, `other route share ${other}`);
  assert.equal(isMarketKm(3.21, { marketRoute: true }), isMarketKm(3.21, { marketRoute: true }));
  assert.equal(isMarketKm(Number.NaN), false);
  assert.ok(isMarketRoute('Kurmi Market') && isMarketRoute('Sabon Gari') && isMarketRoute('Dawanau'));
  assert.ok(!isMarketRoute('Zoo Road') && !isMarketRoute(undefined));
});

test('stalls are open in the day and shut at night; night is night', () => {
  assert.equal(marketIsOpen(7 * 60), true);
  assert.equal(marketIsOpen(13 * 60), true);
  assert.equal(marketIsOpen(22 * 60), false);
  assert.equal(marketIsOpen(3 * 60), false);
  assert.equal(marketIsOpen(null), true, 'no clock: open');
  assert.equal(isNight(23 * 60), true);
  assert.equal(isNight(12 * 60), false);
  assert.equal(isNight(undefined), false);
});

test('a roadside object keeps its place on the route: km at z follows the renderer anchors', () => {
  const km = 1.25;
  // an object anchored at km+0.1 sits 100.8 units ahead of the reference plane
  const z = 2 - 0.1 * WORLD_UNITS_PER_KM;
  assert.ok(Math.abs(kmAtZ(km, z) - (km + 0.1)) < 1e-9);
});

test('people choose a place with room: capacity is respected and a roll above the chance means just walk', () => {
  const places = [
    { type: 'stall', z: -120, side: 1, taken: 2 },
    { type: 'bus', z: -130, side: -1, taken: 0 },
  ];
  // phones: a stall holds 2, so the full stall is skipped and the bus stop is chosen
  const pick = chooseAttractor(places, { mobile: true, roll: 0, pick: 0 });
  assert.equal(pick.type, 'bus');
  assert.equal(chooseAttractor(places, { mobile: true, roll: 0.95, pick: 0 }), null);
  assert.equal(chooseAttractor([], { mobile: true, roll: 0, pick: 0 }), null);
  // desktop: the stall still has room for a third
  assert.equal(chooseAttractor(places, { mobile: false, roll: 0, pick: 0 }).type, 'stall');
  assert.ok(attractorCapacity('stall', true) < attractorCapacity('stall', false));
  assert.equal(attractorCapacity('nothing', false), 0);
  // weights: a stall is more likely than a bench
  let stall = 0;
  const mix = [{ type: 'stall', taken: 0 }, { type: 'bench', taken: 0 }];
  for (let i = 0; i < 400; i += 1) if (chooseAttractor(mix, { mobile: false, roll: 0, pick: i / 400 }).type === 'stall') stall += 1;
  assert.ok(stall > 250, `stalls chosen ${stall} of 400`);
});

test('people face the stall or the road: yaw depends on the side and on which way the model faces', () => {
  assert.equal(facingYaw(1, 1), Math.PI / 2);
  assert.equal(facingYaw(-1, 1), -Math.PI / 2);
  assert.ok(Math.abs(facingYaw(1, -1) - (Math.PI / 2 + Math.PI)) < 1e-9);
});

test('drivers honk more in a jam and in the market, less at night and in the Friday prayer hour', () => {
  const base = hornsPerMinute({ density: 1 });
  assert.ok(hornsPerMinute({ density: 1, redQueue: 3 }) > base);
  assert.ok(hornsPerMinute({ density: 1, market: true }) > base);
  assert.ok(hornsPerMinute({ density: 1, night: true }) < base / 2);
  assert.ok(hornsPerMinute({ density: 1, jumuah: true }) < base);
  assert.ok(hornsPerMinute({ density: 9, redQueue: 99, market: true }) <= 14);
  assert.ok(hornsPerMinute({ density: 0 }) >= 0);
});

test('recorded layers: market only in the market by day, crowd follows the people, night only at night', () => {
  const day = bedLevels({ market: true, crowdNearby: 6, density: 1.3 });
  assert.equal(day.market, 1);
  assert.equal(day.crowd, 1);
  assert.equal(day.night, 0);
  const night = bedLevels({ market: true, crowdNearby: 6, density: 1.3, night: true });
  assert.equal(night.market, 0);
  assert.equal(night.night, 1);
  assert.ok(night.street < day.street);
  assert.ok(bedLevels({ crowdNearby: 0 }).crowd === 0);
  assert.ok(panForX(-9) < 0 && panForX(9) > 0 && Math.abs(panForX(100)) <= 0.9);
});

// ---- hawkers at a red light --------------------------------------------------------------------------------------------

const makeHawker = (side = 1) => ({ type: 'hawk', side, mode: 'wait', x: side * HAWK_KERB_X, speed: 1.1, startAt: null });
const seq = (...values) => { let i = 0; return () => values[Math.min(i++, values.length - 1)]; };

test('a hawker stays at the kerb while the light is green, and only starts once it has been red a moment', () => {
  const h = makeHawker();
  stepHawker(h, 0.1, { state: 'green', left: 20, redAge: 0 }, 0);
  assert.equal(h.mode, 'wait');
  stepHawker(h, 0.1, { state: 'red', left: 38, redAge: 0.4 }, 1);
  assert.equal(h.mode, 'wait', 'not until it has been red for more than a second');
  stepHawker(h, 0.1, { state: 'red', left: 36, redAge: 2 }, 2, () => 0);
  stepHawker(h, 0.1, { state: 'red', left: 35, redAge: 3 }, 2.1, () => 0);
  assert.equal(h.mode, 'work');
});

test('a hawker does not go out for the last seconds of a red light', () => {
  const h = makeHawker();
  stepHawker(h, 0.1, { state: 'red', left: 6, redAge: 34 }, 5, () => 0);
  stepHawker(h, 0.1, { state: 'red', left: 5.9, redAge: 34.1 }, 6, () => 0);
  assert.equal(h.mode, 'wait');
});

test('a working hawker walks to a gap, stands facing the drivers, then moves to another gap', () => {
  const h = { ...makeHawker(), mode: 'work', targetX: -1.5, holding: false, holdT: 0, x: HAWK_KERB_X };
  const red = { state: 'red', left: 30, redAge: 8 };
  let moved = false; let stood = false;
  for (let i = 0; i < 60 * 12; i += 1) {
    const r = stepHawker(h, 1 / 60, red, 10 + i / 60, seq(0.2, 0.8, 0.5));
    if (r.moving) moved = true;
    if (!r.moving && h.holding) { stood = true; assert.equal(r.look, 0, 'standing means facing the cars'); }
    assert.ok(Math.abs(h.x) <= HAWK_KERB_X + 1e-9, 'never beyond the kerb');
  }
  assert.ok(moved && stood);
  assert.ok(Math.abs(h.x) <= 4.6 + 1e-9, `it works inside the carriageway, not at ${h.x}`);
});

test('a hawker leaves for the kerb before the light goes green and then hands back to ordinary walking', () => {
  const h = { ...makeHawker(1), mode: 'work', targetX: 1, holding: true, holdT: 0, holdFor: 99, x: 1 };
  let done = false;
  for (let i = 0; i < 60 * 10 && !done; i += 1) {
    const r = stepHawker(h, 1 / 60, { state: 'red', left: 3, redAge: 37 }, 50 + i / 60);
    done = r.done;
  }
  assert.ok(done, 'it reached the kerb');
  assert.equal(h.x, HAWK_KERB_X);
  assert.equal(h.mode, 'leave');
  const g = { ...makeHawker(-1), mode: 'work', targetX: 0, holding: true, holdT: 0, holdFor: 99, x: 0 };
  stepHawker(g, 0.1, { state: 'green', left: 20, redAge: 0 }, 60);
  assert.equal(g.mode, 'leave', 'a green light sends them back at once');
});

test('pickHawkX stays in the carriageway and covers all three lanes', () => {
  const lanes = new Set();
  for (let i = 0; i < 300; i += 1) {
    const x = pickHawkX();
    assert.ok(x >= -4.6 && x <= 4.6);
    lanes.add(Math.round(x / 3));
  }
  assert.ok(lanes.has(-1) && lanes.has(0) && lanes.has(1), `lanes reached: ${[...lanes]}`);
});

test('loopDistance measures across the wrap of the road loop', () => {
  assert.equal(loopDistance(-240, 2, 245), 3);
  assert.equal(loopDistance(-10, -20, 245), 10);
});

test('pickStallZ moves an extra stall to the middle between the existing row of stalls', () => {
  const comb = { z0: -9, spacing: 15.5 };               // existing stalls at -9, -24.5, -40 ...
  const pick = pickStallZ({ z: -40.5, comb });           // starts 0.5 m from a stall
  assert.ok(pick, 'a free spot is found');
  assert.ok(Math.abs(pick.gap - 7.5) < 0.6, 'ends about halfway between two stalls: ' + pick.gap);
  assert.ok(pick.gap >= 4.5);
});

test('pickStallZ keeps away from the road\'s own stalls too, across the loop wrap', () => {
  const comb = { z0: -9, spacing: 20 };                  // stalls at -9, -29, -49, -69 ...
  const pick = pickStallZ({ z: -57, comb, others: [-58] });
  assert.ok(pick && loopDistance(pick.z, -58) >= 4.5 && pick.gap >= 4.5, 'clear of both: ' + JSON.stringify(pick));
  // a stall at +1 is only 3 m from one at -241 on a 245 m loop: it has to move away across the wrap
  const wrapped = pickStallZ({ z: 1, comb: null, others: [-241], loop: 245 });
  assert.ok(wrapped && loopDistance(wrapped.z, -241, 245) >= 4.5);
});

test('pickStallZ gives up (null) when there is no room, so the stall stays away that lap', () => {
  assert.equal(pickStallZ({ z: 0, comb: { z0: 0, spacing: 6 }, minGap: 4.5 }), null);
  assert.equal(pickStallZ({ z: 0, others: [-4, -2, 0, 2, 4, 6, -6], minGap: 4.5 }), null);
});
