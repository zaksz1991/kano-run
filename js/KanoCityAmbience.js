/**
 * Kano Run: the sound of the street, from your own recordings only.
 *
 * Nothing here is generated. Two things already in public/assets/models/audio are used as street sound:
 *  - horn.mp3: other drivers honk. More in thick traffic, in a jam at a red light and in the market, hardly any at
 *    night or in the Friday prayer hour. Each honk comes from where a real vehicle is on the road (panned left or
 *    right, quieter and duller when it is far), at a slightly different pitch, so it is a chorus and not one horn.
 *    A driver stuck behind a slow vehicle honks too (the traffic module sends those).
 *  - whistle.mp3: the traffic warden at a signalised junction, once as the light turns green.
 * Recorded street layers play if you add them: list the file names in assets/models/audio/ambience.json under
 * "market", "crowd", "street" and "night". Each one fades in where it belongs (the market stretch, a crowd by the road,
 * daytime traffic, night) and is only downloaded once the keke has arrived. None are shipped, and none are made up,
 * so until you add recordings there is no market or crowd bed.
 */
import { hornsPerMinute, bedLevels, panForX, isNight, clamp } from './KanoCityLifeRules.mjs';

const ROOT = '/assets/models/audio/';
const MANIFEST = `${ROOT}ambience.json`;
const BED_NAMES = ['market', 'crowd', 'street', 'night'];
const BED_VOLUME = 0.5;
const SAFE_FILE = /^[A-Za-z0-9._-]+\.(mp3|ogg|opus|m4a|aac|wav)$/;

const state = {
  started: false,
  beds: {},
  manifest: null,
  lastHornAt: -10,
  lastWhistleAt: -30,
  signal: new Map(),
  horns: 0,
  whistles: 0,
  lastLevels: null,
  errors: 0,
};

const audio = () => (typeof window !== 'undefined' ? (window.kanoAudioManager || window.__KANO_AUDIO_MANAGER__) : null);
const game = () => (typeof window !== 'undefined' ? (window.kanoGame || window.__KANO_ACTIVE_GAME__) : null);
const now = () => performance.now() / 1000;

function contextOf(a) {
  if (!a || !a.enabled || a.disposed) return null;
  try { return a.ensureContext(); } catch (_) { return null; }
}

function masterOf(ctx) {
  if (state.master && state.master.context === ctx) return state.master;
  const gain = ctx.createGain();
  gain.gain.value = 1;
  gain.connect(ctx.destination);
  state.master = gain;
  return gain;
}

/** One short sound, placed on the road: pan by x, quieter and duller with distance. */
function playBuffer(ctx, buffer, { offset = 0, duration, rate = 1, gain = 0.3, x = 0, metres = 20 } = {}) {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = rate;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = clamp(7000 - metres * 55, 1800, 7000);
  const level = ctx.createGain();
  level.gain.value = clamp(gain * (1 - clamp(metres, 0, 140) / 190), 0.03, 1);
  source.connect(filter);
  let tail = filter;
  if (typeof ctx.createStereoPanner === 'function') {
    const pan = ctx.createStereoPanner();
    pan.pan.value = panForX(x);
    filter.connect(pan);
    tail = pan;
  }
  tail.connect(level);
  level.connect(masterOf(ctx));
  const start = Math.max(0, Number(offset) || 0);
  if (duration) source.start(0, start, duration); else source.start(0, start);
  return true;
}

function duckFor(a) {
  // Under the player's own radio the street sits lower.
  try { return a.radioAudio && !a.radioAudio.paused ? 0.55 : 1; } catch (_) { return 1; }
}

export function playDistantHorn({ x = 0, depth = 0.4, gain = 0.34 } = {}) {
  const a = audio();
  const ctx = contextOf(a);
  if (!ctx || !a.hornBuffer) { try { a?.loadHornBuffer?.(); } catch (_) { /* optional */ } return false; }
  if (now() - state.lastHornAt < 1.4) return false;
  state.lastHornAt = now();
  state.horns += 1;
  const metres = clamp(Number(depth) || 0, 0, 1.4) * 88;
  return playBuffer(ctx, a.hornBuffer, {
    offset: a.hornOffset ?? 0.74,
    duration: 0.55 + Math.random() * 0.55,
    rate: 0.88 + Math.random() * 0.26,
    gain: gain * duckFor(a),
    x, metres,
  });
}

