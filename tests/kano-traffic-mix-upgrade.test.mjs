import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chooseKanoTrafficType, getKanoTrafficFamily } from '../js/KanoTrafficMix.js';

const repairSource = await readFile(new URL('../js/KanoGameplayPresentationRepair.js', import.meta.url), 'utf8');

test('spawn weighting keeps the Kano road mix: half keke napep, 30% cars, 20% motorcycles and other', () => {
  const counts = { keke: 0, motorcycle: 0, 'four-wheel': 0 };
  const total = 10_000;
  for (let index = 0; index < total; index += 1) {
    const roll = (index + 0.5) / total;
    const type = chooseKanoTrafficType(roll, () => 0.1, true);
    counts[getKanoTrafficFamily(type)] += 1;
  }
  assert.equal(counts.keke, 5_000);
  assert.equal(counts['four-wheel'], 3_000);
  assert.equal(counts.motorcycle, 2_000);
});

test('the 30% of cars is split into cars, taxis, SUVs and a few police', () => {
  assert.equal(chooseKanoTrafficType(0.6, () => 0.10, true), 'car');
  assert.equal(chooseKanoTrafficType(0.6, () => 0.50, true), 'taxi');
  assert.equal(chooseKanoTrafficType(0.6, () => 0.80, true), 'suv');
  assert.equal(chooseKanoTrafficType(0.6, () => 0.95, true), 'police');
  for (const type of ['car', 'taxi', 'suv', 'police']) assert.equal(getKanoTrafficFamily(type), 'four-wheel');
});

test('no spawn roll makes a bus until a real bus model is supplied (the selector leaves it out on purpose)', () => {
  const seen = new Set();
  for (let roll = 0; roll < 1; roll += 0.01) for (const family of [0.05, 0.3, 0.5, 0.7, 0.8, 0.95, 0.97, 0.999]) {
    seen.add(chooseKanoTrafficType(roll, () => family, true));
    seen.add(chooseKanoTrafficType(roll, () => family, false));
  }
  assert.ok(!seen.has('bus'), 'bus is not a spawn choice');
  assert.deepEqual([...seen].sort(), ['car', 'karota', 'keke', 'motorcycle', 'police', 'suv', 'taxi', 'truck']);
});

test('the last 20% is motorcycles and trucks; the heavier KAROTA van is desktop only', () => {
  assert.equal(chooseKanoTrafficType(0.9, () => 0.10, false), 'motorcycle');
  assert.equal(chooseKanoTrafficType(0.9, () => 0.85, false), 'truck');
  assert.equal(chooseKanoTrafficType(0.9, () => 0.97, false), 'karota');
  assert.equal(chooseKanoTrafficType(0.9, () => 0.97, true), 'truck', 'phones never get the KAROTA van');
  assert.equal(getKanoTrafficFamily('truck'), 'four-wheel');
  assert.equal(getKanoTrafficFamily('karota'), 'four-wheel');
});

test('Kano presentation startup installs the tested traffic selector only for newly spawned ordinary traffic', () => {
  assert.match(repairSource, /import \{ chooseKanoTrafficType \} from '\.\/KanoTrafficMix\.js'/);
  assert.match(repairSource, /vehicle\.type = chooseKanoTrafficType\(Math\.random\(\), Math\.random, Boolean\(this\.mobile\)\)/);
  assert.match(repairSource, /if \(vehicle\?\.event \|\| vehicle\?\.convoy\) continue/);
});
