/**
 * Sponsored routes: the card on the CHALLENGES page, the badge while driving, and the boards.
 * Loaded only when a player opens CHALLENGES (see KanoStartPages.js). The rules and saved scores are in KanoSponsoredRoutes.js.
 * All text is written with textContent, never as HTML, because board names come from other players.
 */
import { save, persist } from './storage.js';
import {
  SPONSORED_ROUTES, sponsoredUnlocked, describeGoal, formatClock, naira, readState, secondsLeft, sponsoredStart, sponsoredRoute, expireRun,
  sponsoredAdd, sponsoredFinish,
} from './KanoSponsoredRoutes.js';

const CSS = `
#kano-sponsored-card{margin:8px 0 14px;padding:12px;border-radius:14px;border:1px solid rgba(245,197,66,.4);background:rgba(10,18,26,.88);color:#f3efe2;font:600 12.5px/1.45 system-ui,sans-serif}
#kano-sponsored-card h3{margin:0 0 4px;font:900 13px system-ui,sans-serif;letter-spacing:.08em;color:#f5c542}
#kano-sponsored-card .ksr-sub{margin:0 0 10px;opacity:.8}
#kano-sponsored-card .ksr-row{padding:10px 0;border-top:1px solid rgba(255,255,255,.12)}
#kano-sponsored-card .ksr-row b{display:block;font:800 14px system-ui,sans-serif}
#kano-sponsored-card .ksr-row small{display:block;opacity:.75;margin-bottom:3px}
#kano-sponsored-card .ksr-line{display:block;margin:2px 0}
#kano-sponsored-card .ksr-lock{display:block;margin-top:6px;color:#f5c542;font-weight:800}
#kano-sponsored-card .ksr-actions{display:flex;gap:8px;margin-top:8px}
#kano-sponsored-card button{min-height:44px;border-radius:11px;border:1px solid rgba(255,255,255,.28);background:rgba(255,255,255,.08);color:#fff;font:800 13px system-ui,sans-serif;letter-spacing:.05em;padding:0 14px}
#kano-sponsored-card button.ksr-go{flex:1;background:linear-gradient(180deg,#f5c542,#d99a00);color:#1a1405;border-color:#f5c542}
#kano-sponsored-card .ksr-board{margin-top:8px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.06)}
#kano-sponsored-card .ksr-board p{margin:0 0 4px;font-weight:800;opacity:.9}
#kano-sponsored-card .ksr-board ol{margin:0 0 6px;padding-left:20px}
#kano-sponsored{position:fixed;left:8px;z-index:44;max-width:min(60vw,250px);padding:6px 10px;border-radius:12px;font:800 11.5px/1.3 system-ui,sans-serif;color:#fff;background:rgba(18,30,44,.9);border:1px solid #f5c542;pointer-events:none;display:none}
#kano-sponsored small{display:block;font-weight:600;opacity:.8;font-size:10.5px}
#kano-sponsored[data-state="done"]{border-color:#3ddc97}#kano-sponsored[data-state="failed"]{border-color:#ff6b5b}
`;
function css() {
  if (document.getElementById('ksr-css')) return;
  const s = document.createElement('style'); s.id = 'ksr-css'; s.textContent = CSS; document.head.appendChild(s);
}
const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v); }
  for (const kid of kids) if (kid) e.append(kid);
  return e;
};
const level = () => Math.max(1, Math.floor(Number(save.driveMissionLevel) || 1));

