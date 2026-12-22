import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scoreRide, starsFor, ratingAdjustment, streakBonus, tierFor, TIERS, applyRating, freshReputation, normaliseReputation,
  averageRating, emptyDay, normaliseDay, incomeOf, costsOf, netOf, averageStars, gradeDay, dailyTarget, ExpenseSorter,
  BUSINESS, upgradeBlock, fleetIncome, normaliseEconomy, freshEconomy, RideEconomy, allowedSeconds, PENALTY, EXPENSE_WINDOW,
} from '../js/KanoRideEconomy.mjs';

test('a clean ride scores 100 and five stars; every problem costs points and they add up', () => {
  const clean = scoreRide({ tripKm: 0.5, tripSeconds: 60 });
  assert.equal(clean.score, 100);
  assert.equal(clean.stars, 5);
  assert.ok(clean.perfect);
  assert.equal(scoreRide({ collisions: 1 }).score, 72);
  assert.equal(scoreRide({ harshBrakes: 2, potholes: 1 }).score, 100 - 14 - 9);
  assert.equal(scoreRide({ matched: false }).score, 85);
  const bad = scoreRide({ collisions: 3, nearMisses: 5, potholes: 5, harshBrakes: 5, swerves: 9, matched: false });
  assert.equal(bad.score, 0 + Math.max(0, 100 - 56 - 21 - 27 - 21 - 16 - 15));
  assert.equal(bad.stars, 1);
});

test('each kind of penalty is capped so one bad habit cannot erase everything', () => {
  for (const [id, rule] of Object.entries(PENALTY)) {
    assert.ok(rule.cap >= rule.each, id);
  }
  assert.equal(scoreRide({ collisions: 10 }).score, 100 - PENALTY.collision.cap);
  assert.equal(scoreRide({ harshBrakes: 50 }).score, 100 - PENALTY.harshBrake.cap);
});

test('the slow-trip and wear penalties follow the trip allowance game.js uses', () => {
  assert.equal(allowedSeconds(0), 30);
  assert.equal(allowedSeconds(1), 105);
  assert.equal(scoreRide({ tripKm: 1, tripSeconds: 105 * 1.4 }).score, 100);
  assert.ok(scoreRide({ tripKm: 1, tripSeconds: 105 * 2 }).score < 100);
  assert.equal(scoreRide({ tripKm: 1, tripSeconds: 105 * 20 }).score, 75);
  assert.equal(scoreRide({ tripKm: 0.01, tripSeconds: 999 }).score, 100, 'a hop of a few metres is never "slow"');
  assert.equal(scoreRide({ wearTaken: 6 }).score, 100);
  assert.equal(scoreRide({ wearTaken: 12 }).score, 94);
  assert.equal(scoreRide({ wearTaken: 99 }).score, 90);
});

test('stars: 90, 75, 55 and 35 are the cut-offs', () => {
  assert.deepEqual([100, 90, 89, 75, 74, 55, 54, 35, 34, 0].map(starsFor), [5, 5, 4, 4, 3, 3, 2, 2, 1, 1]);
});

test('the rating changes the fare: tips for 4 and 5 stars, a cut for 1 and 2, nothing for 3', () => {
  assert.equal(ratingAdjustment(5, 1000), 60);
  assert.equal(ratingAdjustment(5, 100), 30, 'minimum tip');
  assert.equal(ratingAdjustment(5, 100000), 400, 'tip cap');
  assert.equal(ratingAdjustment(4, 1000), 30);
  assert.equal(ratingAdjustment(3, 1000), 0);
  assert.equal(ratingAdjustment(2, 1000), -40);
  assert.equal(ratingAdjustment(1, 1000), -100);
});

test('five-star streaks pay a flat bonus at 3, 5, 8 and 12', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 8, 9, 12, 13].map(streakBonus), [0, 0, 150, 0, 300, 600, 0, 1000, 0]);
});

test('reputation: points follow the stars, never go below zero, and tiers have thresholds', () => {
  let rep = freshReputation();
  let out = applyRating(rep, 1);
  assert.equal(out.rep.points, 0);
  assert.equal(out.delta, 0);
  for (let i = 0; i < 9; i += 1) { out = applyRating(rep, 5); rep = out.rep; }
  assert.equal(rep.points, 126);
  assert.equal(rep.streak, 9);
  assert.equal(tierFor(rep.points).level, 1);
  assert.equal(out.tierChange, 1, 'the ninth five-star ride crossed 120 points');
  assert.equal(applyRating(normaliseReputation({ points: 115 }), 5).tierChange, 1, 'crossing 120 moves up a tier');
  assert.equal(applyRating(normaliseReputation({ points: 121 }), 1).tierChange, -1, 'a bad ride can drop a tier');
  assert.equal(applyRating(rep, 3).rep.streak, 0, 'only five stars keep the streak');
  assert.equal(applyRating(rep, 4).rep.streak, 0);
  assert.equal(rep.bestStreak, 9);
  assert.equal(applyRating({ ...rep }, 2).rep.bestStreak, 9);
});

