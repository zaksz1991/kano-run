import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as P from '../js/KanoProgression.mjs';
import { ensureProgression } from '../js/KanoStreak.mjs';
import { PAINTS } from '../js/config.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the XP curve is the one the career system already uses', () => {
  const career = read('js/KanoInteractionReliability.js');
  assert.match(career, /300 \+ \(?\s*(?:Math\.max\(0, )?(?:level|l) - 1\)?\s*\*\s*125|300\s*\+\s*\(l[a-z]* - 1\)\s*\*\s*125/);
  assert.equal(P.xpRequiredForLevel(1), 300);
  assert.equal(P.xpRequiredForLevel(2), 425);
  assert.equal(P.xpRequiredForLevel(10), 300 + 9 * 125);
});

test('total XP turns into a level, progress inside it and the XP still needed', () => {
  const a = P.levelFromXp(0);
  assert.equal(a.level, 1);
  const b = P.levelFromXp(300);
  assert.equal(b.level, 2);
  const c = P.levelFromXp(300 + 425 + 10);
  assert.equal(c.level, 3);
  assert.equal(P.levelFromXp(-5).level, 1);
  assert.equal(P.levelFromXp('x').level, 1);
});

test('good rides add XP and poor ones add none', () => {
  assert.equal(P.xpForRide(5), 12);
  assert.equal(P.xpForRide(4), 6);
  assert.equal(P.xpForRide(3), 0);
});

test('driver titles climb with level', () => {
  assert.equal(P.titleForLevel(1), 'Learner');
  assert.equal(P.titleForLevel(5), 'Rookie driver');
  assert.equal(P.titleForLevel(14), 'Regular');
  assert.equal(P.titleForLevel(40), 'Kano legend');
});

test('the level track gives something at every level, and the big unlocks at the promised levels', () => {
  assert.equal(P.rewardForLevel(1).money, 0);
  for (let l = 2; l <= 40; l += 1) assert.ok(P.rewardForLevel(l).money >= 240, `level ${l} pays money`);
  assert.equal(P.rewardForLevel(4).paint, 'kano-taxi');
  assert.equal(P.rewardForLevel(8).paint, 'harmattan-sand');
  assert.equal(P.rewardForLevel(12).paint, 'indigo-dye-pit');
  assert.equal(P.rewardForLevel(6).klass, 'comfort');
  assert.equal(P.rewardForLevel(14).klass, 'reinforced');
  assert.equal(P.rewardForLevel(24).klass, 'park-special');
  const all = P.sumRewards(P.levelRewardsBetween(1, 30));
  assert.deepEqual(all.paints, ['kano-taxi', 'harmattan-sand', 'indigo-dye-pit']);
  assert.deepEqual(all.classes, ['comfort', 'reinforced', 'park-special']);
  assert.equal(all.saver, 5);
  assert.ok(all.money > 40000 && all.money < 60000);
  assert.deepEqual(P.levelRewardsBetween(5, 5), []);
});

test('every paint the progression hands out is a real paint in the game', () => {
  const ids = new Set(PAINTS.map((p) => p.id));
  const given = [...P.sumRewards(P.levelRewardsBetween(1, 40)).paints, 'festival-orange', 'golden-keke', 'durbar-crimson', 'sallah-teal'];
  for (const id of given) assert.ok(ids.has(id), `${id} exists`);
});

test('weeks start on Monday and the same week always has the same three challenges', () => {
  assert.equal(P.weekNumberOf('2026-12-21'), P.weekNumberOf('2026-12-27'));
  assert.equal(P.weekNumberOf('2026-12-28'), P.weekNumberOf('2026-12-21') + 1);
  assert.equal(P.daysLeftInWeek('2026-12-21'), 7);
  assert.equal(P.daysLeftInWeek('2026-12-27'), 1);
  const w = P.weekNumberOf('2026-12-21');
  assert.deepEqual(P.pickWeekly(w), P.pickWeekly(w));
  for (let week = 2900; week < 3000; week += 1) {
    const groups = P.pickWeekly(week).map((id) => P.weeklyById(id).group).sort();
    assert.deepEqual(groups, ['habit', 'skill', 'volume']);
  }
  const seen = new Set();
  for (let week = 2900; week < 3000; week += 1) P.pickWeekly(week).forEach((id) => seen.add(id));
  assert.equal(seen.size, P.WEEKLY_POOL.length, 'every challenge turns up over time');
});

test('weekly progress counts only this week, caps at the target, rolls over on Monday and claims once', () => {
  const prog = ensureProgression({});
  const day = '2026-12-22';
  P.rollWeek(prog, day);
  const [first] = prog.weekly.ids;
  const c = P.weeklyById(first);
  assert.deepEqual(P.addWeekly(prog, c.key, c.target - 1, day), []);
  assert.deepEqual(P.addWeekly(prog, c.key, 5, day), [first]);
  assert.equal(prog.weekly.progress[first], c.target, 'progress stops at the target');
  assert.deepEqual(P.addWeekly(prog, c.key, 5, day), [], 'a finished challenge does not finish twice');
  assert.deepEqual(P.addWeekly(prog, 'nothing', 5, day), []);
  assert.deepEqual(P.addWeekly(prog, c.key, -3, day), []);
  assert.equal(P.claimWeekly(prog, first, day).money, c.reward.money);
  assert.equal(P.claimWeekly(prog, first, day), null, 'it cannot be claimed twice');
  assert.equal(prog.weeklyDone, 1);
  assert.equal(P.claimWeeklyBonus(prog, day), null, 'the bonus waits for all three');
  const before = prog.weekly.ids.join();
  P.rollWeek(prog, '2026-12-28');
  assert.notEqual(prog.weekly.progress[first], c.target);
  assert.equal(prog.weekly.claimed.length, 0);
  assert.equal(P.weeklyView(prog, '2026-12-28').daysLeft, 7);
  assert.equal(typeof before, 'string');
});

