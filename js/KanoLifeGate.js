/**
 * MY LIFE opens at mission level 5.
 *
 * New drivers start with the keke, the road and the passengers. Life & Career, People & Relationships and the rest of the life
 * screens open once the driver has finished mission level 4 (so they are on level 5). A player who already had runs on the
 * saved game when this was added keeps everything open, once, so nobody loses a menu they were using.
 *
 * Settings live inside the Life & Career screen, so that screen still opens while locked, showing Settings only.
 * Nothing here stops the background life systems: they keep loading and running exactly as before. Only the doors are locked.
 */
import { save, persist } from './storage.js';
import { LIFE_UNLOCK_LEVEL, MISSION_UNLOCKS, PAINTS, DRIVERS } from './config.js';

export { LIFE_UNLOCK_LEVEL };
const GATE_VERSION = 1;
const GATED_BUTTONS = ['kano-social-drama-btn', 'kds-social-menu-btn', 'klc-open-social-from-career'];

export function missionLevelOf(s = save) {
  return Math.max(1, Math.min(20, Math.floor(Number(s?.driveMissionLevel) || 1)));
}

/** { unlocked, level, need, left, grandfathered } for a save-like object. Pure, so it can be tested. */
export function lifeStatus(s = save) {
  const level = missionLevelOf(s);
  const grandfathered = s?.lifeUnlocked === true;
  const unlocked = grandfathered || level >= LIFE_UNLOCK_LEVEL;
  return { unlocked, level, need: LIFE_UNLOCK_LEVEL, left: Math.max(0, LIFE_UNLOCK_LEVEL - level), grandfathered };
}

/** True when the save already holds a played game (a run was banked or money was earned). */
export function hasPlayedBefore(s) {
  if (!s) return false;
  if (Array.isArray(s.lastRuns) && s.lastRuns.length > 0) return true;
  if (Number(s.banking?.totalEarned) > 0) return true;
  if (Number(s.driveMissionLevel) > 1) return true;
  return false;
}

/**
 * One-time migration. A save with no gate version that already has play on it is an existing player: it is opened for good.
 * A brand-new save is only stamped with the version, so the lock applies to it. Returns true when it changed the save.
 */
export function migrateLifeGate(s = save) {
  if (!s || s.lifeGateVersion === GATE_VERSION) return false;
  if (hasPlayedBefore(s)) s.lifeUnlocked = true;
  s.lifeGateVersion = GATE_VERSION;
  return true;
}

/** What to say when finishing a mission level opens MY LIFE. */
export function lifeUnlockedByLevel(prevLevel, nextLevel) {
  return Number(prevLevel) < LIFE_UNLOCK_LEVEL && Number(nextLevel) >= LIFE_UNLOCK_LEVEL;
}
export const LIFE_UNLOCK_NAME = 'MY LIFE (Life & Career, People)';

/** The next thing a finished mission level will open after `level`: { level, name } or null. Counts MY LIFE while it is still locked. */
export function nextUnlock(level, s = save) {
  const have = Math.floor(Number(level) || 1);
  const items = MISSION_UNLOCKS.map((u) => ({
    level: u.level,
    name: u.kind === 'paint' ? `${PAINTS.find((p) => p.id === u.id)?.name || u.id} paint` : `${DRIVERS.find((d) => d.id === u.id)?.name || u.id} (driver)`,
  }));
  if (!lifeStatus(s).unlocked) items.push({ level: LIFE_UNLOCK_LEVEL, name: 'MY LIFE' });
  return items.filter((i) => i.level > have).sort((a, b) => a.level - b.level)[0] || null;
}

