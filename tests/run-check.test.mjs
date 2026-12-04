import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRun } from '../api/_run-check.js';

test('an honest 20 minute run is accepted', () => {
  assert.equal(checkRun({ score: 24_000, distance: 9.5, seconds: 1200 }), null);
});

test('a long strong run is accepted', () => {
  assert.equal(checkRun({ score: 250_000, distance: 70, seconds: 3600 }), null);
});

test('huge money in a few seconds is rejected', () => {
  assert.equal(checkRun({ score: 9_999_999, distance: 0.3, seconds: 30 }), 'implausible_run');
});

test('distance faster than any keke can drive is rejected', () => {
  assert.equal(checkRun({ score: 500, distance: 400, seconds: 60 }), 'implausible_run');
});

test('older clients without a time are judged by distance', () => {
  assert.equal(checkRun({ score: 30_000, distance: 8 }), null);
  assert.equal(checkRun({ score: 5_000_000, distance: 8 }), 'implausible_run');
});

test('bad numbers are refused', () => {
  assert.equal(checkRun({ score: -1, distance: 1, seconds: 10 }), 'invalid_score');
  assert.equal(checkRun({ score: 10, distance: 5000, seconds: 10 }), 'invalid_distance');
  assert.equal(checkRun({ score: 10, distance: 1, seconds: 'abc' }), 'invalid_time');
  assert.equal(checkRun({ score: 10, distance: 1, seconds: 999_999 }), 'invalid_time');
});
