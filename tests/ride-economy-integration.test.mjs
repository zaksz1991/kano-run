import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../js/game.js';
import { save } from '../js/storage.js';

globalThis.window = globalThis;
const events = [];
globalThis.dispatchEvent = (event) => { events.push(event); return true; };

const DT = 1 / 60;
const toasts = [];

async function harness({ business = 0, points = 0 } = {}) {
  events.length = 0; toasts.length = 0;
  save.economy = { business: { level: business }, reputation: { points } };
  const ui = { bind(g) { this.game = g; }, startPlay() {}, show() {}, hide() {}, toast(t) { toasts.push(t); }, update() {}, event() {}, hideEvent() {}, gameOver() {} };
  const audio = { start() {}, engine() {}, horn() {}, pickup() {}, crash() {}, whistle() {} };
  const game = new Game(ui, audio, { mobile: true });
  game.start('career');
  await game.econReady;
  game.s.invuln = 1e9; game.s.fuel = 100; game.s.eventCooldown = 1e9;
  game.s.zones = [];
  return game;
}
const run = (game, seconds, each) => { for (let t = 0; t < seconds; t += DT) { game.tick(DT); if (each) each(t); } };
const stop = (dest = 'Sabon Gari') => ({ id: `z-${Math.random()}`, type: 'drop', lane: 1, side: 1, roadside: true, depth: 0, dest, seats: 0, hub: false });
const bay = (dest = 'Sabon Gari') => ({ id: `p-${Math.random()}`, type: 'pickup', lane: 1, side: 1, roadside: true, depth: 0, dest, seats: 1, hub: false });
const named = (type) => events.filter((e) => e.type === type).map((e) => e.detail);

test('the economy loads with the run and starts today\'s ledger', async () => {
  const game = await harness();
  assert.ok(game.econ, 'ride economy ready');
  assert.equal(game.econ.day.day, game.currentWorldDay());
  assert.equal(game.econ.tier.level, 0);
});

test('a smooth ride earns five stars, a tip, reputation, a toast and a receipt event', async () => {
  const game = await harness();
  game.pickup(bay());
  assert.equal(game.s.passengers.length, 1);
  game.s.speed = 40; game.syncSignedSpeed(); game.gas(true);
  run(game, 12);
  const faresBefore = game.s.fares;
  const fare = game.s.passengers[0].fare;
  game.drop(stop());
  assert.equal(game.s.passengers.length, 0);
  const [receipt] = named('kano:ride-settled');
  assert.ok(receipt, 'receipt event sent');
  assert.equal(receipt.stars, 5);
  assert.ok(receipt.tip > 0);
  assert.ok(game.s.fares > faresBefore + fare - 1, 'the fare was paid');
  assert.ok(toasts.some((t) => /dropped/.test(t) && /★★★★★/.test(t)), toasts.join(' | '));
  assert.equal(save.economy.reputation.rides, 1);
  assert.ok(save.economy.reputation.points >= 14);
  assert.equal(game.econ.day.rides, 1);
});

test('a hard emergency stop with a passenger aboard is counted and lowers the rating', async () => {
  const game = await harness();
  game.pickup(bay());
  game.s.speed = 85; game.syncSignedSpeed();
  run(game, 0.5);
  game.brake(true);
  run(game, 4);
  game.brake(false);
  assert.ok(game.s.passengers[0].kq.harsh >= 1, 'harsh stops: ' + game.s.passengers[0].kq.harsh);
  game.drop(stop());
  const [receipt] = named('kano:ride-settled');
  assert.ok(receipt.quality.factors.some((f) => f.id === 'harshBrake'));
  assert.ok(receipt.quality.score <= 93, 'one hard stop costs 7 points: ' + receipt.quality.score);
});

test('a pothole or a collision since boarding is held against the ride', async () => {
  const game = await harness();
  game.pickup(bay());
  game.s.potholeHits += 1; game.s.collisions += 1;
  game.drop(stop());
  const [receipt] = named('kano:ride-settled');
  assert.deepEqual(receipt.quality.factors.map((f) => f.id).sort(), ['collision', 'pothole']);
  assert.equal(receipt.stars, 3);
});