test('tiers rise in thresholds, fare and demand; progress to the next tier is 0..1', () => {
  for (let i = 1; i < TIERS.length; i += 1) {
    assert.ok(TIERS[i].at > TIERS[i - 1].at);
    assert.ok(TIERS[i].fareMult > TIERS[i - 1].fareMult);
    assert.ok(TIERS[i].demandMult > TIERS[i - 1].demandMult);
  }
  assert.equal(TIERS[0].at, 0);
  const t = tierFor(235);
  assert.equal(t.level, 1);
  assert.ok(Math.abs(t.progress - 0.5) < 1e-9);
  assert.equal(t.toNext, 115);
  const top = tierFor(99999);
  assert.equal(top.level, 4);
  assert.equal(top.next, null);
  assert.equal(top.progress, 1);
});

test('the rating average uses only the last 30 rides and ignores junk in a saved file', () => {
  const rep = normaliseReputation({ points: -5, ratings: [5, 5, 'x', 9, 0, 3.4, null, 4], rides: '12', streak: 2, bestStreak: 1 });
  assert.equal(rep.points, 0);
  assert.deepEqual(rep.ratings, [5, 5, 3, 4]);
  assert.equal(rep.bestStreak, 2);
  assert.equal(averageRating(rep), 4.25);
  assert.equal(averageRating(freshReputation()), 0);
  let r = freshReputation();
  for (let i = 0; i < 45; i += 1) r = applyRating(r, 4).rep;
  assert.equal(r.ratings.length, 30);
  assert.equal(r.rides, 45);
});

test('the day ledger adds up and grades the day', () => {
  const d = { ...emptyDay(3), fares: 5000, tips: 400, bonuses: 600, fleet: 3000, fuel: 1500, repairs: 800, fines: 200, rides: 6, stars: [0, 0, 0, 1, 5], target: 6000, targetHit: true };
  assert.equal(incomeOf(d), 9000);
  assert.equal(costsOf(d), 2500);
  assert.equal(netOf(d), 6500);
  assert.ok(Math.abs(averageStars(d) - (4 + 25) / 6) < 1e-9);
  assert.equal(gradeDay(d).grade, 'A');
  assert.equal(gradeDay({ ...d, targetHit: false }).grade, 'B');
  assert.equal(gradeDay({ ...d, targetHit: false, stars: [3, 3, 0, 0, 0] }).grade, 'C');
  assert.equal(gradeDay({ ...d, fares: 0, tips: 0, bonuses: 0, fleet: 0, targetHit: false, stars: [3, 3, 0, 0, 0] }).grade, 'D');
  assert.equal(gradeDay(emptyDay(1)).grade, '—');
  assert.equal(normaliseDay({ day: 'x', fares: -4, stars: [1, 'a'] }).stars.join(), '1,0,0,0,0');
});

test('the daily target grows with reputation and business', () => {
  assert.equal(dailyTarget(0, 0), 6000);
  assert.ok(dailyTarget(2, 1) > dailyTarget(1, 1));
  assert.ok(dailyTarget(1, 2) > dailyTarget(1, 1));
});

test('spending is sorted by what the player got: fuel, repairs, or fines', () => {
  const s = new ExpenseSorter();
  const got = [];
  const feed = (t, cash, fuel, wear) => got.push(...s.observe(t, cash, fuel, wear));
  feed(0, 5000, 40, 200);
  feed(1, 4750, 40, 200);       // ₦250 gone...
  feed(2, 4750, 68, 200);       // ...and the tank fills: fuel
  feed(5, 4750, 68, 200);
  assert.deepEqual(got, [{ kind: 'fuel', amount: 250 }]);
  got.length = 0;
  feed(6, 4550, 68, 200);       // ₦200 gone
  feed(7, 4550, 68, 225);       // tyres repaired: repairs
  feed(10, 4550, 68, 225);
  assert.deepEqual(got, [{ kind: 'repairs', amount: 200 }]);
  got.length = 0;
  feed(11, 4470, 66, 225);      // ₦80 gone and nothing bought: a fine
  feed(14, 4470, 66, 225);
  assert.deepEqual(got, [{ kind: 'fines', amount: 80 }]);
});

