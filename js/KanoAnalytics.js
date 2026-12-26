/**
 * Anonymous statistics (counts only). Loaded after the player's keke has arrived.
 *
 * It answers three questions the game cannot answer from here: do people come back after 1, 7 and 30
 * days, how fast does it run on real phones, and where do people stop. See docs/ANALYTICS.md.
 *
 *  - No player ID, no cookie, no IP address stored, nothing typed by the player, no error text.
 *  - Every value is a bucket ("fps 30-44", "3-5 drop-offs"); api/_analytics-schema.js refuses anything else.
 *  - Off when the player switches it off (pause menu, or the Privacy page), and when the browser sends
 *    Do Not Track or Global Privacy Control.
 *  - `window.kanoAnalytics.peek()` shows what is waiting to be sent.
 *
 * The rules are in KanoAnalyticsCore.mjs (tested). This file reads the game and sends.
 */
import {
  ANALYTICS_STORAGE_KEY, ENDPOINT, MAX_BATCH, MAX_QUEUE, FLUSH_EVERY_MS,
  PERF_WINDOW_MS, PERF_EVERY_MS, PERF_MAX_SAMPLES,
  ageDays, lagosDay, shouldTrack, privacySignals, readState, deviceBucket, framesPerSecond, makeBatch,
  sessionStart, firstPlayable, runStart, runEnd, perf, vitals, errors,
} from './KanoAnalyticsCore.mjs';

const KEY = Symbol.for('kano.analytics.v1');
const SAVE_KEY = 'kano-life-save-v4';
const VITALS_AFTER_MS = 25_000;
const PERF_FIRST_DELAY_MS = 15_000;

function defaultEnv() {
  const w = window;
  return {
    storage: (() => { try { return w.localStorage; } catch { return null; } })(),
    navigator: w.navigator,
    window: w,
    document: w.document,
    now: () => Date.now(),
    perfNow: () => w.performance.now(),
    send: (body, beacon) => {
      try {
        if (beacon && w.navigator.sendBeacon && w.navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain;charset=UTF-8' }))) return;
        w.fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body, keepalive: true }).catch(() => {});
      } catch { /* statistics are never worth an error */ }
    },
    raf: (fn) => w.requestAnimationFrame(fn),
    setTimeout: (fn, ms) => w.setTimeout(fn, ms),
  };
}

