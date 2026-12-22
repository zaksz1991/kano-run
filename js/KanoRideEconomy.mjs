/**
 * Ride economy rules: how a ride is scored, how passengers rate it, how a driver's reputation grows, what a day
 * earns and costs, and how the keke business grows. Plain functions and one small class: no DOM, no storage, no
 * three.js, so every number here is covered by tests/ride-economy.test.mjs.
 *
 * The game (game.js) calls `RideEconomy` at a few points:
 *   - every frame with a passenger aboard  -> `watch()`          counts hard braking and swerving
 *   - when a passenger is dropped          -> `settleDrop()`     star rating, tip, bonuses, reputation
 *   - every frame                          -> `observeCash()`    sorts run-cash spending into fuel / repairs / fines
 *   - when the game day changes            -> `closeDay()`       the day ledger and the fleet's income
 *
 * Money stays in the game's own places: fares go to `s.fares` / `s.score` exactly as before and the wallet is
 * still filled by `bankRun`. This module only decides amounts and keeps the books.
 */

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(Number(n)) ? Number(n) : lo));
const whole = (n) => Math.max(0, Math.floor(Number(n) || 0));
const round = (n) => Math.round(n);

// ---------------------------------------------------------------------------------------------------------------
// Ride quality and the passenger's rating
// ---------------------------------------------------------------------------------------------------------------

export const PENALTY = Object.freeze({
  collision: { each: 28, cap: 56, label: 'Collision' },
  nearMiss: { each: 7, cap: 21, label: 'Close call' },
  pothole: { each: 9, cap: 27, label: 'Pothole' },
  harshBrake: { each: 7, cap: 21, label: 'Hard braking' },
  swerve: { each: 4, cap: 16, label: 'Swerving' },
  wrongStop: { each: 15, cap: 15, label: 'Wrong stop' },
});

/** The passenger expects the trip to take about 30 s plus 75 s per km (the same allowance game.js uses). */
export function allowedSeconds(km) { return 30 + Math.max(0, Number(km) || 0) * 75; }

export const STAR_CUTS = Object.freeze([[90, 5], [75, 4], [55, 3], [35, 2], [0, 1]]);
export const starsFor = (score) => { for (const [cut, stars] of STAR_CUTS) if (score >= cut) return stars; return 1; };

const VERDICTS = {
  5: ['Smooth ride, oga!', 'Wallahi, na correct driver.', 'Best ride today.'],
  4: ['Good ride. Thank you.', 'Nice one, driver.'],
  3: ['E dey okay.', 'Not bad, but drive softly.'],
  2: ['Abeg, drive well next time.', 'That was rough.'],
  1: ['Never again!', 'Na wa o! Terrible ride.'],
};

/**
 * Score one ride from 0 to 100 and turn it into 1 to 5 stars.
 * `input`: collisions, nearMisses, potholes, harshBrakes, swerves, wearTaken (tyre+engine+body points lost),
 * tripSeconds, tripKm, matched (false for a wrong stop).
 */
export function scoreRide(input = {}) {
  const factors = [];
  const take = (id, count) => {
    const rule = PENALTY[id];
    const n = whole(count);
    if (!n) return;
    factors.push({ id, label: rule.label, count: n, delta: -Math.min(rule.cap, n * rule.each) });
  };
  take('collision', input.collisions);
  take('nearMiss', input.nearMisses);
  take('pothole', input.potholes);
  take('harshBrake', input.harshBrakes);
  take('swerve', input.swerves);
  if (input.matched === false) take('wrongStop', 1);

  const km = Math.max(0, Number(input.tripKm) || 0);
  const seconds = Math.max(0, Number(input.tripSeconds) || 0);
  const ratio = km >= 0.05 ? seconds / allowedSeconds(km) : 0;
  if (ratio > 1.4) factors.push({ id: 'slow', label: 'Slow trip', count: 1, delta: -Math.min(25, Math.round((ratio - 1.4) * 20)) });

  const wear = Math.max(0, Number(input.wearTaken) || 0);
  if (wear > 6) factors.push({ id: 'wear', label: 'Keke took a beating', count: 1, delta: -Math.min(10, Math.round(wear - 6)) });

  const score = clamp(100 + factors.reduce((sum, f) => sum + f.delta, 0), 0, 100);
  const stars = starsFor(score);
  factors.sort((a, b) => a.delta - b.delta);
  return { score: round(score), stars, factors, perfect: factors.length === 0, ratio };
}

export function verdictFor(stars, seed = 0) {
  const lines = VERDICTS[clamp(stars, 1, 5)] || VERDICTS[3];
  return lines[Math.abs(Math.floor(seed)) % lines.length];
}

