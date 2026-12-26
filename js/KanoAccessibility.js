/**
 * Accessibility layer: settings panel, keyboard focus handling, screen-reader messages.
 *
 *  - Settings (colour-blind mode, contrast, touch-target size, motion, spoken messages)
 *    are saved in this browser and applied as data-a11y-* attributes on <html>; the
 *    stylesheet css/kano-accessibility.css does the visual work.
 *  - Whatever screen, panel or event card is on top owns the keyboard: everything behind
 *    it is made inert, Tab stays inside it, Escape closes it, and focus goes back to the
 *    button that opened it.
 *  - Driving status (boarding, low fuel, level ups) is spoken through a polite live region,
 *    and the I key reads out speed, fuel, condition, passengers and score.
 *
 * Pure decisions live in KanoA11yCore.mjs, which has tests. Loaded after the keke arrives.
 */
import {
  A11Y_STORAGE_KEY, A11Y_OPTIONS, A11Y_LABELS, COLORBLIND_PALETTES, ZONE_COLORS,
  sanitizeSettings, resolveEffective, htmlAttributes, hexToRgb,
  nextFocusIndex, topLayer, escapeCloses, readStatus, announcementsFor, statusSummary,
} from './KanoA11yCore.mjs';

const KEY = Symbol.for('kano.a11y.v1');
const FOCUSABLE = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [tabindex]:not([tabindex="-1"])';
const PASSIVE_IDS = new Set(['game-canvas', 'toast', 'kano-a11y-live']);

function readSettings() {
  try { return sanitizeSettings(JSON.parse(localStorage.getItem(A11Y_STORAGE_KEY) || 'null')); } catch { return sanitizeSettings(null); }
}
function writeSettings(settings) {
  try { localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify(settings)); } catch { /* private mode: setting lasts for this visit */ }
}
const media = (query) => { try { return Boolean(window.matchMedia && window.matchMedia(query).matches); } catch { return false; } };
const isShown = (el) => {
  if (!el || el.hidden || el.classList.contains('hidden')) return false;
  const cs = getComputedStyle(el);
  return cs.display !== 'none' && cs.visibility !== 'hidden';
};
const focusables = (root) => Array.from(root.querySelectorAll(FOCUSABLE)).filter((el) => !el.disabled && !el.closest('[inert]') && isShown(el) && el.getClientRects().length > 0 && !el.closest('.hidden, [hidden]'));

if (typeof document !== 'undefined' && !window[KEY]) {
  window[KEY] = true;
  start();
}