export function lockCardText(st) {
  const levels = st.left === 1 ? '1 more mission level' : `${st.left} more mission levels`;
  return {
    title: `MY LIFE OPENS AT MISSION LEVEL ${st.need}`,
    body: `You are on level ${st.level}. Finish ${levels} to open Life & Career, People & Relationships, family, jobs and skills. Settings are always open.`,
    pct: Math.max(0, Math.min(100, Math.round(((st.level - 1) / (st.need - 1)) * 100))),
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
const CSS = `
html[data-life-locked] #start-screen #life-career-btn,html[data-life-locked] #start-screen #kano-social-drama-btn,
html[data-life-locked] #menu-screen #kds-social-menu-btn,html[data-life-locked] body #kds-social-menu-btn{display:none!important}
#kano-life-lock{display:none;margin:6px 0 12px;padding:14px;border-radius:14px;border:1px solid rgba(245,197,66,.45);background:linear-gradient(160deg,rgba(20,32,44,.92),rgba(12,20,28,.92));color:#f3efe2;font:600 13px/1.45 system-ui,sans-serif}
html[data-life-locked] #kano-life-lock{display:block}
#kano-life-lock b{display:block;font:900 13px/1.3 system-ui,sans-serif;letter-spacing:.06em;color:#f5c542;margin-bottom:6px}
#kano-life-lock .kll-bar{height:8px;border-radius:6px;background:rgba(255,255,255,.14);overflow:hidden;margin:10px 0 12px}
#kano-life-lock .kll-bar i{display:block;height:100%;background:linear-gradient(90deg,#188b62,#f5c542)}
#kano-life-lock button{width:100%;min-height:48px;border-radius:12px;border:1px solid rgba(255,255,255,.28);background:rgba(255,255,255,.08);color:#fff;font:800 14px system-ui,sans-serif;letter-spacing:.06em}
#kano-life-career-screen.klc-locked .klc-hub-intro,#kano-life-career-screen.klc-locked .klc-hub-overview,
#kano-life-career-screen.klc-locked #klc-sim-status-card,#kano-life-career-screen.klc-locked .klc-hub-grid>:not(#klc-hub-settings),
#kano-life-career-screen.klc-locked .klc-panel>:not(.close-x):not(.eyebrow):not(#klc-hub-title):not(.klc-hub-grid){display:none!important}
#kano-life-career-screen.klc-locked .klc-hub-grid{grid-template-columns:1fr!important}
#klc-hub-settings .klc-hub-note{display:none!important}
`;

function ensureCss() {
  if (typeof document === 'undefined' || document.getElementById('kano-life-gate-css')) return;
  const style = document.createElement('style');
  style.id = 'kano-life-gate-css';
  style.textContent = CSS;
  document.head.appendChild(style);
}

function openSettings() {
  const open = () => document.getElementById('life-career-btn')?.click() || document.getElementById('life-career-menu-btn')?.click();
  const hub = () => document.getElementById('kano-life-career-screen');
  const installed = () => window.__KANO_LIFE_CAREER_HUB_INSTALLED__;
  if (installed()) { open(); return; }
  // The Life & Career screen holds Settings. If it has not arrived yet (the street is still loading), fetch it now.
  import('./KanoLifeCareerSettingsHub.js').then(() => { if (hub()) setTimeout(open, 0); }).catch(() => {});
}

/** Writes text only when it changed. The page is watched for changes, so a write that changes nothing would loop forever. */
function setText(el, text) { if (el && el.textContent !== text) el.textContent = text; }

function ensureLockCard(st) {
  const card = document.getElementById('kano-life-lock') || (() => {
    const host = document.querySelector('#start-screen .start-card');
    if (!host) return null;
    const el = document.createElement('section');
    el.id = 'kano-life-lock';
    el.setAttribute('data-kp', 'career');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = '<b></b><p style="margin:0"></p><div class="kll-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i></i></div><button type="button" id="kano-life-settings-btn">⚙ SETTINGS</button>';
    el.querySelector('button').addEventListener('click', openSettings);
    host.insertBefore(el, host.querySelector('.start-meta') || host.firstChild);
    return el;
  })();
  if (!card) return;
  const t = lockCardText(st);
  setText(card.querySelector('b'), `🔒 ${t.title}`);
  setText(card.querySelector('p'), t.body);
  const bar = card.querySelector('.kll-bar');
  if (bar.getAttribute('aria-valuenow') !== String(t.pct)) {
    bar.setAttribute('aria-valuenow', String(t.pct));
    bar.querySelector('i').style.width = `${t.pct}%`;
  }
}

/** Re-applies the lock to the page. Safe to call as often as needed. */
export function applyLifeGate() {
  if (typeof document === 'undefined') return;
  ensureCss();
  const st = lifeStatus();
  const root = document.documentElement;
  if (st.unlocked) root.removeAttribute('data-life-locked'); else root.setAttribute('data-life-locked', '1');
  if (!st.unlocked) ensureLockCard(st); else document.getElementById('kano-life-lock')?.remove();
  const screen = document.getElementById('kano-life-career-screen');
  screen?.classList.toggle('klc-locked', !st.unlocked);
  const title = document.getElementById('klc-hub-title');
  if (title) {
    if (!st.unlocked) { if (!title.dataset.kllOriginal) title.dataset.kllOriginal = title.textContent; setText(title, 'Settings'); }
    else if (title.dataset.kllOriginal) { setText(title, title.dataset.kllOriginal); delete title.dataset.kllOriginal; }
  }
  const menuBtn = document.getElementById('life-career-menu-btn');
  if (menuBtn) {
    if (!st.unlocked) { if (!menuBtn.dataset.kllLabel) menuBtn.dataset.kllLabel = menuBtn.textContent; setText(menuBtn, '⚙ SETTINGS'); }
    else if (menuBtn.dataset.kllLabel) { setText(menuBtn, menuBtn.dataset.kllLabel); delete menuBtn.dataset.kllLabel; }
  }
}
// The menu button is not hidden while locked: it is the way to Settings, so it must stay visible.
const MENU_KEEP_CSS = 'html[data-life-locked] #life-career-menu-btn{display:inline-flex!important}';

// The panel-only life screens (skills, family planning, negotiations, social network) are listed in index.html with data-click="life".
// They are not part of the background simulation: nothing else imports them. They load the first time an unlocked player opens MY LIFE
// or People, so a locked player, or one who never opens those screens, never downloads them.
let panelsLoading = null;
export function loadLifePanels() {
  if (panelsLoading || typeof document === 'undefined') return panelsLoading;
  const tpl = document.getElementById('kano-deferred-modules');
  const tags = tpl?.content ? [...tpl.content.querySelectorAll('script[data-click="life"][src]')] : [];
  panelsLoading = Promise.all(tags.map((tag) => new Promise((done) => {
    const script = document.createElement('script');
    script.type = 'module';
    script.src = tag.getAttribute('src');
    script.onload = script.onerror = () => done();
    document.head.appendChild(script);
  })));
  return panelsLoading;
}
const LIFE_TRIGGERS = ['#life-career-btn', '#life-career-menu-btn', '#kano-social-drama-btn', '#kds-social-menu-btn', '#klc-open-social-from-career',
  '#kano-start-tabs button[data-page="career"]'].join(',');

function guardClicks(event) {
  if (lifeStatus().unlocked) {
    if (event.target?.closest?.(LIFE_TRIGGERS)) void loadLifePanels();
    return;
  }
  const hit = event.target?.closest?.(GATED_BUTTONS.map((id) => `#${id}`).join(','));
  if (!hit) return;
  event.stopImmediatePropagation();
  event.preventDefault();
  try { window.__KANO_ACTIVE_UI__?.toast?.(`🔒 MY LIFE opens at mission level ${LIFE_UNLOCK_LEVEL}.`); } catch { /* optional */ }
}

let installed = false;
export function installLifeGate() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  try { if (migrateLifeGate(save)) persist(); } catch { /* storage may be unavailable */ }
  const style = () => { ensureCss(); const s = document.getElementById('kano-life-gate-css'); if (s && !s.textContent.includes('life-career-menu-btn{display:inline')) s.textContent += MENU_KEEP_CSS; };
  style();
  document.addEventListener('click', guardClicks, true);
  const run = () => { try { applyLifeGate(); } catch { /* cosmetic */ } };
  run();
  // Other modules add their buttons and panels after start-up; re-apply when the start card or the menus change.
  // A timer, not a microtask: even if something keeps changing the page, the browser still gets to draw and respond between runs.
  let queued = false;
  const again = () => { if (queued) return; queued = true; setTimeout(() => { queued = false; run(); }, 80); };
  if (typeof MutationObserver !== 'undefined') {
    for (const id of ['start-screen', 'menu-screen', 'kano-life-career-screen']) {
      const node = document.getElementById(id);
      if (node) new MutationObserver(again).observe(node, { childList: true, subtree: true });
    }
  }
  window.addEventListener('kano:mission-level-changed', run);
  window.kanoLifeGate = { status: () => lifeStatus(), apply: run };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installLifeGate, { once: true });
  else installLifeGate();
}
