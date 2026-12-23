/**
 * Long-term progression rules (Phase 7). Pure: no DOM, no storage, no timers, so every rule is testable in Node.
 *
 *  - Driver level (the existing career XP) gets a reward track, driver titles and three keke classes.
 *  - Weekly challenges: three goals a week, picked from the week number so they cannot be re-rolled.
 *  - Achievements and the first-session "getting started" goals.
 *  - Streak rules live in KanoStreak.mjs (they are used at start-up); this file re-exports them.
 *
 * `KanoProgression.js` applies these rules to the save and the game, `KanoProgressionUi.js` draws them.
 */
import { tierFor } from './KanoRideEconomy.mjs';
import {
  MAX_SAVERS, dayNumber, daysBetween, dailyReward, STREAK_MILESTONES, milestoneFor, nextMilestone, welcomeBack, streakStep, ensureProgression,
  KEKE_CLASSES, classById, applyClass,
} from './KanoStreak.mjs';

export {
  MAX_SAVERS, dayNumber, daysBetween, dailyReward, STREAK_MILESTONES, milestoneFor, nextMilestone, welcomeBack, streakStep, ensureProgression,
  KEKE_CLASSES, classById, applyClass,
};

const whole = (v) => Math.max(0, Math.floor(Number(v) || 0));
export const naira = (n) => `₦${Math.round(Number(n) || 0).toLocaleString('en-NG')}`;

// ---------------------------------------------------------------------------------------------------------------
// Driver level (career XP). The curve is the one KanoInteractionReliability already uses, so levels never disagree.
// ---------------------------------------------------------------------------------------------------------------

export const xpRequiredForLevel = (level) => 300 + Math.max(0, level - 1) * 125;

export function levelFromXp(totalXp) {
  let remaining = Math.max(0, Number(totalXp) || 0);
  let level = 1;
  let required = xpRequiredForLevel(level);
  while (remaining >= required && level < 999) { remaining -= required; level += 1; required = xpRequiredForLevel(level); }
  return { level, xpIntoLevel: Math.floor(remaining), xpToNext: required };
}

/** XP for one finished ride on top of what distance and drop-offs already give. */
export const xpForRide = (stars) => ({ 5: 12, 4: 6 }[stars] || 0);

export const TITLES = Object.freeze([
  { from: 1, name: 'Learner' }, { from: 5, name: 'Rookie driver' }, { from: 10, name: 'Regular' }, { from: 15, name: 'Experienced driver' },
  { from: 20, name: 'Oga driver' }, { from: 30, name: 'Park chief' }, { from: 40, name: 'Kano legend' },
]);
export const titleForLevel = (level) => [...TITLES].reverse().find((t) => level >= t.from)?.name || TITLES[0].name;

// ---------------------------------------------------------------------------------------------------------------
// The level reward track
// ---------------------------------------------------------------------------------------------------------------

const SPECIAL_LEVELS = Object.freeze({
  2: { saver: 1 },
  4: { paint: 'kano-taxi' },
  5: { saver: 1 },
  6: { klass: 'comfort' },
  8: { paint: 'harmattan-sand' },
  10: { money: 1500, saver: 1 },
  12: { paint: 'indigo-dye-pit' },
  14: { klass: 'reinforced' },
  16: { money: 2500 },
  20: { money: 4000, saver: 1 },
  24: { klass: 'park-special' },
  25: { money: 6000 },
  30: { money: 10000, saver: 1 },
});

/** What reaching `level` gives: { money, saver, paint, klass }. Level 1 gives nothing. */
export function rewardForLevel(level) {
  const n = whole(level);
  if (n < 2) return { money: 0, saver: 0, paint: null, klass: null };
  const special = SPECIAL_LEVELS[n] || {};
  const base = Math.round((200 + 40 * n) / 10) * 10;
  return { money: base + (special.money || 0), saver: special.saver || 0, paint: special.paint || null, klass: special.klass || null };
}

/** The rewards for every level above `from` up to and including `to`. */
export function levelRewardsBetween(from, to) {
  const out = [];
  for (let l = whole(from) + 1; l <= whole(to); l += 1) out.push({ level: l, ...rewardForLevel(l) });
  return out;
}

export function sumRewards(list) {
  return list.reduce((a, r) => ({
    money: a.money + (r.money || 0), saver: a.saver + (r.saver || 0), xp: a.xp + (r.xp || 0),
    paints: r.paint ? [...a.paints, r.paint] : a.paints, classes: r.klass ? [...a.classes, r.klass] : a.classes,
  }), { money: 0, saver: 0, xp: 0, paints: [], classes: [] });
}