function start() {
  let settings = readSettings();
  let effective = resolveEffective(settings, {});
  const api = {
    get settings() { return { ...settings }; },
    get effective() { return { ...effective }; },
    reducedMotion: false,
    zoneColors: null,
    set(key, value) {
      if (!A11Y_OPTIONS[key] || !A11Y_OPTIONS[key].includes(value)) return false;
      settings = { ...settings, [key]: value };
      writeSettings(settings);
      apply();
      return true;
    },
    reset() { settings = sanitizeSettings(null); writeSettings(settings); apply(); },
    open() { openSettings(); },
    announce(message, force) { announce(message, force); },
    summary() { return statusSummary(readStatus((id) => document.getElementById(id)?.textContent)); },
  };
  window.kanoA11y = api;

  /* ------------------------------------------------------------ settings */
  function apply() {
    effective = resolveEffective(settings, { prefersContrastMore: media('(prefers-contrast: more)'), prefersReducedMotion: media('(prefers-reduced-motion: reduce)') });
    const root = document.documentElement;
    const attrs = htmlAttributes(effective);
    for (const name of Object.keys(attrs)) {
      if (attrs[name] == null) root.removeAttribute(name); else root.setAttribute(name, attrs[name]);
    }
    const palette = COLORBLIND_PALETTES[effective.colorblind];
    for (const k of ['good', 'warn', 'bad', 'info', 'goodText', 'badText']) {
      const prop = `--a11y-${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}`;
      if (palette) root.style.setProperty(prop, palette[k]); else root.style.removeProperty(prop);
    }
    const zone = ZONE_COLORS[effective.colorblind];
    for (const k of ['pickup', 'drop', 'fuel']) {
      if (zone) root.style.setProperty(`--a11y-zone-${k}`, zone[k]); else root.style.removeProperty(`--a11y-zone-${k}`);
    }
    const toInt = (hex) => { const [r, g, b] = hexToRgb(hex); return (r << 16) | (g << 8) | b; };
    api.zoneColors = zone ? { pads: { pickup: toInt(zone.pickup), drop: toInt(zone.drop), fuel: toInt(zone.fuel) }, beacon: { pickup: toInt(zone.pickup), drop: toInt(zone.drop), fuel: toInt(zone.fuel) } } : null;
    api.reducedMotion = effective.reducedMotion;
    syncSettingsControls();
  }
  for (const q of ['(prefers-contrast: more)', '(prefers-reduced-motion: reduce)']) {
    try { window.matchMedia(q).addEventListener('change', apply); } catch { /* old browser */ }
  }

  /* ------------------------------------------------------- live announcer */
  const live = document.getElementById('kano-a11y-live') || (() => {
    const el = document.createElement('div');
    el.id = 'kano-a11y-live'; el.className = 'sr-only';
    el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); el.setAttribute('aria-atomic', 'true');
    document.body.append(el);
    return el;
  })();
  let lastSpoken = ''; let lastSpokenAt = 0;
  function announce(message, force) {
    if (!message || (!force && !effective.announce)) return;
    const now = Date.now();
    if (!force && message === lastSpoken && now - lastSpokenAt < 4000) return;
    lastSpoken = message; lastSpokenAt = now;
    live.textContent = '';
    setTimeout(() => { live.textContent = message; }, 40);
  }

  /* ---------------------------------------------------- settings dialog */
  const dialog = document.createElement('section');
  dialog.className = 'screen hidden'; dialog.id = 'kano-a11y-screen';
  dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-labelledby', 'kano-a11y-title');
  const rows = Object.keys(A11Y_OPTIONS).map((key) => `<div class="setting-row"><label for="a11y-${key}">${A11Y_LABELS[key].title}</label><select id="a11y-${key}" data-a11y-key="${key}">${A11Y_OPTIONS[key].map((v) => `<option value="${v}">${A11Y_LABELS[key][v]}</option>`).join('')}</select></div>`).join('');
  dialog.innerHTML = `<div class="panel"><button class="close-x" type="button" aria-label="Close accessibility settings" data-a11y-close>×</button>
    <p class="eyebrow">KANO RUN</p><h2 id="kano-a11y-title">Accessibility</h2>
    <p class="a11y-note">Changes apply straight away and are saved on this phone.</p>${rows}
    <h3>Keyboard</h3>
    <ul class="guide a11y-keys"><li><b>TAB</b> / <b>SHIFT+TAB</b> move between buttons. <b>ENTER</b> or <b>SPACE</b> presses one.</li>
    <li><b>ESC</b> closes the open panel. Driving: <b>← →</b> or <b>A D</b> change lane, <b>↑</b> or <b>W</b> gas, <b>↓</b> or <b>SPACE</b> brake, <b>H</b> horn, <b>R</b> reverse.</li>
    <li><b>I</b> reads out your speed, fuel, condition, passengers and score.</li></ul>
    <div class="menu-actions"><button type="button" id="a11y-reset">RESET</button><button type="button" class="primary" data-a11y-close>DONE</button></div></div>`;
  (document.getElementById('game-container') || document.body).append(dialog);

  function syncSettingsControls() {
    for (const select of dialog.querySelectorAll('select[data-a11y-key]')) select.value = settings[select.dataset.a11yKey];
  }
  dialog.addEventListener('change', (event) => {
    const t = event.target;
    if (t instanceof HTMLSelectElement && t.dataset.a11yKey) api.set(t.dataset.a11yKey, t.value);
  });
  dialog.querySelector('#a11y-reset').addEventListener('click', () => { api.reset(); announce('Accessibility settings reset.', true); });
  dialog.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('[data-a11y-close]')) { dialog.classList.add('hidden'); queueSync(); }
  });
  function openSettings() { dialog.classList.remove('hidden'); queueSync(); }

  function addOpeners() {
    const start = document.getElementById('start-screen');
    if (start && !start.querySelector('.kano-a11y-open')) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'kano-a11y-open'; b.textContent = 'ACCESSIBILITY';
      b.setAttribute('aria-label', 'Accessibility settings');
      b.addEventListener('click', openSettings);
      start.append(b);
    }
    const menu = document.querySelector('#menu-screen .panel');
    if (menu && !menu.querySelector('.kano-a11y-menu-row')) {
      const row = document.createElement('div');
      row.className = 'setting-row kano-a11y-menu-row';
      row.innerHTML = '<label for="a11y-menu-btn">Accessibility</label><button type="button" id="a11y-menu-btn">OPEN SETTINGS</button>';
      row.querySelector('button').addEventListener('click', openSettings);
      menu.insertBefore(row, menu.querySelector('.menu-actions') || null);
    }
  }

  /* ----------------------------------------------------- layers and focus */
  const openers = new WeakMap();
  const madeInert = new Set();
  let current = null;
  let syncQueued = false;
  let firstSync = true;

  function collectLayers() {
    const layers = [];
    const container = document.getElementById('game-container') || document.body;
    for (const el of container.children) {
      if (el.id === 'event-card' && isShown(el)) layers.push({ id: el.id, kind: 'dialog', el });
      else if (el.classList.contains('screen') && isShown(el)) layers.push({ id: el.id, kind: el.id === 'start-screen' ? 'base' : 'panel', el });
    }
    return layers;
  }
  function setInert(el, on) {
    if (on) { el.inert = true; el.setAttribute('aria-hidden', 'true'); madeInert.add(el); } else { el.inert = false; el.removeAttribute('aria-hidden'); madeInert.delete(el); }
  }
  function ensureSemantics() {
    for (const el of document.querySelectorAll('.screen, .event-card')) {
      if (!el.hasAttribute('role')) {
        if (el.id === 'start-screen') { el.setAttribute('role', 'region'); if (!el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby')) el.setAttribute('aria-label', 'Main menu'); }
        else { el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); }
      }
      if (el.getAttribute('role') === 'dialog' && !el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby')) {
        const h = el.querySelector('h1, h2, h3, .eyebrow');
        if (h) {
          if (!h.id) h.id = `a11y-h-${el.id || Math.random().toString(36).slice(2, 7)}`;
          el.setAttribute('aria-labelledby', h.id);
        }
      }
    }
    for (const b of document.querySelectorAll('.close-x:not([aria-label])')) b.setAttribute('aria-label', 'Close');
  }
  function focusInto(el, kind) {
    const heading = el.querySelector('h1, h2');
    let target = null;
    if (kind === 'dialog' || kind === 'panel') target = heading;
    if (!target) target = focusables(el)[0] || heading;
    if (!target) return;
    if (!target.matches(FOCUSABLE) && !target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    setTimeout(() => { try { target.focus({ preventScroll: true }); } catch { /* element went away */ } }, 40);
  }
  function sync() {
    syncQueued = false;
    ensureSemantics(); addOpeners();
    const layers = collectLayers();
    const top = topLayer(layers);
    const container = document.getElementById('game-container') || document.body;
    if (!top) {
      for (const el of Array.from(madeInert)) setInert(el, false);
      if (current) {
        const back = openers.get(current.el);
        current = null;
        if (back && back.isConnected && isShown(back) && !back.closest('[inert]')) setTimeout(() => back.focus({ preventScroll: true }), 40);
      }
      firstSync = false;
      return;
    }
    for (const child of container.children) {
      if (PASSIVE_IDS.has(child.id) || child.tagName === 'CANVAS') continue;
      const keep = child === top.el || child.contains(top.el);
      if (keep && madeInert.has(child)) setInert(child, false);
      else if (!keep && !madeInert.has(child)) setInert(child, true);
    }
    if (!current || current.el !== top.el) {
      const previous = current;
      const active = document.activeElement;
      if (active && active !== document.body && !top.el.contains(active)) openers.set(top.el, active);
      current = top;
      // Do not pull focus away from the page on first load; every later change moves it into the new layer.
      if (!(firstSync && top.kind === 'base')) {
        focusInto(top.el, top.kind);
      } else if (previous) focusInto(top.el, top.kind);
      // Going back down to the layer underneath: put focus where the player was.
      if (previous && previous.kind !== 'base' && top.kind !== 'dialog') {
        const back = openers.get(previous.el);
        if (back && back.isConnected && top.el.contains(back) && isShown(back)) setTimeout(() => back.focus({ preventScroll: true }), 60);
      }
    }
    firstSync = false;
  }
  function queueSync() { if (!syncQueued) { syncQueued = true; requestAnimationFrame(sync); } }
  const container = document.getElementById('game-container') || document.body;
  // The HUD rewrites its numbers every frame, so never observe the whole subtree. Each screen and the event card
  // gets its own small observer (class / hidden / style on that element only), and screens added later are picked up
  // when the container's child list changes.
  const watched = new WeakSet();
  const layerObserver = new MutationObserver(queueSync);
  function watchLayers() {
    for (const el of container.children) {
      if ((el.classList.contains('screen') || el.id === 'event-card') && !watched.has(el)) {
        watched.add(el);
        layerObserver.observe(el, { attributes: true, attributeFilter: ['class', 'hidden', 'style'] });
      }
    }
  }
  new MutationObserver(() => { watchLayers(); queueSync(); }).observe(container, { childList: true });
  watchLayers();

  window.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const layers = collectLayers();
    const top = topLayer(layers);
    if (event.key === 'Escape' && top && escapeCloses(top)) {
      const close = top.el.querySelector('[data-a11y-close], [data-close], .close-x');
      if (close) { event.preventDefault(); event.stopImmediatePropagation(); close.click(); queueSync(); }
      return;
    }
    if (event.key === 'Tab' && top) {
      const list = focusables(top.el);
      const index = list.indexOf(document.activeElement);
      const next = nextFocusIndex(list.length, index, event.shiftKey);
      if (next === -1) { event.preventDefault(); return; }
      // Let the browser handle ordinary moves; only wrap or recapture focus that escaped.
      const atEdge = event.shiftKey ? index <= 0 : index === list.length - 1;
      if (index === -1 || atEdge) { event.preventDefault(); list[next].focus(); }
      return;
    }
    if ((event.key === 'i' || event.key === 'I') && !top && !(event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]'))) {
      announce(api.summary(), true);
    }
  }, true);

  /* ------------------------------------------------ driving announcements */
  let previous = null;
  setInterval(() => {
    const game = window.kanoGame;
    if (!game || game.state !== 'PLAY') { previous = null; return; }
    const now = readStatus((id) => document.getElementById(id)?.textContent);
    for (const message of announcementsFor(previous, now)) announce(message);
    previous = now;
  }, 500);

  apply(); sync();
  // Late modules add panels of their own: pick up their buttons and dialog roles too.
  setTimeout(queueSync, 1500); setTimeout(queueSync, 5000);
}