/** How much the fare moves with the rating: a rating tip for 4 and 5 stars, a cut for 1 and 2. */
export function ratingAdjustment(stars, fare) {
  const f = whole(fare);
  if (stars >= 5) return Math.min(400, Math.max(30, round(f * 0.06)));
  if (stars === 4) return Math.min(250, Math.max(15, round(f * 0.03)));
  if (stars === 2) return -round(f * 0.04);
  if (stars <= 1) return -round(f * 0.10);
  return 0;
}

/** A flat bonus when several 5-star rides follow each other. */
export const FIVE_STAR_STREAK_BONUS = Object.freeze({ 3: 150, 5: 300, 8: 600, 12: 1000 });
export const streakBonus = (streak) => FIVE_STAR_STREAK_BONUS[streak] || 0;

// ---------------------------------------------------------------------------------------------------------------
// Driver reputation
// ---------------------------------------------------------------------------------------------------------------

export const REPUTATION_POINTS = Object.freeze({ 5: 14, 4: 7, 3: 1, 2: -8, 1: -18 });

export const TIERS = Object.freeze([
  { level: 0, id: 'newcomer', name: 'Newcomer', at: 0, fareMult: 1.0, demandMult: 1.0 },
  { level: 1, id: 'known', name: 'Known on the road', at: 120, fareMult: 1.02, demandMult: 1.06 },
  { level: 2, id: 'trusted', name: 'Trusted driver', at: 350, fareMult: 1.05, demandMult: 1.14 },
  { level: 3, id: 'favourite', name: 'Kano favourite', at: 750, fareMult: 1.08, demandMult: 1.22 },
  { level: 4, id: 'legend', name: 'Park legend', at: 1400, fareMult: 1.12, demandMult: 1.32 },
]);

export function tierFor(points) {
  const p = whole(points);
  let tier = TIERS[0];
  for (const t of TIERS) if (p >= t.at) tier = t;
  const next = TIERS[tier.level + 1] || null;
  const into = p - tier.at;
  const span = next ? next.at - tier.at : 1;
  return { ...tier, next, progress: next ? clamp(into / span, 0, 1) : 1, toNext: next ? next.at - p : 0 };
}

export const RATING_HISTORY = 30;

export function freshReputation() {
  return { points: 0, ratings: [], rides: 0, fiveStar: 0, streak: 0, bestStreak: 0 };
}

export function normaliseReputation(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const ratings = Array.isArray(r.ratings)
    ? r.ratings.map((v) => Math.round(Number(v))).filter((v) => v >= 1 && v <= 5).slice(-RATING_HISTORY)
    : [];
  const streak = whole(r.streak);
  return {
    points: whole(r.points),
    ratings,
    rides: whole(r.rides),
    fiveStar: whole(r.fiveStar),
    streak,
    bestStreak: Math.max(whole(r.bestStreak), streak),
  };
}

export const averageRating = (rep) => {
  const list = rep?.ratings || [];
  return list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0;
};

/** Returns the new reputation and whether the driver moved up (or down) a tier. */
export function applyRating(rep, stars) {
  const before = normaliseReputation(rep);
  const s = clamp(Math.round(stars), 1, 5);
  const next = {
    ...before,
    points: Math.max(0, before.points + REPUTATION_POINTS[s]),
    ratings: [...before.ratings, s].slice(-RATING_HISTORY),
    rides: before.rides + 1,
    fiveStar: before.fiveStar + (s === 5 ? 1 : 0),
    streak: s === 5 ? before.streak + 1 : 0,
  };
  next.bestStreak = Math.max(before.bestStreak, next.streak);
  const was = tierFor(before.points).level;
  const now = tierFor(next.points).level;
  return { rep: next, delta: next.points - before.points, tierChange: now - was, tier: tierFor(next.points) };
}

// ---------------------------------------------------------------------------------------------------------------
// The day ledger
// ---------------------------------------------------------------------------------------------------------------

export function emptyDay(day = 1) {
  return {
    day: Math.max(1, whole(day)),
    fares: 0, tips: 0, bonuses: 0, other: 0, fleet: 0,
    fuel: 0, repairs: 0, fines: 0,
    rides: 0, stars: [0, 0, 0, 0, 0], best: 0,
    target: 0, targetHit: false,
  };
}