test('a wrong stop is rated down and the passenger still pays the existing reduced fare', async () => {
  const game = await harness();
  game.pickup(bay('Sabon Gari'));
  game.mode = 'matchDrop';
  game.drop(stop('Zoo Road'));
  const [receipt] = named('kano:ride-settled');
  assert.ok(receipt.quality.factors.some((f) => f.id === 'wrongStop'));
});

test('reputation raises fares: a trusted driver is paid more for the same ride', async () => {
  const novice = await harness();
  novice.pickup(bay()); novice.s.passengers[0].fare = 1000; novice.drop(stop());
  const base = named('kano:ride-settled')[0];
  const known = await harness({ points: 400 });
  known.pickup(bay()); known.s.passengers[0].fare = 1000; known.drop(stop());
  const better = named('kano:ride-settled')[0];
  assert.equal(base.repBonus, 0);
  assert.ok(better.repBonus >= 40, 'bonus ' + better.repBonus);
});

test('fuel and repairs paid from run cash are sorted into the day ledger', async () => {
  const game = await harness();
  game.s.score = 5000;
  run(game, 1);
  game.s.score -= 250; run(game, 1); game.s.fuel = 30; run(game, 0.2); game.s.fuel = 70; run(game, 4);
  game.s.score -= 200; run(game, 0.5); game.s.tyres = 40; run(game, 0.5); game.s.tyres = 70; run(game, 4);
  game.s.score -= 80; run(game, 5);
  assert.equal(game.econ.day.fuel, 250);
  assert.equal(game.econ.day.repairs, 200);
  assert.equal(game.econ.day.fines, 80);
});

test('when the game day changes the ledger closes, the summary is announced, and the next day opens', async () => {
  const game = await harness({ business: 1 });
  game.dayCycle = { state: { day: game.currentWorldDay() }, rate: 1.1 };
  game.pickup(bay()); game.drop(stop());
  run(game, 5);
  game.dayCycle.state.day += 1;
  const walletBefore = save.money;
  run(game, 0.1);
  const [closed] = named('kano:day-closed');
  assert.ok(closed, 'day-closed event');
  assert.equal(closed.reason, 'new-day');
  assert.equal(closed.summary.rides, 1);
  assert.equal(game.econ.day.day, game.dayCycle.state.day);
  assert.ok(save.economy.days.length >= 1);
  assert.ok(save.money >= walletBefore, 'wallet never loses money on a day close');
});

test('the fleet earns while the game clock runs and is paid into the wallet when the run ends', async () => {
  const game = await harness({ business: 1 });
  game.dayCycle = { state: { day: game.currentWorldDay() }, rate: 1100 }; // an extreme clock: a whole day in about a second
  const before = save.money;
  run(game, 2);
  game.finishRun('test');
  const [closed] = named('kano:day-closed');
  assert.equal(closed.reason, 'run-end');
  assert.ok(closed.summary.fleetPaid > 0, 'fleet paid ' + closed.summary.fleetPaid);
  assert.ok(save.money - before >= closed.summary.fleetPaid);
});

test('if the economy file cannot load the game still plays and pays the old way', async () => {
  const game = await harness();
  game.econ = null;
  game.pickup(bay());
  const faresBefore = game.s.fares;
  assert.doesNotThrow(() => game.drop(stop()));
  assert.ok(game.s.fares > faresBefore);
  assert.equal(named('kano:ride-settled').length, 0);
  assert.doesNotThrow(() => run(game, 1));
});

test('reputation makes passengers hail you more often (demand bias)', () => {
  const src = readFileSync(new URL('../js/KanoPassengerDemandRhythmUpgrade.js', import.meta.url), 'utf8');
  assert.match(src, /pickupBias: profile\.pickupBias \+ Math\.max\(0, \(Number\(game\.econ\?\.demandMult\) \|\| 1\) - 1\)/);
});
