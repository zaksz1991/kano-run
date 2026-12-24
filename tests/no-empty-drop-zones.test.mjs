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
  return game;
}

function withRandom(value, callback) {
  const original = Math.random;
  Math.random = () => value;
  try { return callback(); } finally { Math.random = original; }
}

test('with nobody aboard the road never spawns a drop-off stop', () => {
  const game = makeGame();
  game.s.passengers = [];
  // 0.5 is inside the 0.42 to 0.76 band that used to be a drop-off.
  for (let i = 0; i < 20; i += 1) withRandom(0.5, () => game.spawnZone());
  assert.equal(game.s.zones.length, 20);
  assert.ok(game.s.zones.every((zone) => zone.type !== 'drop'));
  assert.ok(game.s.zones.some((zone) => zone.type === 'pickup'));
});

test('a spread of rolls with nobody aboard still gives no drop-off', () => {
  const game = makeGame();
  game.s.passengers = [];
  for (let i = 0; i < 400; i += 1) game.spawnZone();
  assert.equal(game.s.zones.filter((zone) => zone.type === 'drop').length, 0);
});

test('with a passenger aboard drop-offs still appear', () => {
  const game = makeGame();
  game.s.passengers = [{ name: 'Ado', dest: 'Sabon Gari', fare: 500 }];
  for (let i = 0; i < 60; i += 1) game.spawnZone();
  assert.ok(game.s.zones.some((zone) => zone.type === 'drop'));
});

test('when the last passenger leaves, far drop-offs become pick-ups with a new id', () => {
  const game = makeGame();
  game.s.passengers = [{ name: 'Ado', dest: 'Sabon Gari', fare: 500 }];
  game.s.zones = [
    { id: 'far', type: 'drop', lane: 0, side: -1, roadside: true, depth: 0.9, dest: 'Sabon Gari', seats: 0, hub: false, stopName: '', label: 'DROP OFF · Sabon Gari' },
    { id: 'near', type: 'drop', lane: 2, side: 1, roadside: true, depth: 0.3, dest: 'Sabon Gari', seats: 0, hub: false, stopName: '', label: 'DROP OFF · Sabon Gari' },
  ];
  game.retargetStaleDropZones();
  assert.deepEqual(game.s.zones.map((zone) => zone.id), ['far', 'near'], 'nothing changes while someone is aboard');

  game.s.passengers = [];
  game.retargetStaleDropZones();
  const far = game.s.zones.find((zone) => zone.depth === 0.9);
  assert.ok(far, 'the far stop keeps its place on the road');
  assert.equal(far.type, 'pickup');
  assert.equal(far.side, -1);
  assert.notEqual(far.id, 'far', 'a new id makes the renderer build the pick-up sign and waiting people');
  assert.ok(far.label.includes('PICK UP') || far.label.includes('KEKE STOP'));
  const near = game.s.zones.find((zone) => zone.depth === 0.3);
  assert.equal(near.type, 'drop', 'a stop already on screen is not swapped in view');
  assert.equal(game.s.zones.length, 2);
});

test('a far drop-off for a passenger who already got out is re-made for one who is still aboard', () => {
  const game = makeGame();
  game.s.passengers = [
    { name: 'Zainab', dest: 'Rijiya', fare: 400 },
    { name: 'Amina', dest: 'Kurmi Market', fare: 400 },
  ];
  game.s.zones = [
    { id: 'old', type: 'drop', lane: 0, side: -1, roadside: true, depth: 0.8, dest: 'Kundila', seats: 0, hub: false, stopName: '', label: 'DROP OFF · Kundila' },
    { id: 'keep', type: 'drop', lane: 2, side: 1, roadside: true, depth: 0.7, dest: 'Rijiya', seats: 0, hub: false, stopName: '', label: 'DROP OFF · Rijiya' },
    { id: 'spare', type: 'drop', lane: 2, side: 1, roadside: true, depth: 1.1, dest: 'Sabon Gari', seats: 0, hub: false, stopName: '', label: 'DROP OFF · Sabon Gari' },
  ];
  game.retargetStaleDropZones();
  const byDepth = (d) => game.s.zones.find((zone) => zone.depth === d);
  assert.equal(byDepth(0.7).id, 'keep', 'a stop somebody asked for is untouched');
  const remade = byDepth(0.8);
  assert.equal(remade.type, 'drop');
  assert.ok(['Rijiya', 'Kurmi Market'].includes(remade.dest));
  assert.notEqual(remade.id, 'old');
  assert.equal(remade.label, `DROP OFF · ${remade.dest}`);
  const wantedDests = game.s.zones.filter((zone) => zone.type === 'drop').map((zone) => zone.dest);
  assert.ok(wantedDests.includes('Kurmi Market'), 'the passenger without a stop now has one');
  assert.ok(!wantedDests.includes('Kundila'));
  assert.ok(!wantedDests.includes('Sabon Gari'));
});

test('a full keke at a stop says so once, not every frame', () => {
  const game = makeGame();
  const toasts = [];
  game.ui.toast = (text) => toasts.push(text);
  game.s.capacity = 1;
  game.s.passengers = [{ name: 'Ado', dest: 'Sabon Gari', fare: 500, seats: 1 }];
  const zone = { type: 'pickup', hub: false, seats: 1, dest: 'Rijiya' };
  for (let i = 0; i < 30; i += 1) assert.equal(game.pickup(zone), false);
  assert.equal(toasts.filter((text) => text.includes('Keke full')).length, 1);
  game.s.elapsed += 3.5;
  game.pickup(zone);
  assert.equal(toasts.filter((text) => text.includes('Keke full')).length, 2);
});

test('an empty drop-off is not a stop: no warning, no pull-in, no "No passengers onboard"', () => {
  const source = readFileSync(new URL('../js/game.js', import.meta.url), 'utf8');
  assert.match(source, /const idleDrop = zone\.type === 'drop' && !s\.passengers\.length;/);
  assert.equal((source.match(/!idleDrop/g) || []).length, 3);
  assert.match(source, /this\.retargetStaleDropZones\(\);/);
});

test('a re-made stop stays a stop even when the random roll would have been a pothole', () => {
  const game = makeGame();
  game.s.passengers = [{ name: 'Zainab', dest: 'Rijiya', fare: 400 }];
  game.s.zones = [
    { id: 'old', type: 'drop', lane: 0, side: -1, roadside: true, depth: 0.8, dest: 'Kundila', seats: 0, hub: false, stopName: '', label: 'DROP OFF · Kundila' },
  ];
  const realRandom = Math.random;
  Math.random = () => 0.995; // the 1% pothole branch of spawnZone
  try { game.retargetStaleDropZones(); } finally { Math.random = realRandom; }
  const remade = game.s.zones.find((zone) => zone.depth === 0.8);
  assert.ok(remade);
  assert.equal(remade.type, 'drop');
  assert.equal(remade.dest, 'Rijiya');
});
