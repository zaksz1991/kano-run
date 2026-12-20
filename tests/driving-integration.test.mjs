import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../js/game.js';
import '../js/KanoCrashPhysics.js';

globalThis.window = globalThis;

function harness(classic = false) {
  const ui = { bind(g) { this.game = g; }, startPlay() {}, show() {}, hide() {}, toast() {}, update() {}, event() {}, hideEvent() {}, gameOver() {} };
  const audio = { start() {}, engine() {}, horn() {}, pickup() {}, crash() {}, whistle() {} };
  const game = new Game(ui, audio, { mobile: true });
  if (classic) game.driveModel = 'classic';
  game.start('career');
  game.s.invuln = 1e9;
  game.s.fuel = 100;
  game.s.eventCooldown = 1e9;
  return game;
}
const DT = 1 / 60;
const run = (game, seconds, each) => { for (let t = 0; t < seconds; t += DT) { game.tick(DT); if (each) each(t); } };

test('driving model on: the keke pulls away with weight instead of jumping to speed', () => {
  const game = harness();
  game.gas(true);
  run(game, 1);
  const oneSecond = game.s.speed;
  assert.ok(oneSecond > 10 && oneSecond < 45, 'after 1 s: ' + oneSecond);
  run(game, 11);
  assert.ok(game.s.speed > 85, 'after 12 s: ' + game.s.speed);
  assert.equal(game.s.driveArcade, true);
  assert.ok(game.s.drive.gear >= 3);
});

test('classic switch (?drive=classic) keeps the old instant pull', () => {
  const game = harness(true);
  game.gas(true);
  run(game, 1);
  assert.ok(game.s.speed > 80, 'classic after 1 s: ' + game.s.speed);
  assert.equal(game.s.driveArcade, false);
});

test('braking from speed takes a believable time and distance, not an instant stop', () => {
  const game = harness();
  game.s.speed = 80; game.syncSignedSpeed();
  game.brake(true);
  let t = 0; let dist = 0;
  while (game.s.speed > 0.5 && t < 10) { game.tick(DT); dist += game.s.speed / 3.6 * DT; t += DT; }
  assert.ok(t > 1.6 && t < 4.5, 'stop time ' + t);
  assert.ok(dist > 20 && dist < 80, 'stop distance ' + dist);
});

test('wet and muddy roads stop longer than a dry one', () => {
  const stop = (environment) => {
    const game = harness();
    game.s.environment = environment; game.s.speed = 35; game.syncSignedSpeed(); game.brake(true);
    let dist = 0; let t = 0;
    while (game.s.speed > 0.5 && t < 12) { game.s.environment = environment; game.tick(DT); dist += game.s.speed / 3.6 * DT; t += DT; }
    return dist;
  };
  const dry = stop('clear'), wet = stop('rainPuddles'), mud = stop('muddy');
  assert.ok(wet > dry * 1.15 && mud > wet, `dry ${dry.toFixed(1)} wet ${wet.toFixed(1)} mud ${mud.toFixed(1)}`);
});

test('steering eases into the lane, settles on it without overshoot, and the body rolls out and back', () => {
  const game = harness();
  game.s.speed = 50; game.syncSignedSpeed(); game.gas(true);
  game.s.targetLane = 1;
  const first = []; let max = 0; let maxRoll = 0;
  run(game, 1.5, () => { first.push(game.s.steer); max = Math.max(max, game.s.steer); maxRoll = Math.max(maxRoll, game.s.drive.roll); });
  assert.ok(first[0] < 0.01 && first[3] < 0.05, 'eases in: ' + first.slice(0, 4).join(', '));
  assert.ok(max < 1.03, 'overshoot ' + max);
  assert.ok(Math.abs(game.s.steer - 1) < 0.02, 'settled at ' + game.s.steer);
  assert.ok(maxRoll > 0.02, 'rolled ' + maxRoll);
  run(game, 2);
  assert.ok(Math.abs(game.s.drive.roll) < 0.01, 'level again');
});

test('the body dips under braking and squats under power, in the right direction for the renderer (nose up is positive)', () => {
  const game = harness();
  game.gas(true); run(game, 0.8);
  const squat = game.s.drive.pitch;
  game.gas(false); game.s.speed = 70; game.syncSignedSpeed(); game.brake(true); run(game, 0.5);
  const dive = game.s.drive.pitch;
  assert.ok(squat > 0 && dive < 0, `squat ${squat} dive ${dive}`);
});

