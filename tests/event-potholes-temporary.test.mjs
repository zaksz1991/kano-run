import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../js/game.js';

globalThis.window = globalThis;
if (typeof globalThis.dispatchEvent !== 'function') globalThis.dispatchEvent = () => true;

function makeGame() {
  const ui = {
    bind(game) { this.game = game; },
    startPlay() {}, show() {}, hide() {}, toast() {}, update() {},
    event() {}, hideEvent() {}, gameOver() {},
  };
  const audio = { start() {}, engine() {}, horn() {}, pickup() {}, crash() {}, beep() {} };
  const game = new Game(ui, audio, { mobile: true });
  game.start('career');
  game.s.zones = [];
  for (let i = 0; i < 5; i += 1) game.spawnZone(i);
  return game;
}

function withRandom(value, callback) {
  const original = Math.random;
  Math.random = () => value;
  try { return callback(); } finally { Math.random = original; }
}

test('a bad-road event adds two temporary potholes', () => {
  const game = makeGame();
  const before = game.s.zones.length;
  game.s.lifeEventTimer = 0;
  game.s.event = null;
  withRandom(0.35, () => game.updateEnvironment(0.016)); // 0.35 picks "badRoad" (index 3 of 10)
  assert.equal(game.s.environment, 'badRoad');
  const extra = game.s.zones.filter((zone) => zone.temporary);
  assert.equal(extra.length, 2);
  assert.ok(extra.every((zone) => zone.type === 'pothole'));
  assert.equal(game.s.zones.length, before + 2);
});

test('after a bad road is driven past, the road is back to its normal number of stops (no stops pile up)', () => {
  const game = makeGame();
  const normal = game.s.zones.length;
  game.s.lifeEventTimer = 0;
  game.s.event = null;
  withRandom(0.35, () => game.updateEnvironment(0.016));
  assert.equal(game.s.zones.filter((zone) => zone.temporary).length, 2);

  game.s.reverse = false;
  game.s.speed = 90;
  game.s.signedSpeed = 90;
  game.s.steer = 1; // not lined up with the potholes in the middle lane, so they are passed, not hit
  game.s.eventCooldown = 999;
  for (let step = 0; step < 900; step += 1) {
    game.s.speed = 90;
    game.s.signedSpeed = 90;
    game.moveZones(0.05);
  }
  assert.equal(game.s.zones.filter((zone) => zone.temporary).length, 0, 'event potholes should be gone');
  assert.equal(game.s.zones.length, normal, 'each event used to leave two extra stops behind for the rest of the session');
});

test('repeated bad roads do not make the road busier each time', () => {
  const game = makeGame();
  const normal = game.s.zones.length;
  for (let round = 0; round < 4; round += 1) {
    game.s.lifeEventTimer = 0;
    game.s.event = null;
    game.s.environment = 'clear';
    withRandom(0.35, () => game.updateEnvironment(0.016));
    game.s.steer = 1;
    for (let step = 0; step < 900; step += 1) {
      game.s.speed = 90;
      game.s.signedSpeed = 90;
      game.moveZones(0.05);
    }
  }
  assert.equal(game.s.zones.length, normal);
});

test('game.js marks event potholes temporary and does not replace them', () => {
  const source = readFileSync(new URL('../js/game.js', import.meta.url), 'utf8');
  assert.match(source, /temporary: true,/);
  assert.match(source, /if \(!zone\.temporary\) this\.spawnZone\(\);/);
});
