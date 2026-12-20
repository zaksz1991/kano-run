import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { vendorClashes } from '../js/KanoRoadsideVendors.js';

const life = readFileSync(new URL('../js/KanoCityLife.js', import.meta.url), 'utf8');
const vendors = readFileSync(new URL('../js/KanoRoadsideVendors.js', import.meta.url), 'utf8');

test('a roadside vendor standing on a market-street stall is put aside, the others stay', () => {
  const row = { z0: -22.1, spacing: 15.5 };   // market street stalls at ..., -6.6, -22.1, -37.6 ...
  assert.equal(vendorClashes(-20.9, row), true, '1.2 m from a stall');
  assert.equal(vendorClashes(-38.9, row), true, '1.3 m from a stall');
  assert.equal(vendorClashes(-14.3, row), false, '7.7 m from the nearest stall');
  assert.equal(vendorClashes(2.7, row), false);
  assert.equal(vendorClashes(5, null), false, 'no market street: nothing to clash with');
});

test('the extra market-stretch stalls are only on the left, where no vendors stand, and slide clear of other stalls', () => {
  assert.match(life, /for \(const side of \[-1\]\)/);
  assert.match(life, /pickStallZ\(\{ z: slot\.actor\.position\.z, comb, others \}\)/);
  assert.match(life, /if \(slot\.kcOn && !clearOfOtherStalls\(R, slot\)\) slot\.kcOn = false/);
});

test('vendors are re-checked each time the ring wraps and whenever a stall model finishes loading', () => {
  assert.match(vendors, /setAsideClashing\(k\)/);
  assert.match(vendors, /meshCount !== k\.checkedMeshes/);
});
