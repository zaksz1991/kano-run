/**
 * Progression runtime (Phase 7): applies the rules in KanoProgression.mjs to the save and the game.
 *
 *  - Driver-level rewards (money, streak savers, paints, keke classes) are paid as soon as the level is reached.
 *  - Weekly challenges count what the daily missions count (`Game.dailyAdd` calls `window.kanoProgression.add`),
 *    plus five-star ratings and tips from the ride economy.
 *  - Achievements and the first-session goals are checked after rides, days, claims and level-ups.
 *  - A "!" on the MISSIONS tab shows when something is ready to claim.
 *
 * Loaded after the keke has arrived. The game plays the same without it.
 */
import { save, persist, getDailyMissions, dailyLoginStatus } from './storage.js';
import { PAINTS, DAILY_MISSION_POOL } from './config.js';
import * as P from './KanoProgression.mjs';

export function today(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const f = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${f.year}-${f.month}-${f.day}`;
}

const toast = (text) => { try { window.kanoGame?.ui?.toast?.(text); } catch { /* cosmetic */ } };
const paintName = (id) => PAINTS.find((p) => p.id === id)?.name || id;

let lastChanged = 0;
function changed(force = false) {
  const now = Date.now();
  if (!force && now - lastChanged < 1500) return;
  lastChanged = now;
  try { window.dispatchEvent(new CustomEvent('kano:progress-changed')); } catch { /* cosmetic */ }
  updateBadge();
}

let saveTimer = 0;
function persistSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { persist(); } catch { /* storage may be unavailable */ } }, 2000);
}

export function addXp(amount) {
  const n = Math.floor(Number(amount) || 0);
  if (n <= 0) return;
  const career = save.careerProgression || (save.careerProgression = { totalXP: 0, level: 1 });
  career.totalXP = Math.max(0, (Number(career.totalXP) || 0) + n);
}

/** Pay a reward { money, xp, saver, paints[], classes[] }. Returns what was really new. */
export function grant(reward) {
  const prog = P.ensureProgression(save);
  if (reward.money) save.money = Math.max(0, Math.floor(Number(save.money) || 0)) + Math.floor(reward.money);
  if (reward.xp) addXp(reward.xp);
  if (reward.saver) prog.savers = Math.min(P.MAX_SAVERS, prog.savers + reward.saver);
  const paints = [];
  for (const id of reward.paints || []) {
    if (PAINTS.some((p) => p.id === id) && !save.unlockedPaints.includes(id)) { save.unlockedPaints.push(id); paints.push(id); }
  }
  const classes = [];
  for (const id of reward.classes || []) {
    if (!prog.classes.includes(id)) { prog.classes.push(id); classes.push(id); }
  }
  try { window.kanoGame?.ui?.refreshWallet?.(); } catch { /* cosmetic */ }
  return { paints, classes };
}

function describe(reward, got) {
  const bits = [];
  if (reward.money) bits.push(P.naira(reward.money));
  if (reward.xp) bits.push(`${reward.xp} XP`);
  if (reward.saver) bits.push(`${reward.saver} streak saver${reward.saver > 1 ? 's' : ''}`);
  for (const id of got.paints) bits.push(`new paint ${paintName(id)}`);
  for (const id of got.classes) bits.push(`new keke ${P.classById(id).name}`);
  return bits.join(' · ');
}

// ---------------------------------------------------------------------------------------------------------------

export function checkLevel() {
  const prog = P.ensureProgression(save);
  const level = P.levelFromXp(save.careerProgression?.totalXP).level;
  if (level <= prog.levelSeen) return false;
  const sum = P.sumRewards(P.levelRewardsBetween(prog.levelSeen, level));
  const got = grant(sum);
  const from = prog.levelSeen;
  prog.levelSeen = level;
  persist();
  toast(`LEVEL ${level}${level - from > 1 ? ` (from ${from})` : ''} · ${P.titleForLevel(level)} · ${describe(sum, got)}`);
  changed(true);
  return true;
}

export function checkAchievements() {
  const fresh = P.newAchievements(save);
  if (!fresh.length) return false;
  const list = Array.isArray(save.achievements) ? save.achievements : (save.achievements = []);
  for (const a of fresh) {
    list.push(a.id);
    grant({ money: a.reward.money, xp: a.reward.xp });
  }
  persist();
  const first = fresh[0];
  toast(`Achievement: ${first.name} · +${P.naira(first.reward.money)} · +${first.reward.xp} XP${fresh.length > 1 ? ` · and ${fresh.length - 1} more` : ''}`);
  changed(true);
  return true;
}

export function checkStarter() {
  const prog = P.ensureProgression(save);
  if (prog.starterClaimed) return false;
  const view = P.starterView(P.statsFromSave(save));
  if (!view.complete) return false;
  prog.starterClaimed = true;
  grant({ ...P.STARTER_REWARD });
  persist();
  toast(`Getting started done! +${P.naira(P.STARTER_REWARD.money)} · ${P.STARTER_REWARD.xp} XP · 1 streak saver. Come back tomorrow for your next daily reward.`);
  changed(true);
  return true;
}

export function checkAll() {
  try {
    for (let i = 0; i < 3 && checkLevel(); i += 1) { /* a level reward can carry XP into the next level */ }
    checkAchievements();
    checkStarter();
  } catch (error) { console.warn('[Kano Run] progression check', error); }
}

// ---------------------------------------------------------------------------------------------------------------
// Weekly challenges
// ---------------------------------------------------------------------------------------------------------------

export function add(key, amount) {
  try {
    const prog = P.ensureProgression(save);
    const day = today();
    const finished = [...P.markDay(prog, day), ...P.addWeekly(prog, key, amount, day)];
    for (const id of finished) toast(`Weekly challenge done: ${P.weeklyById(id).title}. Claim it on MISSIONS.`);
    persistSoon();
    changed(finished.length > 0);
  } catch (error) { console.warn('[Kano Run] weekly progress', error); }
}

export function claimWeekly(id) {
  const prog = P.ensureProgression(save);
  const reward = P.claimWeekly(prog, id, today());
  if (!reward) return null;
  const got = grant(reward);
  persist();
  toast(`Weekly challenge claimed · ${describe(reward, got)}`);
  changed(true);
  checkAll();
  return reward;
}

export function claimWeeklyBonus() {
  const prog = P.ensureProgression(save);
  const reward = P.claimWeeklyBonus(prog, today());
  if (!reward) return null;
  const got = grant(reward);
  persist();
  toast(`All three weekly challenges done! ${describe(reward, got)}`);
  changed(true);
  checkAll();
  return reward;
}

// ---------------------------------------------------------------------------------------------------------------
// Keke class
// ---------------------------------------------------------------------------------------------------------------

export function setClass(id) {
  const prog = P.ensureProgression(save);
  if (!prog.classes.includes(id)) return false;
  prog.classId = id;
  persist();
  toast(`${P.classById(id).name} chosen. It takes effect on your next run.`);
  changed(true);
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// The "!" on the MISSIONS tab
// ---------------------------------------------------------------------------------------------------------------

export function readyCount() {
  let n = 0;
  try {
    const prog = P.ensureProgression(save);
    const view = P.weeklyView(prog, today());
    n += view.items.filter((i) => i.done && !i.claimed).length + (view.bonus.ready ? 1 : 0);
    n += getDailyMissions(DAILY_MISSION_POOL).filter((m) => m.claimable).length;
    if (!dailyLoginStatus().claimed) n += 1;
  } catch { /* the badge is cosmetic */ }
  return n;
}

function updateBadge() {
  const tab = document.querySelector('#kano-start-tabs button[data-page="missions"]');
  if (!tab) return;
  if (!document.getElementById('kano-progress-badge-css')) {
    const style = document.createElement('style');
    style.id = 'kano-progress-badge-css';
    style.textContent = '#kano-start-tabs button{position:relative}#kano-start-tabs .kano-badge{position:absolute;top:2px;right:calc(50% - 22px);min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:#ff5a3c;color:#fff;font:900 10px/16px system-ui,sans-serif;text-align:center}';
    document.head.append(style);
  }
  const n = readyCount();
  let badge = tab.querySelector('.kano-badge');
  if (!n) { badge?.remove(); return; }
  if (!badge) { badge = document.createElement('i'); badge.className = 'kano-badge'; badge.setAttribute('aria-hidden', 'true'); tab.append(badge); }
  if (badge.textContent !== String(n)) badge.textContent = String(n);
  tab.setAttribute('aria-label', `MISSIONS, ${n} ready to claim`);
}

// ---------------------------------------------------------------------------------------------------------------

if (!window.kanoProgression) {
  window.kanoProgression = { add, checkAll, claimWeekly, claimWeeklyBonus, setClass, grant, addXp, readyCount, today };

  window.addEventListener('kano:ride-settled', (event) => {
    const d = event.detail || {};
    if (d.stars === 5) add('fiveStar', 1);
    if (d.tip > 0) add('tips', d.tip);
    const xp = P.xpForRide(d.stars);
    if (xp) addXp(xp);
    setTimeout(checkAll, 900);
  });
  window.addEventListener('kano:day-closed', () => setTimeout(checkAll, 500));
  window.addEventListener('kano:daily-claimed', () => { setTimeout(checkAll, 300); changed(true); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { try { persist(); } catch { /* ignore */ } } });

  setTimeout(() => { checkAll(); changed(true); }, 2500);
  setInterval(() => { if (!document.hidden) { checkAll(); updateBadge(); } }, 3000);
}