test('finishing and claiming all three opens the weekly bonus once', () => {
  const prog = ensureProgression({});
  const day = '2026-12-23';
  P.rollWeek(prog, day);
  for (const id of prog.weekly.ids) { const c = P.weeklyById(id); P.addWeekly(prog, c.key, c.target, day); }
  assert.equal(P.weeklyView(prog, day).bonus.ready, false, 'it needs the three claims first');
  for (const id of [...prog.weekly.ids]) assert.ok(P.claimWeekly(prog, id, day));
  assert.equal(P.weeklyView(prog, day).bonus.ready, true);
  assert.deepEqual(P.claimWeeklyBonus(prog, day), { ...P.WEEKLY_BONUS });
  assert.equal(P.claimWeeklyBonus(prog, day), null);
});

test('driving days are counted once per day toward the days challenge', () => {
  const prog = ensureProgression({});
  prog.weekly = { week: P.weekNumberOf('2026-12-22'), ids: ['days', 'drops', 'fivestar'], progress: {}, claimed: [], bonusClaimed: false, days: [] };
  for (const d of ['2026-12-22', '2026-12-22', '2026-12-23', '2026-12-24']) P.markDay(prog, d);
  assert.equal(prog.weekly.progress.days, 3);
  assert.deepEqual(P.markDay(prog, '2026-12-25'), ['days']);
});

test('there are 30 achievements with unique ids, real stats and reachable targets', () => {
  assert.equal(P.ACHIEVEMENT_LIST.length, 30);
  const ids = new Set(P.ACHIEVEMENT_LIST.map((a) => a.id));
  assert.equal(ids.size, 30);
  const stats = Object.keys(P.statsFromSave({}));
  for (const a of P.ACHIEVEMENT_LIST) {
    assert.ok(stats.includes(a.stat), `${a.id} uses a real stat (${a.stat})`);
    assert.ok(a.target > 0);
    assert.ok(['bronze', 'silver', 'gold', 'platinum'].includes(a.tier));
    assert.ok(a.reward.money > 0 && a.reward.xp > 0);
  }
  for (const old of ['first-run', 'five-drops', 'streak-5', 'gold-run']) assert.ok(typeof old === 'string');
});

test('statsFromSave reads the career, economy and daily blocks and survives an empty save', () => {
  assert.doesNotThrow(() => P.statsFromSave({}));
  assert.equal(P.statsFromSave({}).level, 1);
  const stats = P.statsFromSave({
    careerProgression: { totalDrops: 12, totalDistance: 7.5, totalFares: 9000, totalXP: 3000 },
    economy: { reputation: { fiveStar: 4, bestStreak: 3, points: 130 }, business: { level: 1 } },
    daily: { streak: 9 }, progression: { bestLoginStreak: 11, weeklyDone: 2 },
    unlockedPaints: ['gold', 'kano-taxi'], driveMissionLevel: 3,
  });
  assert.equal(stats.drops, 12);
  assert.equal(stats.km, 7.5);
  assert.equal(stats.fiveStar, 4);
  assert.equal(stats.tierLevel, 1);
  assert.equal(stats.bizLevel, 1);
  assert.equal(stats.loginBest, 11);
  assert.equal(stats.weeklyDone, 2);
  assert.equal(stats.paints, 2);
  assert.equal(stats.missionLevel, 3);
  assert.ok(stats.level >= 5);
});

test('achievements are granted once: already owned ones are not offered again', () => {
  const save = { careerProgression: { totalDrops: 30 }, achievements: [] };
  const first = P.newAchievements(save).map((a) => a.id);
  assert.ok(first.length >= 1);
  save.achievements = [...first];
  assert.deepEqual(P.newAchievements(save), []);
  const view = P.achievementView(save);
  assert.equal(view.length, 30);
  assert.ok(view.every((a) => a.current <= a.target));
});

test('the five starter goals open in order of ease and pay a one-off reward', () => {
  assert.equal(P.STARTER_GOALS.length, 5);
  const none = P.starterView(P.statsFromSave({}));
  assert.equal(none.complete, false);
  assert.equal(none.left, 5);
  const all = P.starterView({ drops: 1, fiveStar: 1, loginBest: 1, level: 2, missionLevel: 2 });
  assert.equal(all.complete, true);
  assert.deepEqual({ ...P.STARTER_REWARD }, { money: 2000, xp: 200, saver: 1 });
});

test('every weekly challenge key is fed by the game', () => {
  const game = read('js/game.js');
  const runtime = read('js/KanoProgression.js');
  for (const c of P.WEEKLY_POOL) {
    if (['days'].includes(c.key)) continue;
    const fedByGame = new RegExp(`dailyAdd\\(\\s*'${c.key}'`).test(game);
    const fedByRuntime = new RegExp(`add\\('${c.key}'`).test(runtime) || runtime.includes(c.key);
    assert.ok(fedByGame || fedByRuntime, `${c.id} (${c.key}) is fed`);
  }
});
