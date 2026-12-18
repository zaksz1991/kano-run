import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as sr from '../js/KanoSponsoredRoutes.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// ---------- the three challenges ----------
test('three sponsored challenges on real routes, with made-up sponsors and naira rewards only', async () => {
  assert.deepEqual(sr.SPONSORED_IDS, ['zoo-road', 'sabon-gari', 'market-rush']);
  const { ROUTES } = await import('../js/config.js');
  for (const def of sr.SPONSORED_ROUTES) {
    const route = ROUTES.find((r) => r.id === def.routeId);
    assert.ok(route, `${def.id}: route ${def.routeId} exists`);
    assert.equal(route.name, def.route, `${def.id}: route name matches`);
    assert.ok(def.reward > 0 && def.seconds >= 120 && def.unlockLevel >= 2);
    assert.ok(['drops', 'boards', 'fares'].includes(def.goal.stat), 'only stats the game already reports');
    assert.match(def.sponsor, /^[A-Z][A-Za-z ]+$/);
  }
  // no real brand names, no money other than in-game naira
  const text = JSON.stringify(sr.SPONSORED_ROUTES);
  assert.doesNotMatch(text, /Dangote|Indomie|MTN|Glo|Airtel|Coca|Pepsi|Peak|Milo|Nestle|Opay|Paystack|Flutterwave|USD|\$/i);
});

test('goals read in plain words', () => {
  assert.equal(sr.describeGoal(sr.sponsoredRoute('zoo-road')), 'Drop 6 passengers');
  assert.equal(sr.describeGoal(sr.sponsoredRoute('sabon-gari')), 'Earn ₦4,000 in fares');
  assert.equal(sr.describeGoal(sr.sponsoredRoute('market-rush')), 'Board 8 passengers');
  assert.equal(sr.formatClock(300), '5:00');
  assert.equal(sr.formatClock(61.2), '1:02');
  assert.equal(sr.formatClock(-3), '0:00');
});

test('each challenge opens at its mission level', () => {
  const [zoo, sg, mr] = sr.SPONSORED_ROUTES;
  assert.equal(sr.sponsoredUnlocked(zoo, 2), false);
  assert.equal(sr.sponsoredUnlocked(zoo, 3), true);
  assert.equal(sr.sponsoredUnlocked(sg, 4), false);
  assert.equal(sr.sponsoredUnlocked(sg, 5), true);
  assert.equal(sr.sponsoredUnlocked(mr, 6), false);
  assert.equal(sr.sponsoredUnlocked(mr, 7), true);
});

// ---------- one attempt ----------
test('progress counts only the goal stat, completes once, and the clock can fail it', () => {
  const def = sr.sponsoredRoute('zoo-road');
  const run = sr.newSponsoredRun(def, 10);
  assert.equal(sr.addProgress(run, def, 'boards', 1), 'ignored');
  assert.equal(sr.addProgress(run, def, 'drops', 0), 'ignored');
  for (let i = 1; i < 6; i++) assert.equal(sr.addProgress(run, def, 'drops', 1), 'progress');
  assert.equal(sr.addProgress(run, def, 'drops', 1), 'done');
  assert.equal(run.done, true);
  assert.equal(run.progress, 6);
  assert.equal(sr.addProgress(run, def, 'drops', 1), 'ignored', 'a finished attempt does not count again');

  const slow = sr.newSponsoredRun(def, 100);
  assert.equal(sr.secondsLeft(slow, def, 100), 300);
  assert.equal(sr.secondsLeft(slow, def, 250), 150);
  assert.equal(sr.expireRun(slow, def, 399), false);
  assert.equal(sr.expireRun(slow, def, 400), true);
  assert.equal(sr.expireRun(slow, def, 401), false, 'fails once');
  assert.equal(sr.addProgress(slow, def, 'drops', 1), 'ignored');
});

test('fares are summed in naira', () => {
  const def = sr.sponsoredRoute('sabon-gari');
  const run = sr.newSponsoredRun(def, 0);
  assert.equal(sr.addProgress(run, def, 'fares', 1500), 'progress');
  assert.equal(sr.addProgress(run, def, 'fares', 2000), 'progress');
  assert.equal(sr.addProgress(run, def, 'fares', 600), 'done');
});

// ---------- the running game ----------
function fakeGame(elapsed = 0) {
  const toasts = [];
  return { s: { elapsed, fares: 0, score: 100 }, ui: { toast: (m) => toasts.push(m) }, toasts };
}

test('finishing pays the reward into the run once and tells the player', () => {
  const g = fakeGame(5);
  sr.sponsoredStart(g, 'market-rush');
  assert.equal(g.s.sponsored.id, 'market-rush');
  for (let i = 0; i < 8; i++) { g.s.elapsed += 20; sr.sponsoredAdd(g, 'boards', 1); }
  assert.equal(g.s.sponsored.done, true);
  assert.equal(g.s.fares, 3000);
  assert.equal(g.s.score, 3100);
  assert.ok(g.toasts.some((t) => /Kano Market Rush complete/.test(t) && /₦3,000/.test(t) && /Kasuwa Fresh Foods/.test(t)));
  sr.sponsoredAdd(g, 'boards', 1);
  assert.equal(g.s.fares, 3000, 'paid once');
});