// ---- sending a finished challenge to its board ---------------------------------------------------------------------------------
// The older global-leaderboard script (GlobalLeaderboardBridge.js) is not loaded by index.html, so a finished challenge sends its own
// score. A failed send is kept and retried; a refused one (bad score, 4xx) is dropped. Nothing here can stop or slow the run.
const QUEUE_KEY = 'kano-run-challenge-queue-v1';
const SESSION_KEY = 'kano-run-challenge-session-v1';
const uuid = () => (globalThis.crypto?.randomUUID?.() || `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-0000000000`.slice(0, 36));
function lsGet(key, fallback) { try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v ?? fallback; } catch { return fallback; } }
function lsSet(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } }
function sessionId() {
  let id = lsGet(SESSION_KEY, '');
  if (typeof id !== 'string' || !/^[a-f0-9-]{16,64}$/i.test(id)) { id = uuid(); lsSet(SESSION_KEY, id); }
  return id;
}
function playerName() {
  let name = '';
  try { name = String(localStorage.getItem('kano.player.handle') || ''); } catch { /* optional */ }
  name = name.replace(/[^\p{L}\p{N} _.'-]/gu, '').trim().slice(0, 24);
  return name || `Kano Driver ${sessionId().slice(0, 4).toUpperCase()}`;
}
export function buildSubmission(game, id) {
  const s = game.s || {};
  return {
    sessionId: sessionId(), runId: uuid(), displayName: playerName(),
    score: Math.floor(Number(s.score) || 0), distance: Number((Number(s.distance) || 0).toFixed(2)),
    seconds: Math.round(Number(s.elapsed) || 0), driver: String(game.driver?.name || 'RuffNeck').slice(0, 24),
    mode: 'career', tribe: ['hausa', 'yoruba', 'igbo'].includes(s.dialect) ? s.dialect : 'hausa',
    challenge: id, submittedAt: Date.now(),
  };
}
let flushing = false;
export async function flushSubmissions() {
  if (flushing || !globalThis.fetch || globalThis.navigator?.onLine === false) return;
  flushing = true;
  try {
    let queue = lsGet(QUEUE_KEY, []);
    while (Array.isArray(queue) && queue.length) {
      let res;
      try {
        res = await fetch('/api/leaderboard', { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify(queue[0]), signal: AbortSignal.timeout(8000) });
      } catch { break; }                                        // offline or slow: keep it for the next try
      const retry = res.status === 429 || res.status >= 500;      // busy or not configured yet: keep it
      if (retry) break;
      const sent = queue[0];
      queue = queue.slice(1); lsSet(QUEUE_KEY, queue);            // accepted, or refused for good
      if (sent?.challenge) globalCache.delete(sent.challenge);
    }
  } finally { flushing = false; }
}
function submitFinished(game, id) {
  if (!id) return id;
  const queue = lsGet(QUEUE_KEY, []);
  lsSet(QUEUE_KEY, [...(Array.isArray(queue) ? queue : []), buildSubmission(game, id)].slice(-10));
  globalCache.clear();
  void flushSubmissions();
  return id;
}

// ---- start a challenge --------------------------------------------------------------------------------------------------------
export function startChallenge(id) {
  const def = sponsoredRoute(id);
  if (!def || !sponsoredUnlocked(def, level())) return false;
  const select = document.getElementById('route-select');
  if (select) { select.value = def.routeId; select.dispatchEvent(new Event('change', { bubbles: true })); }
  save.routeId = def.routeId;
  try { persist(); } catch { /* optional */ }
  window.kanoSponsoredArmed = { id, at: Date.now() };
  document.getElementById('start-btn')?.click();
  return true;
}

// ---- boards -------------------------------------------------------------------------------------------------------------------
const globalCache = new Map(); // id -> { at, rows | null }
async function loadGlobal(id) {
  const hit = globalCache.get(id);
  if (hit && Date.now() - hit.at < 60000) return hit.rows;
  let rows = null;
  try {
    const r = await fetch(`/api/leaderboard?board=challenge:${encodeURIComponent(id)}&limit=5`, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
    const body = await r.json();
    if (r.ok && body?.ok && Array.isArray(body.rows)) rows = body.rows;
  } catch { /* offline: the phone's own board still shows */ }
  globalCache.set(id, { at: Date.now(), rows });
  return rows;
}
function fillBoard(box, def, state) {
  box.replaceChildren();
  const mine = state.boards[def.id] || [];
  box.append(el('p', { text: 'On this phone' }));
  if (mine.length) {
    const ol = el('ol');
    for (const r of mine) ol.append(el('li', { text: `${naira(r.score)} · finished in ${formatClock(r.seconds)}` }));
    box.append(ol);
  } else box.append(el('span', { class: 'ksr-line', text: 'No finished attempt yet.' }));
  box.append(el('p', { text: 'Everyone' }));
  const slot = el('span', { class: 'ksr-line', text: 'Loading…' });
  box.append(slot);
  loadGlobal(def.id).then((rows) => {
    if (!slot.isConnected) return;
    if (!rows) { slot.textContent = 'Not available right now. Your own scores are saved on this phone.'; return; }
    if (!rows.length) { slot.textContent = 'No one has finished this yet. Be the first.'; return; }
    const ol = el('ol');
    for (const r of rows) ol.append(el('li', { text: `${String(r.name || 'Kano Driver').slice(0, 24)} · ${naira(r.score)}` }));
    slot.replaceWith(ol);
  });
}

// ---- the card -----------------------------------------------------------------------------------------------------------------
function render(card) {
  const state = readState();
  const lvl = level();
  card.replaceChildren(
    el('h3', { text: 'SPONSORED ROUTES' }),
    el('p', { class: 'ksr-sub', text: 'Real Kano roads, made-up local sponsors. Rewards are in-game naira.' }),
  );
  for (const def of SPONSORED_ROUTES) {
    const open = sponsoredUnlocked(def, lvl);
    const best = (state.boards[def.id] || [])[0];
    const row = el('div', { class: 'ksr-row', 'data-id': def.id },
      el('b', { text: def.title }),
      el('small', { text: `${def.route} · sponsored by ${def.sponsor}` }),
      el('span', { class: 'ksr-line', text: `${describeGoal(def)} in ${formatClock(def.seconds)} · pays ${naira(def.reward)}` }),
      el('span', { class: 'ksr-line', text: def.blurb }),
      best ? el('span', { class: 'ksr-line', text: `Your best: ${naira(best.score)} in ${formatClock(best.seconds)} · finished ${state.completions[def.id] || 1} time${(state.completions[def.id] || 1) === 1 ? '' : 's'}` }) : null,
    );
    const actions = el('div', { class: 'ksr-actions' });
    if (open) {
      const go = el('button', { class: 'ksr-go', type: 'button', text: 'START CHALLENGE' });
      go.addEventListener('click', () => startChallenge(def.id));
      actions.append(go);
    } else {
      row.append(el('span', { class: 'ksr-lock', text: `🔒 Opens at mission level ${def.unlockLevel} · you are on level ${lvl}` }));
    }
    const boardBtn = el('button', { type: 'button', text: 'BOARD' });
    const box = el('div', { class: 'ksr-board' });
    box.hidden = true;
    boardBtn.addEventListener('click', () => { box.hidden = !box.hidden; if (!box.hidden) fillBoard(box, def, readState()); });
    actions.append(boardBtn);
    row.append(actions, box);
    card.append(row);
  }
}

function ensureCard() {
  const host = document.querySelector('#start-screen .start-card');
  if (!host) return;
  let card = document.getElementById('kano-sponsored-card');
  if (!card) {
    card = el('section', { id: 'kano-sponsored-card', 'data-kp': 'more' });
    host.append(card);
  }
  const key = `${level()}|${JSON.stringify(readState())}`;
  if (card.dataset.key !== key) { card.dataset.key = key; if (!card.querySelector('.ksr-board:not([hidden])')) render(card); }
}

// ---- the badge while driving --------------------------------------------------------------------------------------------------
let pill = null;
function tick() {
  try {
    const g = window.kanoGame;
    const s = g?.s;
    const armed = window.kanoSponsoredArmed;
    if (armed && Date.now() - armed.at > 240000) window.kanoSponsoredArmed = null;   // the player backed out
    // Only a run that began AFTER the player tapped START CHALLENGE counts. The title screen shows a live street in PLAY state too,
    // so the state alone is not enough: game.start() stamps s.runStartedAt, and the tap is stamped with the same clock.
    if (armed && g?.state === 'PLAY' && s && !s.sponsored && Number(s.runStartedAt) >= armed.at) {
      window.kanoSponsoredArmed = null;
      sponsoredStart(g, armed.id);
    }
    const run = s?.sponsored;
    if (!run || g.state !== 'PLAY') { if (pill) pill.style.display = 'none'; return; }
    const def = sponsoredRoute(run.id);
    if (!def) return;
    if (expireRun(run, def, s.elapsed)) { try { g.ui?.toast?.(`⏱ ${def.title}: time is up. Try again from CHALLENGES.`); } catch { /* optional */ } }
    pill ||= el('div', { id: 'kano-sponsored', 'aria-live': 'polite' });
    if (!pill.isConnected) document.body.append(pill);
    const state = run.done ? 'done' : run.failed ? 'failed' : 'active';
    const head = state === 'done' ? `✅ ${def.title} · +${naira(def.reward)}`
      : state === 'failed' ? `⏱ ${def.title} · time up`
        : `🏁 ${def.title} · ${def.goal.stat === 'fares' ? `${naira(run.progress)}/${naira(def.goal.target)}` : `${run.progress}/${def.goal.target}`} · ${formatClock(secondsLeft(run, def, s.elapsed))}`;
    const text = `${head}\n${def.sponsor}`;
    if (pill.dataset.text !== text) {
      pill.dataset.text = text; pill.dataset.state = state;
      pill.replaceChildren(document.createTextNode(head), el('small', { text: def.sponsor }));
    }
    pill.style.display = 'block';
    const mission = document.getElementById('kano-challenge');
    const box = mission && mission.style.display !== 'none' ? mission.getBoundingClientRect() : null;
    const stackBox = document.getElementById('kano-hud-stack')?.getBoundingClientRect();
    const top = box && box.height ? box.bottom + 6 : stackBox && stackBox.height ? stackBox.bottom + 6 : 64;
    pill.style.top = `${Math.max(56, Math.round(top))}px`;
  } catch { /* cosmetic */ }
}

function install() {
  if (window.__KANO_SPONSORED_UI__) return;
  window.__KANO_SPONSORED_UI__ = true;
  // game.js calls these only while a sponsored run is on (it checks s.sponsored first), so nothing here runs in an ordinary run.
  window.kanoSponsored = { add: sponsoredAdd, finish: (game) => submitFinished(game, sponsoredFinish(game)), start: sponsoredStart };
  css();
  ensureCard();
  const screen = document.getElementById('start-screen');
  // The start screen is rebuilt by other modules and the level changes during play: keep the card current.
  if (screen && typeof MutationObserver !== 'undefined') {
    let queued = false;
    new MutationObserver(() => { if (queued) return; queued = true; setTimeout(() => { queued = false; ensureCard(); }, 120); }).observe(screen, { childList: true, attributes: true, attributeFilter: ['data-kpage'] });
  }
  window.addEventListener('kano:mission-level-changed', ensureCard);
  window.addEventListener('online', () => void flushSubmissions());
  void flushSubmissions();
  setInterval(tick, 500);
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install, { once: true }); else install();
}