export function normaliseDay(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  const base = emptyDay(d.day);
  for (const k of ['fares', 'tips', 'bonuses', 'other', 'fleet', 'fuel', 'repairs', 'fines', 'rides', 'best', 'target']) base[k] = whole(d[k]);
  if (Array.isArray(d.stars)) base.stars = [0, 1, 2, 3, 4].map((i) => whole(d.stars[i]));
  base.targetHit = Boolean(d.targetHit);
  return base;
}

export const incomeOf = (d) => d.fares + d.tips + d.bonuses + d.other + d.fleet;
export const costsOf = (d) => d.fuel + d.repairs + d.fines;
export const netOf = (d) => incomeOf(d) - costsOf(d);
export function averageStars(d) {
  const n = d.stars.reduce((a, b) => a + b, 0);
  return n ? d.stars.reduce((sum, c, i) => sum + c * (i + 1), 0) / n : 0;
}

/** A short plain-language grade for a closed day. */
export function gradeDay(d) {
  if (!d.rides) return { grade: '—', note: 'No rides today.' };
  const avg = averageStars(d);
  const net = netOf(d);
  if (d.targetHit && avg >= 4.5) return { grade: 'A', note: 'Target hit and the passengers loved you.' };
  if (d.targetHit || (net > 0 && avg >= 4)) return { grade: 'B', note: 'A solid day on the road.' };
  if (net > 0) return { grade: 'C', note: 'You made money, but ride quality can be better.' };
  return { grade: 'D', note: 'Costs beat earnings. Drive smoother and watch fuel.' };
}

/** Daily earnings goal: grows with reputation and with the size of the business. */
export const dailyTarget = (repLevel, bizLevel) => 6000 + 1500 * whole(repLevel) + 2500 * whole(bizLevel);
export const dailyTargetBonus = (target) => round(target * 0.1);

export const EXPENSE_WINDOW = 2.5; // seconds: a payment and the thing it bought may land a little apart

/**
 * Sorts every drop in run cash into fuel, repairs or fines, by what the player received around the same time.
 * Feed it `observe(now, cash, fuel, wear)` each frame, where `wear` is tyres + engine + body (higher is better).
 */
export class ExpenseSorter {
  constructor() { this.last = null; this.pending = []; this.fuelGains = []; this.repairGains = []; }

  observe(now, cash, fuel, wear) {
    const out = [];
    if (this.last) {
      if (fuel - this.last.fuel > 0.4) this.fuelGains.push(now);
      if (wear - this.last.wear > 0.8) this.repairGains.push(now);
      const spent = this.last.cash - cash;
      if (spent > 0.5) this.pending.push({ at: now, amount: round(spent) });
    }
    this.last = { cash, fuel, wear };
    const keep = [];
    for (const item of this.pending) {
      if (now - item.at < EXPENSE_WINDOW) { keep.push(item); continue; }
      const near = (list) => list.some((t) => Math.abs(t - item.at) <= EXPENSE_WINDOW);
      out.push({ kind: near(this.fuelGains) ? 'fuel' : near(this.repairGains) ? 'repairs' : 'fines', amount: item.amount });
    }
    this.pending = keep;
    this.fuelGains = this.fuelGains.filter((t) => now - t <= EXPENSE_WINDOW * 2);
    this.repairGains = this.repairGains.filter((t) => now - t <= EXPENSE_WINDOW * 2);
    return out;
  }

