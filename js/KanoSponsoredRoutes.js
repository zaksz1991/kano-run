/**
 * Sponsored route challenges.
 *
 * Three timed challenges on real Kano routes, each backed by a made-up local business (none of these brands exist; no real company,
 * and no real money anywhere: rewards are in-game naira only). Finishing one pays its reward into the run, like a mission level,
 * and puts the run on that challenge's board. This file is the rules and the saved scores. The start-screen card and the in-run
 * badge are in KanoSponsoredRoutesUi.js, which loads only when a player opens CHALLENGES.
 */
export const SPONSORED_ROUTES = Object.freeze([
  { id: 'zoo-road', title: 'Zoo Road Challenge', routeId: 'route-7', route: 'Zoo Road', sponsor: 'Tsafta Sachet Water', unlockLevel: 3,
    goal: { stat: 'drops', target: 6 }, seconds: 300, reward: 3500,
    blurb: 'Tsafta Sachet Water wants six passengers dropped safely along Zoo Road before the clock runs out.' },
  { id: 'sabon-gari', title: 'Sabon Gari Challenge', routeId: 'route-1', route: 'Sabon Gari', sponsor: 'Dadi Drinks', unlockLevel: 5,
    goal: { stat: 'fares', target: 4000 }, seconds: 360, reward: 4500,
    blurb: 'Dadi Drinks will pay a bonus if you earn ₦4,000 in fares around Sabon Gari in six minutes.' },
  { id: 'market-rush', title: 'Kano Market Rush', routeId: 'route-2', route: 'Kurmi Market', sponsor: 'Kasuwa Fresh Foods', unlockLevel: 7,
    goal: { stat: 'boards', target: 8 }, seconds: 300, reward: 3000,
    blurb: 'Kasuwa Fresh Foods wants shoppers moving: board eight passengers at Kurmi Market in five minutes.' },
]);

export const SPONSORED_IDS = SPONSORED_ROUTES.map((r) => r.id);
const STORE_KEY = 'kano-run-sponsored-v1';
const BOARD_SIZE = 5;
const STAT_WORDS = { drops: 'Drop', boards: 'Board', fares: 'Earn' };

export const sponsoredRoute = (id) => SPONSORED_ROUTES.find((r) => r.id === id) || null;
export const sponsoredUnlocked = (def, level) => Math.floor(Number(level) || 1) >= def.unlockLevel;
export const naira = (n) => `₦${Math.round(Number(n) || 0).toLocaleString('en-US')}`;

export function describeGoal(def) {
  const { stat, target } = def.goal;
  if (stat === 'fares') return `Earn ${naira(target)} in fares`;
  return `${STAT_WORDS[stat] || 'Do'} ${target} passenger${target === 1 ? '' : 's'}`;
}
export function formatClock(seconds) {
  const s = Math.max(0, Math.ceil(Number(seconds) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ---- one attempt ----------------------------------------------------------------------------------------------------------
export function newSponsoredRun(def, elapsedNow = 0) {
  return { id: def.id, startedAt: Number(elapsedNow) || 0, progress: 0, done: false, failed: false, doneAt: 0 };
}
export function secondsLeft(run, def, elapsedNow) {
  return Math.max(0, def.seconds - ((Number(elapsedNow) || 0) - run.startedAt));
}
/** Marks the attempt failed when the clock has run out. Returns true only the moment it fails. */
export function expireRun(run, def, elapsedNow) {
  if (run.done || run.failed || secondsLeft(run, def, elapsedNow) > 0) return false;
  run.failed = true;
  return true;
}
/** Adds progress for a game event. Returns 'done' the moment the goal is met, 'progress' when it counted, else 'ignored'. */
export function addProgress(run, def, key, amount) {
  if (run.done || run.failed || key !== def.goal.stat) return 'ignored';
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return 'ignored';
  run.progress += n;
  if (run.progress >= def.goal.target) { run.progress = def.goal.target; run.done = true; return 'done'; }
  return 'progress';
}

// ---- saved scores (this device) -------------------------------------------------------------------------------------------
export function emptyState() { return { boards: {}, completions: {} }; }
export function cleanState(raw) {
  const out = emptyState();
  if (!raw || typeof raw !== 'object') return out;
  for (const id of SPONSORED_IDS) {
    const rows = Array.isArray(raw.boards?.[id]) ? raw.boards[id] : [];
    out.boards[id] = rows
      .filter((r) => r && Number.isFinite(r.score) && r.score >= 0)
      .map((r) => ({ score: Math.floor(r.score), seconds: Math.max(0, Math.round(Number(r.seconds) || 0)), at: Number(r.at) || 0 }))
      .sort((a, b) => b.score - a.score).slice(0, BOARD_SIZE);
    const c = Math.floor(Number(raw.completions?.[id]) || 0);
    if (c > 0) out.completions[id] = c;
  }
  return out;
}
/** Returns a new state with this finished attempt on the board (top five by score). */
export function recordCompletion(state, id, entry) {
  const next = cleanState(state);
  if (!SPONSORED_IDS.includes(id)) return next;
  next.boards[id] = cleanState({ boards: { [id]: [...(next.boards[id] || []), entry] } }).boards[id];
  next.completions[id] = (next.completions[id] || 0) + 1;
  return next;
}
export function readState() {
  try { return cleanState(JSON.parse(globalThis.localStorage?.getItem(STORE_KEY) || 'null')); } catch { return emptyState(); }
}
export function writeState(state) {
  try { globalThis.localStorage?.setItem(STORE_KEY, JSON.stringify(cleanState(state))); return true; } catch { return false; }
}

// ---- glue called by game.js -----------------------------------------------------------------------------------------------
/** Begins an attempt on the running game. */
export function sponsoredStart(game, id) {
  const def = sponsoredRoute(id);
  if (!def || !game?.s) return null;
  game.s.sponsored = newSponsoredRun(def, game.s.elapsed);
  try { game.ui?.toast?.(`🏁 ${def.title} · ${describeGoal(def)} in ${formatClock(def.seconds)} · sponsored by ${def.sponsor}`); } catch { /* optional */ }
  return game.s.sponsored;
}

/** Called for every daily-stat event (drops, boards, fares). Never throws into the game. */
export function sponsoredAdd(game, key, amount) {
  try {
    const s = game?.s;
    const run = s?.sponsored;
    if (!run || run.done || run.failed) return;
    const def = sponsoredRoute(run.id);
    if (!def) return;
    if (expireRun(run, def, s.elapsed)) { game.ui?.toast?.(`⏱ ${def.title}: time is up. Try again from CHALLENGES.`); return; }
    if (addProgress(run, def, key, amount) !== 'done') return;
    run.doneAt = Number(s.elapsed) || 0;
    s.fares = (Number(s.fares) || 0) + def.reward;
    s.score = (Number(s.score) || 0) + def.reward;
    game.ui?.toast?.(`🏁 ${def.title} complete! +${naira(def.reward)} from ${def.sponsor}`);
  } catch { /* a challenge must never stop the run */ }
}

/** Called when a run ends for good. Puts a finished attempt on this device's board and returns its id ('' if not finished). */
export function sponsoredFinish(game) {
  try {
    const s = game?.s;
    const run = s?.sponsored;
    if (!run) return '';
    if (!run.done) { run.failed = true; return ''; }
    const entry = { score: Math.floor(Number(s.score) || 0), seconds: Math.round(run.doneAt - run.startedAt), at: Date.now() };
    writeState(recordCompletion(readState(), run.id, entry));
    return run.id;
  } catch { return ''; }
}