test('payment that lands a moment before the fuel still counts as fuel, and flush settles what is waiting', () => {
  const s = new ExpenseSorter();
  const got = [];
  s.observe(0, 1000, 30, 100); got.push(...s.observe(1, 750, 30, 100)); got.push(...s.observe(2.5, 750, 58, 100));
  got.push(...s.observe(6, 750, 58, 100));
  assert.deepEqual(got, [{ kind: 'fuel', amount: 250 }]);
  const t = new ExpenseSorter();
  t.observe(0, 500, 50, 100); t.observe(1, 400, 50, 100);
  assert.deepEqual(t.flush(1.2), [{ kind: 'fines', amount: 100 }]);
  assert.deepEqual(t.flush(2), []);
  assert.ok(EXPENSE_WINDOW > 0);
});

test('business levels: cost, reputation and money are checked, passive income follows reputation', () => {
  assert.equal(BUSINESS[0].cost, 0);
  for (let i = 1; i < BUSINESS.length; i += 1) {
    assert.ok(BUSINESS[i].cost > BUSINESS[i - 1].cost);
    assert.ok(BUSINESS[i].perDay > BUSINESS[i - 1].perDay);
    assert.ok(BUSINESS[i].needRep >= BUSINESS[i - 1].needRep);
  }
  assert.match(upgradeBlock(0, 1e9, 0), /Needs reputation: Known on the road/);
  assert.match(upgradeBlock(0, 1000, 1), /Needs ₦44,000 more/);
  assert.equal(upgradeBlock(0, 45000, 1), null);
  assert.match(upgradeBlock(3, 1e9, 4), /top level/);
  assert.equal(fleetIncome(0, 4), 0);
  assert.ok(fleetIncome(2, 3) > fleetIncome(2, 0));
  assert.equal(fleetIncome(1, 0), 2400);
});

test('a saved economy block is cleaned up, and a fresh one is valid', () => {
  assert.deepEqual(normaliseEconomy(undefined), normaliseEconomy(freshEconomy()));
  const e = normaliseEconomy({ business: { level: 99 }, reputation: { points: 500, ratings: [5] }, days: new Array(12).fill({ day: 2, fares: 10 }), totals: { tips: -1, fleet: 7 } });
  assert.equal(e.business.level, BUSINESS.length - 1);
  assert.equal(e.reputation.points, 500);
  assert.equal(e.days.length, 7);
  assert.equal(e.totals.tips, 0);
  assert.equal(e.totals.fleet, 7);
});

test('watch() counts hard braking once per stop and swerves once per swerve', () => {
  const eco = new RideEconomy();
  const st = {};
  const dt = 0.05;
  // cruise at 60 km/h, then brake hard (about 11 m/s^2) to a stop
  for (let i = 0; i < 10; i += 1) eco.watch(st, dt, 60, 0);
  let v = 60;
  for (let i = 0; i < 30; i += 1) { v = Math.max(0, v - 11 * 3.6 * dt); eco.watch(st, dt, v, 0); }
  assert.equal(st.harsh, 1);
  // gentle braking from 60 never counts
  const soft = {};
  for (let i = 0; i < 10; i += 1) eco.watch(soft, dt, 60, 0);
  v = 60;
  for (let i = 0; i < 60; i += 1) { v = Math.max(0, v - 3 * 3.6 * dt); eco.watch(soft, dt, v, 0); }
  assert.equal(soft.harsh || 0, 0);
  // a quick lane change is a swerve, a slow drift is not
  const lane = {};
  for (let i = 0; i < 5; i += 1) eco.watch(lane, dt, 70, 0);
  for (let i = 1; i <= 4; i += 1) eco.watch(lane, dt, 70, i * 0.25); // 5 lanes/s
  for (let i = 0; i < 6; i += 1) eco.watch(lane, dt, 70, 1);
  assert.equal(lane.swerves, 1);
  const drift = {};
  for (let i = 0; i < 40; i += 1) eco.watch(drift, dt, 70, i * 0.04); // 0.8 lanes/s
  assert.equal(drift.swerves || 0, 0);
});

test('settling a drop: rating, tip, reputation, streak and the day ledger all move together', () => {
  const eco = new RideEconomy();
  eco.openDay(1);
  const r = eco.settleDrop({ fare: 1000, trip: { km: 0.5, seconds: 60 } });
  assert.equal(r.stars, 5);
  assert.equal(r.tip, 60);
  assert.equal(r.repBonus, 0, 'a newcomer gets no reputation bonus');
  assert.equal(r.change, 60);
  assert.equal(r.total, 1060);
  assert.equal(r.repDelta, 14);
  assert.equal(eco.day.rides, 1);
  assert.equal(eco.day.fares, 1000);
  assert.equal(eco.day.tips, 60);
  assert.equal(eco.day.stars[4], 1);
  const bad = eco.settleDrop({ fare: 1000, trip: { collisions: 1, harshBrakes: 1, potholes: 1, nearMisses: 1, km: 0.5, seconds: 60 } });
  assert.equal(bad.stars, 2);
  assert.equal(bad.cut, 40);
  assert.equal(bad.change, -40);
  assert.equal(eco.day.fares, 1000 + 960);
  assert.equal(eco.data.reputation.streak, 0);
});