function playWarden(side) {
  const a = audio();
  const ctx = contextOf(a);
  if (!ctx) return false;
  if (!a.whistleBuffer) { try { a.whistle(); } catch (_) { /* starts the one-time load */ } return false; }
  if (now() - state.lastWhistleAt < 20) return false;
  state.lastWhistleAt = now();
  state.whistles += 1;
  return playBuffer(ctx, a.whistleBuffer, {
    offset: 0.05, duration: 1.4, gain: 0.42 * duckFor(a), x: side * 6, metres: 18, rate: 0.98 + Math.random() * 0.06,
  });
}

// --------------------------------------------------------------------------------------------------------------------
// Recorded layers (only if you add recordings)
// --------------------------------------------------------------------------------------------------------------------

async function loadManifest() {
  if (state.manifest) return state.manifest;
  try {
    const response = await fetch(MANIFEST, { cache: 'no-cache' });
    if (!response.ok) throw new Error('no manifest');
    const data = await response.json();
    const clean = {};
    for (const name of BED_NAMES) {
      const list = Array.isArray(data?.[name]) ? data[name] : [];
      clean[name] = list.filter((file) => typeof file === 'string' && SAFE_FILE.test(file));
    }
    state.manifest = clean;
  } catch (_) {
    state.manifest = {};
  }
  return state.manifest;
}

function connectionIsThin() {
  try {
    const c = navigator.connection;
    return Boolean(c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || '')));
  } catch (_) { return false; }
}

async function ensureBed(ctx, name) {
  let bed = state.beds[name];
  if (bed) return bed;
  const manifest = await loadManifest();
  const files = manifest[name] || [];
  bed = state.beds[name] = { name, level: 0, gain: null, source: null, loading: false, failed: !files.length, file: files[0] || null };
  return bed;
}

async function startBed(ctx, bed) {
  if (bed.source || bed.loading || bed.failed || !bed.file) return;
  bed.loading = true;
  try {
    const response = await fetch(`${ROOT}${bed.file}`);
    if (!response.ok) throw new Error('bed fetch');
    const data = await response.arrayBuffer();
    const buffer = await new Promise((resolve, reject) => { const r = ctx.decodeAudioData(data, resolve, reject); r?.then?.(resolve, reject); });
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(masterOf(ctx));
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain);
    source.start(0, Math.random() * Math.max(0, buffer.duration - 1));
    bed.gain = gain;
    bed.source = source;
  } catch (_) {
    bed.failed = true;
  } finally {
    bed.loading = false;
  }
}

function kekeArrived() {
  try {
    const s = typeof window.__kanoKekeState === 'function' ? window.__kanoKekeState() : null;
    return !s || s.done || (performance.now() / 1000) > 60;
  } catch (_) { return true; }
}

// --------------------------------------------------------------------------------------------------------------------

function streetContext(g, R) {
  let snapshot = null;
  try { snapshot = g.getKanoStreetRhythmSnapshot?.() || null; } catch (_) { /* optional */ }
  const minute = Number(snapshot?.minuteOfDay);
  const night = isNight(minute);
  const J = window.kanoSignals?.current?.() || null;
  let redQueue = 0;
  let jPhase = null;
  if (J) {
    try { jPhase = window.kanoSignals.phase(J.index); } catch (_) { jPhase = null; }
    if (jPhase?.state === 'red') redQueue = (g.s.traffic || []).filter((v) => v.direction !== -1 && (Number(v.speedKmh) || 0) < 2 && v.depth > 0 && v.depth < 0.45).length;
  }
  let crowdNearby = 0;
  for (const p of R?.pedestrians || []) {
    const z = Number(p.actor?.position?.z);
    if (p.actor?.visible && z > -45 && z < 8) crowdNearby += 1;
  }
  return {
    snapshot, night, J, jPhase, redQueue, crowdNearby,
    density: Number(snapshot?.density) || 1,
    jumuah: Boolean(snapshot?.isJumuahWindow),
    market: Boolean(window.kanoCityFlow?.marketAhead?.(g, 0.0)) && !night,
  };
}