  /** Cash that gets spent when the run ends (or the game day closes) still counts. */
  flush(now) {
    const out = [];
    for (const item of this.pending) {
      const near = (list) => list.some((t) => Math.abs(t - item.at) <= EXPENSE_WINDOW);
      out.push({ kind: near(this.fuelGains) ? 'fuel' : near(this.repairGains) ? 'repairs' : 'fines', amount: item.amount });
    }
    this.pending = [];
    return out;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Business growth
// ---------------------------------------------------------------------------------------------------------------

export const BUSINESS = Object.freeze([
  { level: 0, id: 'owner', name: 'Owner-driver', blurb: 'One keke, one driver: you.', cost: 0, needRep: 0, perDay: 0, fareMult: 1 },
  { level: 1, id: 'second', name: 'Second keke, hired driver', blurb: 'A driver you trust runs a second keke while you rest.', cost: 45000, needRep: 1, perDay: 3000, fareMult: 1.01 },
  { level: 2, id: 'fleet', name: 'Fleet of three kekes', blurb: 'Three kekes on the road. People know your park.', cost: 150000, needRep: 2, perDay: 9000, fareMult: 1.02 },
  { level: 3, id: 'park', name: 'Your own keke park and workshop', blurb: 'A branded park with a workshop and a line of drivers.', cost: 400000, needRep: 3, perDay: 22000, fareMult: 1.03 },
]);

export const businessAt = (level) => BUSINESS[clamp(whole(level), 0, BUSINESS.length - 1)];

/** Why the next step cannot be bought yet, or null when it can. */
export function upgradeBlock(level, money, repLevel) {
  const next = BUSINESS[whole(level) + 1];
  if (!next) return 'Your business is at the top level.';
  if (whole(repLevel) < next.needRep) return `Needs reputation: ${TIERS[next.needRep].name}`;
  if (whole(money) < next.cost) return `Needs ₦${(next.cost - whole(money)).toLocaleString('en-NG')} more`;
  return null;
}

/** What the fleet earns on one game day. A better reputation fills more seats, a poor one leaves kekes idle. */
export const fleetIncome = (level, repLevel) => {
  const b = businessAt(level);
  return round(b.perDay * (0.8 + 0.1 * clamp(repLevel, 0, 4)));
};

// ---------------------------------------------------------------------------------------------------------------
// The saved block and the runtime object
// ---------------------------------------------------------------------------------------------------------------

export const DAY_HISTORY = 7;

export function freshEconomy() {
  return { version: 1, reputation: freshReputation(), business: { level: 0 }, days: [], lastClosedDay: 0, totals: { tips: 0, bonuses: 0, fleet: 0, rides: 0 } };
}

export function normaliseEconomy(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const t = r.totals && typeof r.totals === 'object' ? r.totals : {};
  return {
    version: 1,
    reputation: normaliseReputation(r.reputation),
    business: { level: clamp(whole(r.business?.level), 0, BUSINESS.length - 1) },
    days: Array.isArray(r.days) ? r.days.slice(-DAY_HISTORY).map(normaliseDay) : [],
    lastClosedDay: whole(r.lastClosedDay),
    totals: { tips: whole(t.tips), bonuses: whole(t.bonuses), fleet: whole(t.fleet), rides: whole(t.rides) },
  };
}

// A hard stop within 0.25 s is only "hard" below this deceleration (m/s^2); a normal full brake is about 10.
export const HARSH_BRAKE_MS2 = 6.5;
export const SWERVE_LANES_PER_S = 3.0;

export class RideEconomy {
  constructor(saved) {
    this.data = normaliseEconomy(saved);
    this.day = emptyDay(1);
    this.sorter = new ExpenseSorter();
    this.lastSettle = null;
    this.fleetPending = 0;   // naira the fleet has earned since it was last paid
  }

  get tier() { return tierFor(this.data.reputation.points); }
  get business() { return businessAt(this.data.business.level); }
  /** Fare multiplier from reputation and business size (never below 1). */
  get fareMult() { return this.tier.fareMult * this.business.fareMult; }
  get demandMult() { return this.tier.demandMult; }
  get rating() { return averageRating(this.data.reputation); }

  /** Start tracking a new game day (called when the run starts and after every close). */
  openDay(day) {
    this.day = emptyDay(day);
    this.day.target = dailyTarget(this.tier.level, this.data.business.level);
  }

  /**
   * Count hard braking and swerving for one passenger. `state` is the passenger's own scratch object
   * (`passenger.kq`). `speed` in km/h, `lane` the player's lane position in lanes.
   */
  watch(state, dt, speed, lane) {
    if (!state || !(dt > 0)) return;
    const v = Math.max(0, Number(speed) || 0) / 3.6;
    if (state.v != null) {
      const a = (v - state.v) / dt;
      if (a < -HARSH_BRAKE_MS2 && v > 2) {
        state.brakeFor = (state.brakeFor || 0) + dt;
        if (state.brakeFor >= 0.25 && !state.braking) { state.braking = true; state.harsh = (state.harsh || 0) + 1; }
      } else {
        state.brakeFor = 0;
        if (a > -HARSH_BRAKE_MS2 * 0.4) state.braking = false;
      }
    }
    state.v = v;
    if (lane != null && Number.isFinite(lane)) {
      if (state.lane != null) {
        const rate = Math.abs(lane - state.lane) / dt;
        if (rate > SWERVE_LANES_PER_S && v > 6) {
          if (!state.swerving) { state.swerving = true; state.swerves = (state.swerves || 0) + 1; }
        } else if (rate < SWERVE_LANES_PER_S * 0.5) state.swerving = false;
      }
      state.lane = lane;
    }
  }

  /**
   * Settle one dropped passenger. `fare` is what game.js worked out; the result says what to add or take away.
   * `trip`: collisions, nearMisses, potholes (since boarding), km, seconds, wearTaken, harshBrakes, swerves, matched.
   */
  settleDrop({ fare, trip = {}, seed = 0 }) {
    const quality = scoreRide({
      collisions: trip.collisions, nearMisses: trip.nearMisses, potholes: trip.potholes,
      harshBrakes: trip.harshBrakes, swerves: trip.swerves, wearTaken: trip.wearTaken,
      tripKm: trip.km, tripSeconds: trip.seconds, matched: trip.matched,
    });
    const before = this.tier;
    const mult = this.fareMult;
    const repBonus = Math.max(0, round(whole(fare) * (mult - 1)));
    const adjust = ratingAdjustment(quality.stars, whole(fare) + repBonus);
    const applied = applyRating(this.data.reputation, quality.stars);
    this.data.reputation = applied.rep;
    const streakPay = quality.stars === 5 ? streakBonus(applied.rep.streak) : 0;
    const tip = Math.max(0, adjust);
    const cut = Math.max(0, -adjust);
    const bonus = repBonus + streakPay;
    const total = whole(fare) + bonus + adjust;

    const d = this.day;
    d.rides += 1;
    d.stars[quality.stars - 1] += 1;
    d.fares += Math.max(0, whole(fare) - cut);
    d.tips += tip;
    d.bonuses += bonus;
    d.best = Math.max(d.best, total);
    this.data.totals.tips += tip;
    this.data.totals.bonuses += bonus;
    this.data.totals.rides += 1;

    let targetBonus = 0;
    if (!d.targetHit && d.target > 0 && incomeOf(d) >= d.target) {
      d.targetHit = true;
      targetBonus = dailyTargetBonus(d.target);
      d.bonuses += targetBonus;
      this.data.totals.bonuses += targetBonus;
    }

    const result = {
      quality,
      stars: quality.stars,
      verdict: verdictFor(quality.stars, seed),
      tip, cut, repBonus, streakPay, targetBonus,
      change: adjust + repBonus + streakPay + targetBonus,   // what to add to the fare game.js already worked out
      total: total + targetBonus,
      repDelta: applied.delta,
      tierChange: applied.tierChange,
      tier: applied.tier,
      streak: applied.rep.streak,
      rating: this.rating,
      day: d.day,
    };
    this.lastSettle = result;
    return result;
  }

  /** Feed run cash, fuel and vehicle wear each frame; returns the expenses that have just been sorted. */
  observeCash(now, cash, fuel, wear) {
    const items = this.sorter.observe(now, cash, fuel, wear);
    for (const item of items) this.day[item.kind] += item.amount;
    return items;
  }

  flushCash(now) {
    const items = this.sorter.flush(now);
    for (const item of items) this.day[item.kind] += item.amount;
    return items;
  }

  /** The fleet earns while you drive: `gameMinutes` of play adds that share of a game day's fleet income. */
  accrueFleet(gameMinutes) {
    const m = Math.max(0, Number(gameMinutes) || 0);
    if (!m || !this.data.business.level) return;
    this.fleetPending += fleetIncome(this.data.business.level, this.tier.level) * (m / 1440);
  }

  /** Hand over what the fleet has earned (whole naira) and book it in today's ledger. */
  payFleet() {
    const pay = Math.floor(this.fleetPending);
    this.fleetPending -= pay;
    if (pay > 0) { this.day.fleet += pay; this.data.totals.fleet += pay; }
    return pay;
  }

  /** Close the current day: pay the fleet, store the summary, open the next day. Returns the summary. */
  closeDay(nextDay) {
    const pay = this.payFleet();
    const d = this.day;
    const summary = { ...d, stars: [...d.stars], income: incomeOf(d), costs: costsOf(d), net: netOf(d), avgStars: averageStars(d), ...gradeDay(d), fleetPaid: pay };
    // A day with nothing in it (a run that ended right after the day rolled over) is not worth a line in the history.
    if (d.rides || d.fleet || d.fuel || d.repairs || d.fines || pay) this.data.days = [...this.data.days, normaliseDay(d)].slice(-DAY_HISTORY);
    this.data.lastClosedDay = d.day;
    this.openDay(nextDay ?? d.day + 1);
    return summary;
  }

  /** Buy the next business level. Returns { ok, message, cost, level }; the caller takes the money. */
  buyUpgrade(money) {
    const block = upgradeBlock(this.data.business.level, money, this.tier.level);
    if (block) return { ok: false, message: block };
    const next = BUSINESS[this.data.business.level + 1];
    this.data.business.level = next.level;
    return { ok: true, message: `${next.name} is now yours`, cost: next.cost, level: next.level };
  }

  toJSON() { return normaliseEconomy(this.data); }
}