export function createAnalytics(env) {
  const { storage, navigator: nav, window: win, document: doc } = env;
  const today = lagosDay(env.now());
  const load = (key) => { try { return storage?.getItem?.(key) ?? null; } catch { return null; } };
  let state = readState(load(ANALYTICS_STORAGE_KEY));
  const queue = [];
  const sent = { session: false, keke: false, vitals: false, errors: '' };
  let lastRunId = 0;
  let endedRunId = 0;
  let perfScheduled = false;
  let perfSamples = 0;
  let lcp = -1;
  let cls = 0;
  const startedAt = env.perfNow();

  const saveState = () => { try { storage?.setItem?.(ANALYTICS_STORAGE_KEY, JSON.stringify(state)); } catch { /* private mode: counts this visit only */ } };
  const signals = () => privacySignals(nav, win);
  const enabled = () => shouldTrack({ optOut: state.off, ...signals() });
  const game = () => win.kanoGame || null;

  const device = () => {
    let coarse = false;
    try { coarse = Boolean(win.matchMedia?.('(pointer: coarse)').matches); } catch { /* old browser */ }
    return deviceBucket({ width: win.innerWidth, height: win.innerHeight, coarse });
  };
  const gfx = () => { try { return win.kanoGraphics?.preset; } catch { return undefined; } };
  const net = () => nav?.connection?.effectiveType;
  const errorCounts = () => {
    const e = win.__kanoErr || {};
    return { js: Number(e.js) || 0, res: Number(e.res) || 0 };
  };

  function push(ev) {
    if (!enabled()) return;
    if (queue.length >= MAX_QUEUE) queue.shift();
    queue.push(ev);
    if (queue.length >= MAX_BATCH / 2) flush(false);
  }

  function flush(beacon) {
    if (!enabled()) { queue.length = 0; return; }
    for (let i = 0; i < 3 && queue.length; i += 1) {
      const body = makeBatch(queue.splice(0, MAX_BATCH));
      if (body) env.send(body, beacon);
    }
  }

  function reportSession() {
    if (sent.session || !enabled()) return;
    sent.session = true;
    if (!state.first) state.first = today;
    if (state.last === today) { saveState(); return; } // already counted today in this browser
    state.last = today;
    saveState();
    let streak = 0;
    try { streak = JSON.parse(load(SAVE_KEY) || 'null')?.daily?.streak || 0; } catch { streak = 0; }
    const a11y = Boolean(doc.documentElement?.getAttributeNames?.().some((n) => n.startsWith('data-a11y-')));
    push(sessionStart({ age: ageDays(state.first, today), device: device(), gfx: gfx(), a11y, net: net(), streak }));
  }

  function reportVitals() {
    if (sent.vitals || !enabled() || lcp < 0) return;
    sent.vitals = true;
    push(vitals({ lcp, cls, device: device() }));
  }

  function reportErrors() {
    const c = errorCounts();
    const ev = errors(c);
    const tag = `${ev.p.js}/${ev.p.res}`;
    if (tag === '0/0' || tag === sent.errors) return;
    sent.errors = tag;
    push(ev);
  }

  function scheduleWindow(delay) {
    env.setTimeout(takeWindow, delay);
  }

  // A few seconds of frame counting, now and then, while the player is really driving.
  function takeWindow() {
    if (perfSamples >= PERF_MAX_SAMPLES || !enabled()) return;
    const g = game();
    if (doc.hidden || g?.state !== 'PLAY') { scheduleWindow(PERF_EVERY_MS); return; }
    let frames = 0;
    let first = -1;
    let spoiled = false;
    const onHide = () => { spoiled = true; };
    doc.addEventListener('visibilitychange', onHide);
    const tick = (now) => {
      if (first < 0) first = now;
      frames += 1;
      if (game()?.state !== 'PLAY') spoiled = true;
      if (spoiled) { doc.removeEventListener('visibilitychange', onHide); scheduleWindow(PERF_EVERY_MS); return; }
      if (now - first >= PERF_WINDOW_MS) {
        doc.removeEventListener('visibilitychange', onHide);
        perfSamples += 1;
        push(perf({ fps: framesPerSecond(frames - 1, now - first), device: device(), gfx: gfx() }));
        scheduleWindow(PERF_EVERY_MS);
        return;
      }
      env.raf(tick);
    };
    env.raf(tick);
  }

  /** One look at the game (once a second): the keke arriving, runs starting and ending. */
  function tick() {
    if (!enabled()) return;
    reportSession();
    try {
      if (!sent.keke) {
        const k = typeof win.__kanoKekeState === 'function' ? win.__kanoKekeState() : null;
        if (k?.done) { sent.keke = true; push(firstPlayable({ ms: env.perfNow(), device: device(), net: net() })); }
      }
    } catch { /* not ready yet */ }
    const g = game();
    const s = g?.s;
    if (g && s) {
      if (g.state === 'PLAY' && s.runStartedAt && s.runStartedAt !== lastRunId) {
        lastRunId = s.runStartedAt;
        push(runStart({ mode: g.mode }));
        if (!perfScheduled) { perfScheduled = true; scheduleWindow(PERF_FIRST_DELAY_MS); }
      }
      if (g.state === 'OVER' && s.runEnded && lastRunId && endedRunId !== lastRunId) {
        endedRunId = lastRunId;
        push(runEnd({ mode: g.mode, drops: s.drops, seconds: (env.now() - lastRunId) / 1000 }));
      }
    }
    if (!sent.vitals && env.perfNow() - startedAt >= VITALS_AFTER_MS) { reportVitals(); }
  }

  function onHidden() {
    reportVitals();
    reportErrors();
    flush(true);
  }

  function observe() {
    const PO = win.PerformanceObserver;
    if (typeof PO !== 'function') return;
    try {
      new PO((list) => { for (const e of list.getEntries()) lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    } catch { /* not supported */ }
    try {
      new PO((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    } catch { /* not supported */ }
  }

  function optOut() {
    state = { ...state, off: true };
    queue.length = 0;
    saveState();
  }
  function optIn() {
    state = { ...state, off: false };
    saveState();
    reportSession();
  }

  function start() {
    observe();
    doc.addEventListener('visibilitychange', () => { if (doc.hidden) onHidden(); });
    win.addEventListener('pagehide', onHidden);
    tick();
    win.setInterval(tick, 1000);
    win.setInterval(() => { reportErrors(); flush(false); }, FLUSH_EVERY_MS);
    if (env.mountRow) env.mountRow(api);
  }

  const api = {
    get enabled() { return enabled(); },
    get playerChoice() { return state.off ? 'off' : 'on'; },
    get browserOptOut() { const s = signals(); return s.dnt || s.gpc; },
    optOut, optIn, flush: () => flush(false),
    peek: () => queue.map((e) => ({ e: e.e, p: { ...e.p } })),
    tick, start, takeWindow,
  };
  return api;
}

/* ---------- the settings row (pause menu) ---------- */

const ROW_ID = 'kano-analytics-row';
const SELECT_ID = 'kano-analytics-select';

function buildRow(api, doc) {
  const row = doc.createElement('div');
  row.className = 'setting-row';
  row.id = ROW_ID;
  const label = doc.createElement('label');
  label.htmlFor = SELECT_ID;
  label.textContent = 'Anonymous statistics';
  const select = doc.createElement('select');
  select.id = SELECT_ID;
  select.setAttribute('aria-describedby', `${SELECT_ID}-note`);
  const on = doc.createElement('option'); on.value = 'on'; on.textContent = 'On';
  const off = doc.createElement('option'); off.value = 'off'; off.textContent = 'Off';
  select.append(on, off);
  const note = doc.createElement('small');
  note.dataset.kanoAnalyticsNote = '1';
  note.id = `${SELECT_ID}-note`;
  note.style.cssText = 'display:block;margin:2px 0 10px;font-size:11px;line-height:1.4;opacity:.85';
  const sync = () => {
    const browser = api.browserOptOut;
    select.value = api.playerChoice === 'off' || browser ? 'off' : 'on';
    select.disabled = browser;
    note.textContent = browser
      ? 'Off, because your browser asks not to be tracked.'
      : 'Counts only: no name, no ID. Used to make the game faster and better.';
  };
  select.addEventListener('change', () => { if (select.value === 'off') api.optOut(); else api.optIn(); sync(); });
  sync();
  row.append(label, select);
  return { row, note };
}

function mountRow(api, doc) {
  if (doc.getElementById(ROW_ID)) return true;
  const after = doc.getElementById('kano-graphics-row') || doc.getElementById('quality-select')?.closest('.setting-row');
  const { row, note } = buildRow(api, doc);
  if (after?.parentElement) { after.after(row); row.after(note); return true; }
  const menuNote = doc.getElementById('menu-screen')?.querySelector('.menu-settings-note');
  if (menuNote) { menuNote.insertAdjacentElement('beforebegin', row); row.after(note); return true; }
  return false;
}

if (typeof window !== 'undefined' && window.document && !window[KEY]) {
  window[KEY] = true;
  const env = defaultEnv();
  const api = createAnalytics({
    ...env,
    mountRow: (a) => {
      if (mountRow(a, env.document)) return;
      const observer = new MutationObserver(() => { if (mountRow(a, env.document)) observer.disconnect(); });
      observer.observe(env.document.documentElement, { childList: true, subtree: true });
      env.window.setTimeout(() => observer.disconnect(), 60_000);
    },
  });
  window.kanoAnalytics = api;
  api.start();
}
