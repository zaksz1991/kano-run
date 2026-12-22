/**
 * What the player sees of the ride economy (Phase 6).
 *
 *  - A small receipt after every drop-off: stars, the passenger's words, the money, and reputation.
 *  - A day card when a game day closes, and a "Today's ledger" block on the run report.
 *
 * It only listens to two events fired by game.js (`kano:ride-settled`, `kano:day-closed`) and draws from them. It
 * plays no sound and takes no taps while driving. If this file never loads, the game plays exactly as before.
 */
import { tierFor, dailyTargetBonus } from './KanoRideEconomy.mjs';

const naira = (n) => `₦${Math.round(Number(n) || 0).toLocaleString('en-NG')}`;
const signed = (n) => `${n >= 0 ? '+' : '−'}${naira(Math.abs(n))}`;
const stars = (n) => '★'.repeat(Math.max(0, Math.min(5, n))) + '☆'.repeat(Math.max(0, 5 - n));

function make(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

const STYLE = `
#kano-ride-receipt, #kano-day-card {
  position: fixed; left: 50%; transform: translateX(-50%); z-index: 38;
  width: min(92vw, 350px); box-sizing: border-box; padding: 9px 12px 10px;
  border: 1px solid rgba(251,191,36,.45); border-radius: 12px;
  background: linear-gradient(150deg, rgba(13,24,38,.94), rgba(20,34,52,.92)); color: #edf5fb;
  box-shadow: 0 8px 22px rgba(0,0,0,.42); font-size: 12px; line-height: 1.35;
  opacity: 0; pointer-events: none; transition: opacity .22s ease, transform .22s ease;
}
#kano-ride-receipt { top: calc(max(8px, env(safe-area-inset-top)) + 104px); transform: translate(-50%, -8px); }
#kano-ride-receipt.show { opacity: 1; transform: translate(-50%, 0); }
#kano-day-card { top: calc(max(8px, env(safe-area-inset-top)) + 64px); transform: translate(-50%, -8px); z-index: 46; }
body:has(.screen:not(.hidden)) #kano-ride-receipt, body:has(.screen:not(.hidden)) #kano-day-card { display: none; }
#kano-day-card.show { opacity: 1; transform: translate(-50%, 0); pointer-events: auto; }
.kre-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.kre-stars { color: #fbbf24; font-size: 15px; letter-spacing: 1px; white-space: nowrap; }
.kre-total { color: #8fe7d0; font-weight: 800; font-size: 14px; white-space: nowrap; }
.kre-verdict { margin-top: 1px; color: #f6f8fb; font-weight: 700; }
.kre-lines { margin: 4px 0 0; padding: 0; list-style: none; color: #b7c6d6; font-size: 11px; }
.kre-lines li { margin: 1px 0; }
.kre-lines .pos { color: #a4eedb; }
.kre-lines .neg { color: #ffb4a8; }
.kre-rep { display: flex; align-items: center; gap: 8px; margin-top: 6px; color: #c9d6e3; font-size: 11px; }
.kre-rep b { color: #fbbf24; white-space: nowrap; }
.kre-bar { flex: 1 1 auto; height: 5px; border-radius: 3px; background: rgba(255,255,255,.13); overflow: hidden; min-width: 40px; }
.kre-bar > i { display: block; height: 100%; background: linear-gradient(90deg, #28c4a5, #fbbf24); }
.kre-up { margin-top: 6px; padding: 5px 8px; border-radius: 8px; background: rgba(251,191,36,.16); color: #fde68a; font-weight: 700; }
.kre-down { margin-top: 6px; padding: 5px 8px; border-radius: 8px; background: rgba(255,120,100,.14); color: #ffc2b8; font-weight: 700; }
.kdc-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.kdc-head strong { color: #fbbf24; letter-spacing: .06em; font-size: 12px; }
.kdc-grade { min-width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; background: #fbbf24; color: #1b2430; font-weight: 900; font-size: 15px; }
.kdc-note { margin: 3px 0 5px; color: #b7c6d6; font-size: 11px; }
.kdc-row { display: flex; justify-content: space-between; gap: 10px; padding: 3px 0; border-top: 1px solid rgba(255,255,255,.08); font-size: 11px; }
.kdc-row.total { border-top-color: rgba(251,191,36,.4); color: #fbbf24; font-weight: 800; font-size: 12px; }
.kdc-row .neg { color: #ffb4a8; }
.kdc-ok { margin-top: 7px; width: 100%; min-height: 34px; border-radius: 9px; border: 0; background: #28c4a5; color: #06231d; font-weight: 800; font-size: 12px; }
#kano-run-ledger { margin: 12px 0; padding: 12px; border: 1px solid rgba(251,191,36,.38); border-radius: 13px; background: linear-gradient(145deg, rgba(251,191,36,.08), rgba(255,255,255,.025)); color: #edf5fb; }
#kano-run-ledger[hidden] { display: none !important; }
#kano-run-ledger h3 { margin: 0 0 5px; color: #fbbf24; font-size: 12px; letter-spacing: .08em; }
@media (max-width: 900px) and (max-height: 500px) and (orientation: landscape) {
  /* sideways phone: down the left side, under the traffic chips and clear of the tiles, the keke and the controls */
  #kano-ride-receipt, #kano-day-card { left: 8px; width: min(44vw, 320px); transform: translateY(-6px); padding: 6px 10px 7px; }
  #kano-ride-receipt { top: 112px; }
  #kano-day-card { top: 8px; }
  #kano-ride-receipt.show, #kano-day-card.show { transform: none; }
  .kre-lines li:nth-child(n+3) { display: none; }
  .kre-up, .kre-down { margin-top: 4px; padding: 3px 6px; font-size: 10px; }
  .kre-rep { margin-top: 3px; }
}
@media (prefers-reduced-motion: reduce) { #kano-ride-receipt, #kano-day-card { transition: none; } }
`;

function ensureStyle() {
  if (document.getElementById('kano-ride-economy-style')) return;
  const style = document.createElement('style');
  style.id = 'kano-ride-economy-style';
  style.textContent = STYLE;
  document.head.append(style);
}

function reputationRow(tierInfo, delta) {
  const row = make('div', 'kre-rep');
  const label = make('b', '', `${delta ? `${delta > 0 ? '+' : '−'}${Math.abs(delta)} · ` : ''}${tierInfo.name}`);
  const bar = make('span', 'kre-bar');
  const fill = make('i');
  fill.style.width = `${Math.round((tierInfo.progress || 0) * 100)}%`;
  bar.append(fill);
  row.append(label, bar);
  if (tierInfo.next) row.append(make('span', '', `${tierInfo.toNext} to go`));
  return row;
}

// ----------------------------------------------------------------------------------------------------------------
// The receipt after a drop-off
// ----------------------------------------------------------------------------------------------------------------

const timers = {};
const held = {};
const eventCardOpen = () => {
  const card = document.getElementById('event-card');
  return Boolean(card && !card.classList.contains('hidden'));
};

/** Show a card for `ms`. */
function showCard(id, ms) {
  const node = document.getElementById(id);
  if (!node) return;
  node.classList.add('show');
  held[id] = false;
  clearTimeout(timers[id]);
  timers[id] = setTimeout(() => node.classList.remove('show'), ms);
}

function hideCard(id) {
  clearTimeout(timers[id]);
  held[id] = false;
  document.getElementById(id)?.classList.remove('show');
}

// Cash and change events open a card over the same part of the screen. A receipt or day card that is showing steps aside
// while that card is open and comes back for a few seconds once it is closed, so neither hides the other.
let watching = false;
function watchEventCard() {
  const card = document.getElementById('event-card');
  if (watching || !card || typeof MutationObserver === 'undefined') return;
  watching = true;
  new MutationObserver(() => {
    const open = eventCardOpen();
    for (const id of ['kano-ride-receipt', 'kano-day-card']) {
      const node = document.getElementById(id);
      if (!node) continue;
      if (open && node.classList.contains('show')) {
        clearTimeout(timers[id]);
        node.classList.remove('show');
        held[id] = true;
      } else if (!open && held[id]) {
        showCard(id, id === 'kano-day-card' ? 8000 : 3500);
      }
    }
  }).observe(card, { attributes: true, attributeFilter: ['class'] });
}

// A card that arrives while an event card is open waits for it (and is dropped if it is still waiting after 30 s).
const waiting = new Map();
function whenClear(key, fn) {
  const first = !waiting.has(key);
  waiting.set(key, { fn, since: Date.now() });
  if (!first) return;
  const check = () => {
    const entry = waiting.get(key);
    if (!entry) return;
    const busy = eventCardOpen();
    if (busy && Date.now() - entry.since < 30000) { setTimeout(check, 400); return; }
    waiting.delete(key);
    if (!busy) entry.fn();
  };
  check();
}

export function renderReceipt(detail = {}) {
  ensureStyle();
  let card = document.getElementById('kano-ride-receipt');
  if (!card) {
    card = make('section', '');
    card.id = 'kano-ride-receipt';
    card.setAttribute('role', 'status');
    card.setAttribute('aria-live', 'polite');
    document.body.append(card);
  }
  card.replaceChildren();

  const top = make('div', 'kre-top');
  const starNode = make('span', 'kre-stars', stars(detail.stars));
  starNode.setAttribute('aria-label', `${detail.stars} out of 5 stars`);
  top.append(starNode, make('span', 'kre-total', naira(detail.total)));
  card.append(top, make('div', 'kre-verdict', detail.verdict || ''));

  const lines = make('ul', 'kre-lines');
  const add = (text, cls) => lines.append(make('li', cls || '', text));
  const q = detail.quality || {};
  add(`Ride score ${q.score ?? '–'}/100${q.perfect ? ' · perfect ride' : ''}`);
  for (const f of (q.factors || []).slice(0, 2)) add(`${f.label}${f.count > 1 ? ` ×${f.count}` : ''} ${f.delta}`, 'neg');
  if (detail.tip > 0) add(`Passenger tip ${signed(detail.tip)}`, 'pos');
  if (detail.cut > 0) add(`Unhappy passenger ${signed(-detail.cut)}`, 'neg');
  if (detail.repBonus > 0) add(`Reputation bonus ${signed(detail.repBonus)}`, 'pos');
  if (detail.streakPay > 0) add(`${detail.streak} five-star rides in a row ${signed(detail.streakPay)}`, 'pos');
  if (detail.targetBonus > 0) add(`Daily target reached ${signed(detail.targetBonus)}`, 'pos');
  card.append(lines);

  const info = tierFor(0);
  const tierInfo = detail.tier && detail.tier.name ? detail.tier : info;
  card.append(reputationRow(tierInfo, detail.repDelta || 0));

  if (detail.tierChange > 0) {
    card.append(make('div', 'kre-up', `Level up: ${tierInfo.name}. Better fares and more people hail you.`));
  } else if (detail.tierChange < 0) {
    card.append(make('div', 'kre-down', `Reputation slipped to ${tierInfo.name}. Smooth rides win it back.`));
  }

  watchEventCard();
  showCard('kano-ride-receipt', detail.tierChange || detail.targetBonus ? 6500 : 4500);
}

// ----------------------------------------------------------------------------------------------------------------
// Day ledger
// ----------------------------------------------------------------------------------------------------------------

function ledgerRows(host, s) {
  const row = (label, value, cls) => {
    const r = make('div', `kdc-row${cls === 'total' ? ' total' : ''}`);
    r.append(make('span', '', label), make('span', cls === 'neg' ? 'neg' : '', value));
    host.append(r);
  };
  row('Fares', naira(s.fares));
  if (s.tips) row('Tips', naira(s.tips));
  if (s.bonuses) row('Bonuses', naira(s.bonuses));
  if (s.fleet || s.fleetPaid) row('Fleet income', naira(s.fleetPaid || s.fleet));
  if (s.fuel) row('Fuel', signed(-s.fuel), 'neg');
  if (s.repairs) row('Repairs', signed(-s.repairs), 'neg');
  if (s.fines) row('Fines', signed(-s.fines), 'neg');
  row('Net for the day', signed(s.net), 'total');
}

export function renderDayCard(detail = {}) {
  const s = detail.summary;
  if (!s || (!s.rides && !s.fleetPaid)) return;
  ensureStyle();
  let card = document.getElementById('kano-day-card');
  if (!card) {
    card = make('section', '');
    card.id = 'kano-day-card';
    card.setAttribute('role', 'status');
    card.setAttribute('aria-live', 'polite');
    document.body.append(card);
  }
  card.replaceChildren();

  const head = make('div', 'kdc-head');
  const title = make('strong', '', `DAY ${s.day} CLOSED`);
  head.append(title, make('span', 'kdc-grade', s.grade || '—'));
  card.append(head, make('div', 'kdc-note', `${s.note || ''} ${s.rides} ride${s.rides === 1 ? '' : 's'}${s.avgStars ? ` · average ${s.avgStars.toFixed(1)}★` : ''}.`));
  ledgerRows(card, s);
  if (s.target) {
    card.append(make('div', 'kdc-note', s.targetHit
      ? `Target ${naira(s.target)} reached.`
      : `Target ${naira(s.target)} missed. Hitting it pays ${naira(dailyTargetBonus(s.target))} extra.`));
  }
  const ok = make('button', 'kdc-ok', 'OK');
  ok.type = 'button';
  ok.addEventListener('click', () => hideCard('kano-day-card'));
  card.append(ok);

  watchEventCard();
  showCard('kano-day-card', 12000);
}

/** The block on the run report. Hidden again as soon as a new ride settles. */
export function renderRunLedger(detail = {}) {
  const s = detail.summary;
  const panel = document.querySelector('#over-screen .over-panel');
  if (!panel) return;
  ensureStyle();
  let host = document.getElementById('kano-run-ledger');
  if (!host) {
    host = make('section', '');
    host.id = 'kano-run-ledger';
    host.setAttribute('aria-live', 'polite');
    const anchor = document.getElementById('tribe-standing');
    if (anchor?.parentNode) anchor.parentNode.insertBefore(host, anchor);
    else panel.append(host);
  }
  host.replaceChildren();
  if (!s || (!s.rides && !s.fleetPaid)) { host.hidden = true; return; }
  host.hidden = false;
  host.append(make('h3', '', `TODAY'S LEDGER · DAY ${s.day} · GRADE ${s.grade || '—'}`));
  host.append(make('div', 'kdc-note', s.note || ''));
  ledgerRows(host, s);
  const tierInfo = detail.tier?.name ? detail.tier : tierFor(0);
  host.append(reputationRow(tierInfo, 0));
  if (detail.rating) host.append(make('div', 'kdc-note', `Average passenger rating ${detail.rating.toFixed(1)}★`));
  if (detail.business?.level > 0) host.append(make('div', 'kdc-note', `Business: ${detail.business.name}.`));
}

function hideRunLedger() {
  const host = document.getElementById('kano-run-ledger');
  if (host) host.hidden = true;
}

// ----------------------------------------------------------------------------------------------------------------

if (!window.__kanoRideEconomyUi) {
  window.__kanoRideEconomyUi = true;
  window.addEventListener('kano:ride-settled', (event) => {
    try {
      hideRunLedger();
      const detail = event.detail;
      whenClear('receipt', () => { try { renderReceipt(detail); } catch (error) { console.warn('[Kano Run] receipt', error); } });
    } catch (error) { console.warn('[Kano Run] receipt', error); }
  });
  window.addEventListener('kano:day-closed', (event) => {
    try {
      const detail = event.detail || {};
      if (detail.reason === 'run-end') {
        // The run report is on screen now: nothing from the road should float over it.
        hideCard('kano-ride-receipt');
        hideCard('kano-day-card');
        waiting.clear();
        renderRunLedger(detail);
      }
      else whenClear('day', () => { try { renderDayCard(detail); } catch (error) { console.warn('[Kano Run] ledger', error); } });
    } catch (error) { console.warn('[Kano Run] ledger', error); }
  });
}