test('reputation pays: a better tier raises every fare, and the five-star streak pays at three', () => {
  const eco = new RideEconomy({ reputation: { points: 400 } });
  eco.openDay(1);
  assert.equal(eco.tier.level, 2);
  const r = eco.settleDrop({ fare: 1000, trip: {} });
  assert.equal(r.repBonus, 50);
  assert.equal(r.tip, Math.round(1050 * 0.06));
  const again = eco.settleDrop({ fare: 1000, trip: {} });
  const third = eco.settleDrop({ fare: 1000, trip: {} });
  assert.equal(third.streak, 3);
  assert.equal(third.streakPay, 150);
  assert.ok(again.streakPay === 0);
});

test('reaching the daily target pays a one-off bonus', () => {
  const eco = new RideEconomy();
  eco.openDay(4);
  assert.equal(eco.day.target, 6000);
  let paid = 0; let hits = 0;
  for (let i = 0; i < 12; i += 1) { const r = eco.settleDrop({ fare: 900, trip: {} }); if (r.targetBonus) { paid += r.targetBonus; hits += 1; } }
  assert.equal(hits, 1);
  assert.equal(paid, 600);
  assert.ok(eco.day.targetHit);
});

test('the fleet earns while you drive, and closing a day pays what it earned and opens the next day', () => {
  const eco = new RideEconomy({ business: { level: 2 }, reputation: { points: 400 } });
  eco.openDay(5);
  eco.settleDrop({ fare: 1000, trip: {} });
  eco.day.fuel = 700;
  eco.accrueFleet(720);                       // half a game day of driving
  const sum = eco.closeDay(6);
  const half = Math.floor(fleetIncome(2, 2) / 2);
  assert.ok(Math.abs(sum.fleetPaid - half) <= 1, `paid ${sum.fleetPaid}, expected about ${half}`);
  assert.equal(sum.net, sum.income - 700);
  assert.equal(sum.day, 5);
  assert.equal(eco.day.day, 6);
  assert.equal(eco.day.rides, 0);
  assert.equal(eco.data.days.length, 1);
  assert.equal(eco.data.lastClosedDay, 5);
  assert.equal(eco.closeDay(7).fleetPaid, 0, 'a day with no driving earns the fleet nothing');
  assert.equal(eco.day.day, 7);
});

test('an owner-driver has no fleet income, and the pennies carry over between payments', () => {
  const solo = new RideEconomy();
  solo.openDay(1);
  solo.accrueFleet(1440);
  assert.equal(solo.payFleet(), 0);
  const eco = new RideEconomy({ business: { level: 1 } });
  eco.openDay(1);
  let total = 0;
  for (let i = 0; i < 1440; i += 1) { eco.accrueFleet(1); if (i % 100 === 0) total += eco.payFleet(); }
  total += eco.payFleet();
  assert.ok(Math.abs(total - fleetIncome(1, 0)) <= 1, `a full day paid ${total}`);
  assert.equal(eco.data.totals.fleet, total);
});

test('buying a business level checks the rules and changes the level only on success', () => {
  const eco = new RideEconomy();
  assert.equal(eco.buyUpgrade(1e9).ok, false);
  eco.data.reputation.points = 130;
  assert.equal(eco.buyUpgrade(10000).ok, false);
  assert.equal(eco.data.business.level, 0);
  const ok = eco.buyUpgrade(45000);
  assert.deepEqual([ok.ok, ok.cost, ok.level], [true, 45000, 1]);
  assert.equal(eco.data.business.level, 1);
  assert.ok(eco.fareMult > 1);
  assert.equal(eco.buyUpgrade(1e9).ok, false, 'level 2 needs a higher reputation');
});

test('the saved copy survives a round trip', () => {
  const eco = new RideEconomy();
  eco.openDay(1);
  eco.settleDrop({ fare: 700, trip: {} });
  eco.closeDay(2);
  const copy = new RideEconomy(JSON.parse(JSON.stringify(eco.toJSON())));
  assert.deepEqual(copy.toJSON(), eco.toJSON());
});

test('a day with nothing in it is not kept in the history', () => {
  const econ = new RideEconomy();
  econ.openDay(1);
  econ.closeDay(2);
  assert.equal(econ.data.days.length, 0);
  econ.day.rides = 1;
  econ.day.fares = 500;
  econ.closeDay(3);
  assert.equal(econ.data.days.length, 1);
  assert.equal(econ.data.days[0].day, 2);
});
