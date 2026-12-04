import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../js/KanoAnimationTrafficUpgrade.js', import.meta.url), 'utf8');

test('roadside passenger fallback leaves a real GLB person alone (no swap loop with KanoInteractionReliability)', () => {
  const start = source.indexOf('upgradeRoadsidePassengerModels() {');
  const body = source.slice(start, start + 2500);
  const guard = body.indexOf('oldPerson.userData?.modelManagerInstance');
  const swap = body.indexOf('actor.remove(oldPerson)');
  assert.ok(guard > 0, 'guard for existing GLB person is present');
  assert.ok(swap > guard, 'guard runs before any swap');
});
