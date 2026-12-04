import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../js/KanoFlyoverDriveabilityUpgrade.js', import.meta.url), 'utf8');

test('buildings that only brush the service-road corridor stay visible', () => {
  assert.match(source, /dir < 0 \? box\.max\.x < lo \+ 2\.0 : box\.min\.x > hi - 2\.0/);
});