export function describeReward(r) {
  const bits = [];
  if (r.money) bits.push(naira(r.money));
  if (r.xp) bits.push(`${r.xp} XP`);
  if (r.saver) bits.push(`${r.saver} streak saver${r.saver > 1 ? 's' : ''}`);
  if (r.paint) bits.push(`paint: ${r.paintName || r.paint}`);
  if (r.klass) bits.push(`keke: ${classById(r.klass).name}`);
  return bits.join(' · ') || 'Nothing yet';
}

// ---------------------------------------------------------------------------------------------------------------
// Weekly challenges
// ---------------------------------------------------------------------------------------------------------------

/** Monday-based week number since 1970 (1970-01-01 was a Thursday). */
export const weekNumberOf = (dateText) => Math.floor((dayNumber(dateText) + 3) / 7);
/** Days left in the week, counting today (7 on a Monday, 1 on a Sunday). */
export const daysLeftInWeek = (dateText) => 7 - ((dayNumber(dateText) + 3) % 7);

export const WEEKLY_POOL = Object.freeze([
  { id: 'drops', group: 'volume', key: 'drops', target: 35, title: 'Drop 35 passengers', reward: { money: 2500, xp: 350 } },
  { id: 'fares', group: 'volume', key: 'fares', target: 25000, title: 'Earn ₦25,000 in fares', reward: { money: 3000, xp: 400 }, money: true },
  { id: 'distance', group: 'volume', key: 'distance', target: 15, title: 'Drive 15 km', unit: 'km', reward: { money: 2500, xp: 350 } },
  { id: 'fivestar', group: 'skill', key: 'fiveStar', target: 12, title: 'Earn 12 five-star ratings', reward: { money: 3000, xp: 450 } },
  { id: 'matched', group: 'skill', key: 'matchedDrops', target: 20, title: 'Drop 20 passengers at the right stop', reward: { money: 2500, xp: 350 } },
  { id: 'checkpoints', group: 'skill', key: 'checkpoints', target: 8, title: 'Get through 8 checkpoints', reward: { money: 2000, xp: 300 } },
  { id: 'tips', group: 'skill', key: 'tips', target: 500, title: 'Collect ₦500 in tips', reward: { money: 3000, xp: 400 }, money: true },
  { id: 'days', group: 'habit', key: 'days', target: 4, title: 'Drive on 4 different days', reward: { money: 2500, xp: 350 } },
  { id: 'refills', group: 'habit', key: 'refills', target: 5, title: 'Refuel 5 times', reward: { money: 1800, xp: 250 } },
]);
export const WEEKLY_BONUS = Object.freeze({ money: 4000, xp: 600, saver: 1 });

