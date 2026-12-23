import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SAVERS, dayNumber, daysBetween, dailyReward, STREAK_MILESTONES, milestoneFor, nextMilestone,
  welcomeBack, streakStep, KEKE_CLASSES, classById, applyClass, ensureProgression,
} from '../js/KanoStreak.mjs';

test('dates become day numbers and gaps are whole days', () => {
  assert.equal(daysBetween('2026-12-01', '2026-12-02'), 1);
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
  assert.equal(daysBetween('2026-12-05', '2026-12-05'), 0);
  assert.ok(Number.isNaN(dayNumber('not a date')) || !Number.isFinite(dayNumber('not a date')));
});

test('the daily reward grows for a week and then stops growing', () => {
  assert.equal(dailyReward(1), 600);
  assert.equal(dailyReward(7), 1200);
  assert.equal(dailyReward(30), 1200);
  assert.equal(dailyReward(0), 600);
});

test('streak milestones sit at 3, 7, 14, 21, 30, 60 and 100 days and only grant real paints', () => {
  assert.deepEqual(STREAK_MILESTONES.map((m) => m.days), [3, 7, 14, 21, 30, 60, 100]);
  assert.equal(milestoneFor(7).saver, 1);
  assert.equal(milestoneFor(14).paint, 'festival-orange');
  assert.equal(milestoneFor(30).paint, 'golden-keke');
  assert.equal(milestoneFor(5), null);
  assert.equal(nextMilestone(8).days, 14);
  assert.equal(nextMilestone(100), null);
});

test('welcome-back gifts start at a 3 day gap and grow at a week', () => {
  assert.equal(welcomeBack(1), null);
  assert.equal(welcomeBack(2), null);
  assert.equal(welcomeBack(3).money, 1000);
  assert.equal(welcomeBack(6).saver, 0);
  assert.equal(welcomeBack(7).money, 2500);
  assert.equal(welcomeBack(30).saver, 1);
  assert.equal(welcomeBack(NaN), null);
});

test('a streak grows on consecutive days and is repaired by a saver only for a single missed day', () => {
  const prev = { date: '2026-12-10', streak: 5 };
  assert.deepEqual(streakStep(prev, '2026-12-11', 0), { streak: 6, usedSaver: false, broke: false, gap: 1 });
  assert.deepEqual(streakStep(prev, '2026-12-12', 1), { streak: 6, usedSaver: true, broke: false, gap: 2 });
  assert.deepEqual(streakStep(prev, '2026-12-12', 0), { streak: 1, usedSaver: false, broke: true, gap: 2 });
  assert.equal(streakStep(prev, '2026-12-13', 2).streak, 1, 'a saver covers one missed day, not two');
  assert.equal(streakStep({ date: '2026-12-10', streak: 2 }, '2026-12-12', 0).broke, false, 'a short streak is not "broken"');
  assert.equal(streakStep({}, '2026-12-12', 0).streak, 1);
  assert.equal(streakStep(prev, '2026-12-10', 0).streak, 5, 'same day changes nothing');
});

test('keke classes only scale fare and damage and leave the driver identity alone', () => {
  assert.deepEqual(KEKE_CLASSES.map((c) => c.id), ['standard', 'comfort', 'reinforced', 'park-special']);
  assert.deepEqual(KEKE_CLASSES.map((c) => c.level), [1, 6, 14, 24]);
  const driver = { id: 'ruffneck', name: 'Ruffneck', fareMult: 1.12, damageTakenMod: 0.95, speedMod: 1 };
  assert.equal(applyClass(driver, 'standard'), driver);
  const comfy = applyClass(driver, 'comfort');
  assert.equal(comfy.id, 'ruffneck');
  assert.equal(comfy.speedMod, 1);
  assert.equal(comfy.fareMult, 1.1648);
  assert.equal(comfy.damageTakenMod, 0.95);
  assert.equal(applyClass(driver, 'reinforced').damageTakenMod, 0.8075);
  assert.equal(driver.fareMult, 1.12, 'the original driver is not changed');
  assert.equal(classById('nope').id, 'standard');
});