test('a pothole kicks the body and the keke settles again', () => {
  const game = harness();
  game.s.speed = 30; game.syncSignedSpeed();
  const before = game.s.drive.heaveV;
  game.hitPothole();
  assert.ok(game.s.drive.heaveV < before - 0.5, 'kick ' + game.s.drive.heaveV);
  run(game, 3);
  assert.ok(Math.abs(game.s.drive.heave) < 0.02);
});

test('a collision pushes the keke away from the other vehicle, staggers the steering and never adds speed', () => {
  const game = harness();
  game.s.speed = 60; game.syncSignedSpeed();
  game.s.invuln = 0; game.s.steer = 0; game.s.targetLane = 0;
  const truck = { type: 'truck', lane: 2, speedKmh: 0, direction: 1, depth: 0, visualOffsetX: 0 };
  game.hit(truck);
  assert.ok(game.s.speed < 60, 'slowed ' + game.s.speed);
  assert.ok(game.s.drive.latV < 0, 'pushed left, away from a truck on the right: ' + game.s.drive.latV);
  assert.ok(game.s.drive.stagger > 0.25);
  run(game, 4);
  assert.ok(Math.abs(game.s.steer) < 0.05, 'back in lane ' + game.s.steer);
  assert.equal(game.s.drive.stagger, 0);
});

test('five minutes of hard driving with lane changes, braking, mud and potholes keeps every number sane', () => {
  const game = harness();
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const envs = ['clear', 'rainPuddles', 'muddy', 'badRoad', 'harmattan'];
  for (let i = 0; i < 60 * 300; i += 1) {
    if (i % 90 === 0) { game.gas(rnd() < 0.7); game.brake(rnd() < 0.25); game.s.targetLane = [-1, 0, 1][Math.floor(rnd() * 3)]; }
    if (i % 600 === 0) game.s.environment = envs[Math.floor(rnd() * envs.length)];
    if (i % 400 === 0) game.hitPothole();
    game.s.fuel = 100; game.s.eventCooldown = 1e9;
    game.tick(DT);
  }
  const d = game.s.drive;
  for (const k of ['heave', 'pitch', 'roll', 'latV', 'wobble', 'rpm', 'pedal', 'slip', 'lock', 'longG']) assert.ok(Number.isFinite(d[k]), k);
  assert.ok(Math.abs(d.heave) <= 0.12 && Math.abs(d.pitch) <= 0.16 && Math.abs(d.roll) <= 0.2);
  assert.ok(Number.isFinite(game.s.speed) && game.s.speed >= 0 && game.s.speed <= 160);
  assert.ok(Math.abs(game.s.steer) < 2);
});

test('the renderer and the other body layers hand the body to the driving model when it is on', () => {
  const renderer = readFileSync(new URL('../js/renderer3d.js', import.meta.url), 'utf8');
  const ride = readFileSync(new URL('../js/KanoGameplayPresentationRepair.js', import.meta.url), 'utf8');
  const dyn = readFileSync(new URL('../js/KekeDynamics.js', import.meta.url), 'utf8');
  const root = readFileSync(new URL('../js/KanoLifeRootCauseRepair.js', import.meta.url), 'utf8');
  assert.match(renderer, /const body = state\.driveArcade \? state\.drive : null;/);
  assert.match(renderer, /this\.player\.rotation\.x = body \? body\.pitch : 0;/);
  assert.match(ride, /const body = state\?\.driveArcade \? state\.drive : null;/);
  assert.match(dyn, /if \(input\.arcade\) \{/);
  assert.match(root, /renderer\.__kanoDriveBody/);
});

test('the keke race and evening life load after the keke arrives, not in the start-up download', () => {
  const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /^import '\.\/KanoKekeRace\.js';/m);
  assert.doesNotMatch(main, /^import '\.\/KanoEveningLife\.js';/m);
  assert.match(main, /import\('\.\/KanoKekeRace\.js'\)/);
  assert.match(main, /import\('\.\/KanoEveningLife\.js'\)/);
  assert.match(main, /window\.__kanoKekeState/);
});
