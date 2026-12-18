import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAINTS, DRIVERS, MISSION_UNLOCKS, missionUnlockLevel } from '../js/config.js';
import { save } from '../js/storage.js';
import { grantMissionUnlocks } from '../js/progression.js';

const read = (file) => readFileSync(new URL(`../js/${file}`, import.meta.url), 'utf8');

test('every mission unlock points at a real paint or driver, once, in rising levels', () => {
  const seen = new Set();
  let last = 0;
  for (const unlock of MISSION_UNLOCKS) {
    const list = unlock.kind === 'paint' ? PAINTS : DRIVERS;
    assert.ok(list.some((item) => item.id === unlock.id), `${unlock.kind} ${unlock.id} exists`);
    assert.ok(!seen.has(`${unlock.kind}:${unlock.id}`), 'no duplicates');
    seen.add(`${unlock.kind}:${unlock.id}`);
    assert.ok(unlock.level >= 2 && unlock.level <= 20, 'a level a player can reach');
    assert.ok(unlock.level >= last, 'listed in level order');
    last = unlock.level;
  }
  assert.equal(MISSION_UNLOCKS[0].level, 2, 'the first reward comes after the first mission');
});

test('only things that cost money are given as rewards', () => {
  for (const unlock of MISSION_UNLOCKS) {
    const item = (unlock.kind === 'paint' ? PAINTS : DRIVERS).find((entry) => entry.id === unlock.id);
    assert.ok((item.price || 0) > 0, `${unlock.id} is not already free`);
  }
});

test('reaching a mission level opens its paint or driver once', () => {
  save.unlocks = ['ruffneck', 'baba', 'mama', 'uztaz'];
  save.unlockedPaints = ['gold'];
  assert.deepEqual(grantMissionUnlocks(1), []);
  assert.deepEqual(grantMissionUnlocks(2), ['Arewa Green paint']);
  assert.ok(save.unlockedPaints.includes('arewa-green'));
  assert.deepEqual(grantMissionUnlocks(2), [], 'asking again gives nothing twice');
  const opened = grantMissionUnlocks(6);
  assert.deepEqual(opened, ['Desert Red paint', 'Radio Lover (driver)']);
  assert.ok(save.unlocks.includes('radio-lover'));
  assert.ok(!save.unlockedPaints.includes('night-blue'), 'level 8 is not reached yet');
  grantMissionUnlocks(20);
  assert.equal(save.unlockedPaints.length, PAINTS.filter(p => !p.store).length, 'every mission paint is open by level 18 (store paints are bought, not earned)');
  assert.ok(PAINTS.filter(p => p.store).every(p => !save.unlockedPaints.includes(p.id)), 'a mission level never hands out a store paint');
  assert.ok(save.unlocks.includes('mayen-mata') && save.unlocks.includes('dan-yaro'));
});

test('something already bought is not announced as a new unlock', () => {
  save.unlocks = ['ruffneck', 'baba', 'mama', 'uztaz', 'radio-lover'];
  save.unlockedPaints = ['gold', 'arewa-green'];
  assert.deepEqual(grantMissionUnlocks(6), ['Desert Red paint']);
});

test('finishing a mission level saves it, opens the unlock and says so', () => {
  const source = read('KanoStopGuide.js');
  assert.match(source, /grantMissionUnlocks\(nextLevel\)/);
  assert.match(source, /persist\(\);/);
  assert.match(source, /🔓 Unlocked: \$\{challenge\.unlocked\}/);
  assert.match(source, /Level complete! 🔓/);
});

test('the garage tells a locked item which mission level opens it', () => {
  assert.equal(missionUnlockLevel('paint', 'arewa-green'), 2);
  assert.equal(missionUnlockLevel('driver', 'dan-yaro'), 15);
  assert.equal(missionUnlockLevel('paint', 'gold'), 0);
  const ui = read('ui.js');
  assert.match(ui, /missionUnlockLevel\('driver', driver\.id\)/);
  assert.match(ui, /missionUnlockLevel\('paint', paint\.id\)/);
  assert.match(ui, /reach mission level/);
});