test('ensureProgression repairs bad data, caps savers and keeps the same object once it exists', () => {
  const fresh = ensureProgression({});
  assert.equal(fresh.savers, 0);
  assert.equal(fresh.classId, 'standard');
  assert.deepEqual(fresh.classes, ['standard']);
  assert.equal(fresh.levelSeen, 1);
  const save = { progression: { savers: 99, classes: ['comfort', 7, 'comfort'], weekly: { progress: { a: -1, b: 3 } } } };
  const prog = ensureProgression(save);
  assert.equal(prog.savers, MAX_SAVERS);
  assert.deepEqual(prog.classes, ['standard', 'comfort'], 'standard is always owned');
  assert.deepEqual(prog.weekly.progress, { b: 3 });
  assert.equal(ensureProgression(save), save.progression, 'it repairs in place and returns the saved object');
  assert.doesNotThrow(() => ensureProgression(null));
  assert.doesNotThrow(() => ensureProgression({ progression: 'x' }));
});

// ---- the saved daily claim, with a fake clock and a fake localStorage --------------------------------------------

const store = new Map();
let failWrites = false;
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { if (failWrites) throw new Error('quota'); store.set(k, String(v)); },
  removeItem: (k) => store.delete(k),
};
const at = (day) => mock.timers.setTime(Date.parse(`${day}T09:00:00+01:00`));
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-01T09:00:00+01:00') });
const storage = await import('../js/storage.js');
const { save, claimDaily, dailyLoginStatus } = storage;

test('claiming pays the base reward once a day and the status previews it first', () => {
  at('2026-12-01');
  const before = save.money;
  const status = dailyLoginStatus();
  assert.equal(status.claimed, false);
  assert.equal(status.reward, 600);
  const first = claimDaily();
  assert.equal(first.ok, true);
  assert.equal(first.reward, 600);
  assert.equal(first.streak, 1);
  assert.equal(save.money, before + 600);
  assert.equal(claimDaily().ok, false, 'a second claim on the same day pays nothing');
  assert.equal(save.money, before + 600);
});

test('seven days in a row pays the week milestone and a streak saver', () => {
  let last;
  for (let d = 2; d <= 7; d += 1) { at(`2026-12-0${d}`); last = claimDaily(); }
  assert.equal(last.streak, 7);
  assert.equal(last.base, 1200);
  assert.equal(last.milestone.days, 7);
  assert.equal(last.reward, 1200 + 2000);
  assert.equal(last.savers, 1);
});

test('a saver covers one missed day and is spent; the next miss breaks the streak', () => {
  at('2026-12-09'); // 8 Dec skipped
  const status = dailyLoginStatus();
  assert.equal(status.usedSaver, true);
  assert.equal(status.nextStreak, 8);
  const claim = claimDaily();
  assert.equal(claim.usedSaver, true);
  assert.equal(claim.streak, 8);
  assert.equal(claim.savers, 0);
  at('2026-12-11'); // 10 Dec skipped and no saver left
  const broke = claimDaily();
  assert.equal(broke.streak, 1);
  assert.equal(broke.broke, true);
});

test('coming back after a long gap pays the welcome-back gift and tracks the best streak', () => {
  at('2026-12-20'); // nine days away
  const status = dailyLoginStatus();
  assert.equal(status.welcomeBack.money, 2500);
  const claim = claimDaily();
  assert.equal(claim.reward, 600 + 2500);
  assert.equal(claim.savers, 1);
  assert.equal(ensureProgression(save).bestLoginStreak, 8);
});

test('the 14 day milestone unlocks the Festival Orange paint once and savers never exceed two', () => {
  for (let i = 1; i <= 14; i += 1) {
    const d = new Date(Date.parse('2026-12-20T09:00:00+01:00') + i * 86400000);
    mock.timers.setTime(d.getTime());
    const c = claimDaily();
    if (c.streak === 14) { assert.equal(c.paint, 'festival-orange'); }
  }
  assert.ok(save.unlockedPaints.includes('festival-orange'));
  assert.ok(ensureProgression(save).savers <= MAX_SAVERS);
});

test('if the save cannot be written the claim is rolled back completely', () => {
  mock.timers.setTime(Date.parse('2027-02-01T09:00:00+01:00'));
  const snapshot = JSON.stringify({ money: save.money, daily: save.daily, prog: save.progression, paints: save.unlockedPaints });
  failWrites = true;
  const result = claimDaily();
  failWrites = false;
  assert.equal(result.ok, false);
  assert.equal(JSON.stringify({ money: save.money, daily: save.daily, prog: save.progression, paints: save.unlockedPaints }), snapshot);
});

test.after(() => mock.timers.reset());