function watchWarden(ctx) {
  const J = ctx.J;
  if (!J || !ctx.jPhase) return;
  const before = state.signal.get(J.index);
  state.signal.set(J.index, ctx.jPhase.state);
  if (state.signal.size > 6) state.signal.delete(state.signal.keys().next().value);
  const dKm = J.atKm - (Number(window.kanoGame?.s?.distance) || 0);
  if (before === 'red' && ctx.jPhase.state === 'green' && dKm > -0.05 && dKm < 0.2 && Math.random() < 0.45) {
    playWarden(Math.random() < 0.5 ? -1 : 1);
  }
}

function tick() {
  try {
    const g = game();
    const R = window.kanoRenderer;
    const a = audio();
    if (!g || g.state !== 'PLAY' || !g.s || !a || document.hidden) return;
    const ctx = contextOf(a);
    if (!ctx) return;

    // the warden's whistle is a 32 KB file: fetch it once the keke has arrived, so the first green light has it
    if (!a.whistleBuffer && !state.whistleAsked && kekeArrived() && !connectionIsThin()) {
      state.whistleAsked = true;
      try { a.whistle(); } catch (_) { /* optional: starts the one-time load */ }
    }

    const c = streetContext(g, R);
    watchWarden(c);

    // other drivers honk
    const perMinute = hornsPerMinute({ density: c.density, redQueue: c.redQueue, market: c.market, night: c.night, jumuah: c.jumuah });
    if (Math.random() < perMinute / 60) {
      const cars = (g.s.traffic || []).filter((v) => v.direction !== -1 && v.depth > 0.06 && v.depth < 0.9);
      const v = cars.length ? cars[Math.floor(Math.random() * cars.length)] : null;
      playDistantHorn(v
        ? { x: ((Number(v.lane) || 1) - 1) * 3, depth: v.depth }
        : { x: (Math.random() < 0.5 ? -1 : 1) * 5, depth: 0.5 });
    }

    // recorded layers, if any were added
    const levels = bedLevels({ market: c.market, crowdNearby: c.crowdNearby, density: c.density, night: c.night, jumuah: c.jumuah });
    state.lastLevels = levels;
    if (kekeArrived() && !connectionIsThin()) {
      for (const name of BED_NAMES) {
        ensureBed(ctx, name).then((bed) => {
          if (!bed || bed.failed) return;
          if (levels[name] > 0.05 && !bed.source) startBed(ctx, bed);
          if (bed.gain) {
            bed.level += (levels[name] - bed.level) * 0.35;
            bed.gain.gain.setTargetAtTime(bed.level * BED_VOLUME * duckFor(a), ctx.currentTime, 0.8);
          }
        }).catch(() => {});
      }
    }
  } catch (error) {
    state.errors += 1;
    if (state.errors === 1) console.warn('[Kano Run] Street sound skipped a step safely.', error);
  }
}

export function startCityAmbience() {
  if (state.started || typeof window === 'undefined') return;
  state.started = true;
  window.addEventListener('kano:traffic-honk', (event) => {
    try {
      const g = game();
      const a = audio();
      if (!g || g.state !== 'PLAY' || !a || document.hidden || isNight(Number(g.getKanoStreetRhythmSnapshot?.()?.minuteOfDay))) return;
      playDistantHorn({ x: event.detail?.x, depth: event.detail?.depth, gain: 0.4 });
    } catch (_) { /* optional */ }
  });
  setInterval(tick, 1000);
}

if (typeof window !== 'undefined') {
  window.kanoCityAmbience = {
    state,
    hornNow: (opts) => playDistantHorn({ ...opts }),
    wardenNow: (side = 1) => playWarden(side),
    tick,
  };
  startCityAmbience();
}