function rng(seed) {
  let a = (Math.floor(seed) ^ 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Three challenge ids for a week: one volume goal, one skill goal and one habit goal, always the same for that week. */
export function pickWeekly(week) {
  const next = rng(week);
  return ['volume', 'skill', 'habit'].map((group) => {
    const pool = WEEKLY_POOL.filter((c) => c.group === group);
    return pool[Math.floor(next() * pool.length)].id;
  });
}
export const weeklyById = (id) => WEEKLY_POOL.find((c) => c.id === id) || null;

/** Start the current week if the saved one is old. Returns true when it rolled over. */
export function rollWeek(prog, today) {
  const week = weekNumberOf(today);
  if (!Number.isFinite(week) || prog.weekly.week === week) return false;
  prog.weekly = { week, ids: pickWeekly(week), progress: {}, claimed: [], bonusClaimed: false, days: [] };
  return true;
}

/** Add progress. Returns the ids that have just been completed. */
export function addWeekly(prog, key, amount, today) {
  rollWeek(prog, today);
  const n = Number(amount);
  if (!(n > 0)) return [];
  const finished = [];
  for (const id of prog.weekly.ids) {
    const c = weeklyById(id);
    if (!c || c.key !== key) continue;
    const before = prog.weekly.progress[id] || 0;
    if (before >= c.target) continue;
    const after = Math.min(c.target, before + n);
    prog.weekly.progress[id] = Math.round(after * 100) / 100;
    if (after >= c.target) finished.push(id);
  }
  return finished;
}

/** Count today once as a driving day. */
export function markDay(prog, today) {
  rollWeek(prog, today);
  if (prog.weekly.days.includes(today)) return [];
  prog.weekly.days.push(today);
  return addWeekly(prog, 'days', 1, today);
}

export function weeklyView(prog, today) {
  rollWeek(prog, today);
  const items = prog.weekly.ids.map((id) => {
    const c = weeklyById(id);
    const progress = Math.min(c.target, prog.weekly.progress[id] || 0);
    return { ...c, progress, done: progress >= c.target, claimed: prog.weekly.claimed.includes(id) };
  });
  const allDone = items.every((i) => i.done);
  return {
    items,
    daysLeft: daysLeftInWeek(today),
    bonus: { reward: WEEKLY_BONUS, ready: allDone && items.every((i) => i.claimed) && !prog.weekly.bonusClaimed, claimed: prog.weekly.bonusClaimed, allDone },
  };
}

/** Mark one challenge claimed. Returns its reward, or null if it is not ready. */
export function claimWeekly(prog, id, today) {
  const view = weeklyView(prog, today);
  const item = view.items.find((i) => i.id === id);
  if (!item || !item.done || item.claimed) return null;
  prog.weekly.claimed.push(id);
  prog.weeklyDone = whole(prog.weeklyDone) + 1;
  return { ...item.reward };
}

export function claimWeeklyBonus(prog, today) {
  const view = weeklyView(prog, today);
  if (!view.bonus.ready) return null;
  prog.weekly.bonusClaimed = true;
  return { ...WEEKLY_BONUS };
}

// ---------------------------------------------------------------------------------------------------------------
// Achievements and the first-session goals
// ---------------------------------------------------------------------------------------------------------------

const TIER_REWARD = Object.freeze({ bronze: { money: 300, xp: 60 }, silver: { money: 800, xp: 150 }, gold: { money: 2000, xp: 350 }, platinum: { money: 5000, xp: 800 } });

const A = (id, name, desc, stat, target, tier, group) => ({ id, name, desc, stat, target, tier, group, reward: TIER_REWARD[tier] });

export const ACHIEVEMENT_LIST = Object.freeze([
  A('ride-first', 'First fare', 'Drop your first passenger.', 'drops', 1, 'bronze', 'Driving'),
  A('drops-25', 'Regular driver', 'Drop 25 passengers.', 'drops', 25, 'bronze', 'Driving'),
  A('drops-100', 'Park veteran', 'Drop 100 passengers.', 'drops', 100, 'silver', 'Driving'),
  A('drops-500', 'Face of the park', 'Drop 500 passengers.', 'drops', 500, 'gold', 'Driving'),
  A('km-10', 'Ten kilometres', 'Drive 10 km in total.', 'km', 10, 'bronze', 'Driving'),
  A('km-50', 'Long haul', 'Drive 50 km in total.', 'km', 50, 'silver', 'Driving'),
  A('km-250', 'Road warrior', 'Drive 250 km in total.', 'km', 250, 'gold', 'Driving'),
  A('fares-100k', 'Six-figure driver', 'Earn ₦100,000 in fares.', 'fares', 100000, 'silver', 'Money'),
  A('fares-1m', 'Millionaire of the road', 'Earn ₦1,000,000 in fares.', 'fares', 1000000, 'platinum', 'Money'),
  A('five-1', 'First five stars', 'Earn a five-star rating.', 'fiveStar', 1, 'bronze', 'Service'),
  A('five-25', 'Smooth operator', 'Earn 25 five-star ratings.', 'fiveStar', 25, 'silver', 'Service'),
  A('five-100', 'Everybody asks for you', 'Earn 100 five-star ratings.', 'fiveStar', 100, 'gold', 'Service'),
  A('streak-5', 'Five in a row', 'Five five-star rides in a row.', 'fiveStreak', 5, 'silver', 'Service'),
  A('streak-12', 'Unbeatable', 'Twelve five-star rides in a row.', 'fiveStreak', 12, 'gold', 'Service'),
  A('tier-1', 'Known on the road', 'Reach reputation level 1.', 'tierLevel', 1, 'bronze', 'Service'),
  A('tier-2', 'Trusted driver', 'Reach reputation level 2.', 'tierLevel', 2, 'silver', 'Service'),
  A('tier-4', 'Park legend', 'Reach the top reputation level.', 'tierLevel', 4, 'platinum', 'Service'),
  A('biz-1', 'Boss of a second keke', 'Buy your second keke.', 'bizLevel', 1, 'silver', 'Business'),
  A('biz-3', 'Park owner', 'Own your own keke park.', 'bizLevel', 3, 'platinum', 'Business'),
  A('login-3', 'Back again', 'Claim the daily reward 3 days in a row.', 'loginBest', 3, 'bronze', 'Habit'),
  A('login-7', 'A full week', 'Claim the daily reward 7 days in a row.', 'loginBest', 7, 'silver', 'Habit'),
  A('login-30', 'A month of Kano mornings', 'Claim the daily reward 30 days in a row.', 'loginBest', 30, 'platinum', 'Habit'),
  A('weekly-1', 'Weekly winner', 'Finish a weekly challenge.', 'weeklyDone', 1, 'bronze', 'Habit'),
  A('weekly-10', 'Never misses a week', 'Finish 10 weekly challenges.', 'weeklyDone', 10, 'gold', 'Habit'),
  A('level-5', 'Rookie driver', 'Reach driver level 5.', 'level', 5, 'bronze', 'Career'),
  A('level-10', 'Regular', 'Reach driver level 10.', 'level', 10, 'silver', 'Career'),
  A('level-25', 'Oga driver', 'Reach driver level 25.', 'level', 25, 'gold', 'Career'),
  A('paints-4', 'Colour collector', 'Own 4 keke paints.', 'paints', 4, 'bronze', 'Garage'),
  A('paints-9', 'The whole rainbow', 'Own 9 keke paints.', 'paints', 9, 'gold', 'Garage'),
  A('mission-10', 'Mission master', 'Reach mission level 10.', 'missionLevel', 10, 'silver', 'Career'),
]);

/** Everything the achievements and first-session goals look at, read from a save. */
export function statsFromSave(save = {}) {
  const career = save.careerProgression || {};
  const econ = save.economy || {};
  const rep = econ.reputation || {};
  const prog = save.progression || {};
  return {
    drops: whole(career.totalDrops),
    km: Number(career.totalDistance) || 0,
    fares: whole(career.totalFares),
    fiveStar: whole(rep.fiveStar),
    fiveStreak: whole(rep.bestStreak),
    tierLevel: tierFor(whole(rep.points)).level,
    bizLevel: whole(econ.business?.level),
    loginBest: Math.max(whole(prog.bestLoginStreak), whole(save.daily?.streak)),
    weeklyDone: whole(prog.weeklyDone),
    level: levelFromXp(career.totalXP).level,
    paints: Array.isArray(save.unlockedPaints) ? save.unlockedPaints.length : 1,
    missionLevel: Math.max(1, whole(save.driveMissionLevel)),
  };
}

export const achievementDone = (a, stats) => (Number(stats[a.stat]) || 0) >= a.target;

/** Achievements that are met but not yet in `save.achievements`. */
export function newAchievements(save, stats = statsFromSave(save)) {
  const have = new Set(Array.isArray(save.achievements) ? save.achievements : []);
  return ACHIEVEMENT_LIST.filter((a) => !have.has(a.id) && achievementDone(a, stats));
}

export function achievementView(save, stats = statsFromSave(save)) {
  const have = new Set(Array.isArray(save.achievements) ? save.achievements : []);
  return ACHIEVEMENT_LIST.map((a) => {
    const cur = Math.min(a.target, Number(stats[a.stat]) || 0);
    return { ...a, current: cur, done: have.has(a.id) || cur >= a.target };
  });
}

export const STARTER_GOALS = Object.freeze([
  { id: 'drop', text: 'Drop your first passenger', stat: 'drops', target: 1 },
  { id: 'five', text: 'Earn your first five-star rating', stat: 'fiveStar', target: 1 },
  { id: 'daily', text: 'Claim your daily reward', stat: 'loginBest', target: 1 },
  { id: 'level2', text: 'Reach driver level 2', stat: 'level', target: 2 },
  { id: 'mission', text: 'Finish mission level 1', stat: 'missionLevel', target: 2 },
]);
export const STARTER_REWARD = Object.freeze({ money: 2000, xp: 200, saver: 1 });

export function starterView(stats) {
  const items = STARTER_GOALS.map((g) => ({ ...g, done: (Number(stats[g.stat]) || 0) >= g.target }));
  return { items, complete: items.every((i) => i.done), left: items.filter((i) => !i.done).length };
}