test('running out of time ends the attempt without a reward', () => {
  const g = fakeGame(0);
  sr.sponsoredStart(g, 'zoo-road');
  g.s.elapsed = 301;
  sr.sponsoredAdd(g, 'drops', 1);
  assert.equal(g.s.sponsored.failed, true);
  assert.equal(g.s.fares, 0);
  assert.ok(g.toasts.some((t) => /time is up/.test(t)));
  assert.equal(sr.sponsoredFinish(g), '', 'a failed attempt is not put on a board');
});

test('a game with no challenge, or a broken one, is never disturbed', () => {
  sr.sponsoredAdd({ s: {} }, 'drops', 1);
  sr.sponsoredAdd(null, 'drops', 1);
  sr.sponsoredAdd({ s: { sponsored: { id: 'nope' } } }, 'drops', 1);
  assert.equal(sr.sponsoredFinish({ s: {} }), '');
  assert.equal(sr.sponsoredFinish(null), '');
  assert.equal(sr.sponsoredStart(fakeGame(), 'nope'), null);
});

// ---------- scores kept on this device ----------
test('the board keeps the five best scores per challenge', () => {
  let st = sr.emptyState();
  for (const score of [500, 900, 100, 700, 300, 800, 50]) st = sr.recordCompletion(st, 'zoo-road', { score, seconds: 120, at: score });
  assert.deepEqual(st.boards['zoo-road'].map((r) => r.score), [900, 800, 700, 500, 300]);
  assert.equal(st.completions['zoo-road'], 7);
  assert.deepEqual(st.boards['sabon-gari'], []);
  assert.deepEqual(sr.recordCompletion(st, 'made-up', { score: 1 }).boards['made-up'], undefined);
});

test('damaged saved data is cleaned, not trusted', () => {
  const st = sr.cleanState({ boards: { 'zoo-road': [{ score: -5 }, { score: 'x' }, null, { score: 12.9, seconds: '7' }] }, completions: { 'zoo-road': 'abc' } });
  assert.deepEqual(st.boards['zoo-road'], [{ score: 12, seconds: 7, at: 0 }]);
  assert.equal(st.completions['zoo-road'], undefined);
  assert.deepEqual(sr.cleanState('garbage').boards['zoo-road'], undefined);
});

// ---------- wired into the game ----------
test('game.js reports each stat to a running challenge only, and the code loads on demand', () => {
  const game = read('js/game.js');
  assert.doesNotMatch(game, /KanoSponsoredRoutes/, 'game.js does not import it, so it is not in the start-up download');
  assert.match(game, /dailyAdd\(key, amount\) \{\s*[^\n]*\n\s*if \(this\.s\?\.sponsored\) window\.kanoSponsored\?\.add\(this, key, amount\);/);
  assert.match(game, /challenge: \(s\.sponsored && window\.kanoSponsored\?\.finish\(this\)\) \|\| '',/);
  const ui = read('js/KanoSponsoredRoutesUi.js');
  assert.match(ui, /window\.kanoSponsored = \{ add: sponsoredAdd, finish: \(game\) => submitFinished\(game, sponsoredFinish\(game\)\), start: sponsoredStart \}/);
});

test('a finished challenge id survives on the saved run record, and nothing else does', async () => {
  // storage.js commits through localStorage and rolls a run back if that fails, so give Node a working one before it loads
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
  };
  const store = await import('../js/storage.js');
  const before = store.save.lastRuns.length;
  store.bankRun({ score: 400, fares: 300, distance: 1, seconds: 60, driver: 'Ruffneck', mode: 'career', challenge: 'zoo-road' });
  assert.equal(store.save.lastRuns[0].challenge, 'zoo-road');
  store.bankRun({ score: 400, fares: 300, distance: 1, seconds: 60, driver: 'Ruffneck', mode: 'career', challenge: '' });
  assert.equal('challenge' in store.save.lastRuns[0], false);
  store.bankRun({ score: 400, fares: 300, distance: 1, seconds: 60, driver: 'Ruffneck', mode: 'career' });
  assert.equal('challenge' in store.save.lastRuns[0], false);
  store.bankRun({ score: 400, fares: 300, distance: 1, seconds: 60, driver: 'Ruffneck', mode: 'career', challenge: 'BAD ID!!' });
  assert.equal('challenge' in store.save.lastRuns[0], false);
  assert.equal(store.save.lastRuns.length, Math.min(20, before + 4));
});

test('the global leaderboard bridge sends the challenge id with the score', () => {
  const bridge = read('js/GlobalLeaderboardBridge.js');
  assert.match(bridge, /challenge: typeof run\.challenge === 'string'/);
  assert.match(bridge, /challenge: payloadRecord\.challenge,/);
});

test('a challenge attaches only to a run that started after the tap, not to the idle title-screen state', () => {
  const ui = read('js/KanoSponsoredRoutesUi.js');
  assert.match(ui, /Number\(s\.runStartedAt\) >= armed\.at/);
  assert.match(ui, /window\.kanoSponsoredArmed = \{ id, at: Date\.now\(\) \}/);
  assert.match(read('js/game.js'), /this\.s\.runStartedAt = Date\.now\(\);/);
});
