import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KERB_LANE_X, KERB_NUDGE_X, kerbYieldTarget } from '../js/renderer3d.js';

const KEKE_HALF = 0.65;      // the napep is about 1.3 m wide
const KERB_LINE = 4.86;      // kerb cylinders
const PAVEMENT_INNER = 5.0;  // the raised paving strip runs from here to x = 8.0

test('a keke in the side lane has its outer edge on the kerb line, not on the pavement', () => {
  assert.ok(KERB_LANE_X + KEKE_HALF <= KERB_LINE + 0.02, 'side lane keeps the body inside the kerb line');
});

test('a keke stopped at the kerb stays off the pavement, so the waiting passenger is not inside it', () => {
  const parked = KERB_LANE_X + KERB_NUDGE_X;
  assert.ok(parked + KEKE_HALF <= PAVEMENT_INNER + 0.001, `parked body reaches x ${(parked + KEKE_HALF).toFixed(2)}`);
  // the waiting person's starting point (see startPassengerWalk) is on the pavement and clear of the body
  const source = readFileSync(new URL('../js/KanoSceneUpgrade.js', import.meta.url), 'utf8');
  const starts = [...source.matchAll(/side \* (5\.\d+|6\.\d+)/g)].map((m) => Number(m[1]));
  assert.ok(starts.length > 0, 'walker pavement x found');
  for (const x of starts) {
    assert.ok(x >= PAVEMENT_INNER && x <= 8.0, `walker x ${x} is on the pavement`);
    assert.ok(x - 0.3 > parked + KEKE_HALF, `walker x ${x} clear of the parked body`);
  }
});

test('passing traffic eases away from a parked keke until the bodies clear each other', () => {
  const parked = KERB_LANE_X + KERB_NUDGE_X;
  for (const [type, half] of [['car', 0.95], ['suv', 0.95], ['motorcycle', 0.4], ['keke', 0.65], ['bus', 1.15], ['truck', 1.15]]) {
    const yieldX = kerbYieldTarget(1, type, parked, 3, 0);
    const gap = Math.abs(parked - (3 + yieldX));
    assert.ok(yieldX <= 0, `${type} moves toward the road centre`);
    assert.ok(gap + 1e-9 >= half + KEKE_HALF + 0.05, `${type} clears the keke: gap ${gap.toFixed(2)}`);
  }
});

test('the ease is mirrored on the left, only for the kerb side, and fades with distance', () => {
  const parked = KERB_LANE_X + KERB_NUDGE_X;
  assert.equal(kerbYieldTarget(-1, 'car', -parked, -3, 0), -kerbYieldTarget(1, 'car', parked, 3, 0), 'mirrored');
  assert.ok(kerbYieldTarget(1, 'car', parked, 0, 0) === 0, 'a car in the middle lane is left alone');
  assert.ok(kerbYieldTarget(1, 'car', parked, -3, 0) === 0, 'a car on the far side is left alone');
  assert.ok(kerbYieldTarget(1, 'car', parked, 3, 13) === 0, 'nothing happens 13 m away');
  const mid = kerbYieldTarget(1, 'car', parked, 3, 9);
  assert.ok(mid < 0 && mid > kerbYieldTarget(1, 'car', parked, 3, 0), 'the ease grows as the car comes alongside');
});
