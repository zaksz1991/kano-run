/**
 * Accessibility settings and pure helpers (no DOM, so Node tests can import it).
 *
 * KanoAccessibility.js applies these to the page. Everything that decides a value
 * lives here: the allowed settings, what "auto" resolves to, the colour-blind
 * palettes (checked against Machado 2009 colour-vision simulations), the focus
 * order helpers, and the wording of screen-reader announcements.
 */

export const A11Y_STORAGE_KEY = 'kano.a11y.v1';

export const A11Y_DEFAULTS = Object.freeze({
  colorblind: 'off',   // off | redgreen | blueyellow
  contrast: 'auto',    // auto (follows the phone) | high | normal
  targets: 'standard', // standard | large
  motion: 'auto',      // auto (follows the phone) | reduce | full
  announce: 'on',      // on | off  (screen-reader status messages while driving)
});

export const A11Y_OPTIONS = Object.freeze({
  colorblind: ['off', 'redgreen', 'blueyellow'],
  contrast: ['auto', 'high', 'normal'],
  targets: ['standard', 'large'],
  motion: ['auto', 'reduce', 'full'],
  announce: ['on', 'off'],
});

export const A11Y_LABELS = Object.freeze({
  colorblind: { title: 'Colour-blind mode', off: 'Off', redgreen: 'Red-green (protanopia / deuteranopia)', blueyellow: 'Blue-yellow (tritanopia)' },
  contrast: { title: 'Contrast', auto: 'Automatic (follow my phone)', high: 'High contrast', normal: 'Normal' },
  targets: { title: 'Button size', standard: 'Standard', large: 'Large touch targets' },
  motion: { title: 'Motion', auto: 'Automatic (follow my phone)', reduce: 'Reduce motion', full: 'Full motion' },
  announce: { title: 'Spoken status messages', on: 'On', off: 'Off' },
});

export function sanitizeSettings(raw) {
  const out = { ...A11Y_DEFAULTS };
  if (raw && typeof raw === 'object') {
    for (const key of Object.keys(A11Y_OPTIONS)) {
      if (A11Y_OPTIONS[key].includes(raw[key])) out[key] = raw[key];
    }
  }
  return out;
}

/** What the page should actually do, given the player's choices and the phone's own settings. */
export function resolveEffective(settings, env = {}) {
  const s = sanitizeSettings(settings);
  return {
    colorblind: s.colorblind,
    highContrast: s.contrast === 'high' || (s.contrast === 'auto' && Boolean(env.prefersContrastMore)),
    largeTargets: s.targets === 'large',
    reducedMotion: s.motion === 'reduce' || (s.motion === 'auto' && Boolean(env.prefersReducedMotion)),
    announce: s.announce === 'on',
  };
}

/** The data-* attributes put on <html>; the stylesheet keys off these. */
export function htmlAttributes(effective) {
  return {
    'data-a11y-cb': effective.colorblind === 'off' ? null : effective.colorblind,
    'data-a11y-contrast': effective.highContrast ? 'high' : null,
    'data-a11y-targets': effective.largeTargets ? 'large' : null,
    'data-a11y-motion': effective.reducedMotion ? 'reduce' : null,
  };
}

/* ------------------------------------------------------------------ colour */

/**
 * Status colours used instead of green / amber / red when colour-blind mode is on.
 * Every pair is also told apart by shape or text in the stylesheet (stripes on meters,
 * ✔ / ▲ / ✖ marks on notices), because colour alone is never the only cue.
 */
export const COLORBLIND_PALETTES = Object.freeze({
  redgreen: Object.freeze({ good: '#56b4e9', warn: '#f0e442', bad: '#d55e00', info: '#cc79a7', goodText: '#a9dcf7', badText: '#ffb27a' }),
  blueyellow: Object.freeze({ good: '#00b894', warn: '#ffd23f', bad: '#e0245e', info: '#8fa8ff', goodText: '#8cf0d5', badText: '#ff9fbc' }),
});

/** Colours of the pick-up / drop-off / fuel markers (3D pads, bays and the floating tags) in colour-blind mode. */
export const ZONE_COLORS = Object.freeze({
  redgreen: Object.freeze({ pickup: '#5b8cff', drop: '#e69f00', fuel: '#ffffff' }),
  blueyellow: Object.freeze({ pickup: '#5b8cff', drop: '#e69f00', fuel: '#ffffff' }),
});

const MACHADO = {
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
export const COLOR_VISION_TYPES = Object.freeze(Object.keys(MACHADO));

export function hexToRgb(hex) {
  const h = String(hex).replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const toLinear = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const fromLinear = (v) => { v = Math.min(1, Math.max(0, v)); return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055); };

/** How a colour looks to someone with the given colour-vision type. */
export function simulateColorVision(rgb, type) {
  const m = MACHADO[type];
  if (!m) return rgb.slice();
  const lin = rgb.map(toLinear);
  return m.map((row) => fromLinear(row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2]));
}

export function rgbToLab(rgb) {
  const [r, g, b] = rgb.map(toLinear);
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

export function deltaE(a, b) {
  const la = rgbToLab(a), lb = rgbToLab(b);
  return Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]);
}

/** Smallest colour difference between any two status colours, as seen with `type` vision. */
export function paletteSeparation(palette, type) {
  const keys = ['good', 'warn', 'bad'];
  let min = Infinity;
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const a = simulateColorVision(hexToRgb(palette[keys[i]]), type);
      const b = simulateColorVision(hexToRgb(palette[keys[j]]), type);
      min = Math.min(min, deltaE(a, b));
    }
  }
  return min;
}

/** Smallest difference between the pick-up, drop-off and fuel marker colours for a vision type. */
export function zoneSeparation(zone, type) {
  const keys = ['pickup', 'drop', 'fuel'];
  let min = Infinity;
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      min = Math.min(min, deltaE(simulateColorVision(hexToRgb(zone[keys[i]]), type), simulateColorVision(hexToRgb(zone[keys[j]]), type)));
    }
  }
  return min;
}

/* ---------------------------------------------------------------- contrast */

export function relativeLuminance(rgb) {
  const [r, g, b] = rgb.map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastRatio(a, b) {
  const l1 = relativeLuminance(a), l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/* ------------------------------------------------------------------- focus */

/** Next index when Tab / Shift+Tab is pressed inside a trapped layer. -1 means "no focusables". */
export function nextFocusIndex(count, current, backwards) {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return backwards ? count - 1 : 0;
  return backwards ? (current - 1 + count) % count : (current + 1) % count;
}

/**
 * Which open layer owns the keyboard. `layers` is in page order: [{ id, kind }] where
 * kind is 'base' (the start screen), 'panel' (garage, menu, help...) or 'dialog'
 * (event cards, which need an answer). Dialogs beat panels, panels beat the base screen,
 * and a later one beats an earlier one of the same kind.
 */
export function topLayer(layers) {
  const rank = { base: 0, panel: 1, dialog: 2 };
  let best = null;
  layers.forEach((layer, index) => {
    const r = rank[layer.kind] ?? 1;
    if (!best || r > best.r || (r === best.r && index >= best.i)) best = { r, i: index, layer };
  });
  return best ? best.layer : null;
}

/** Screens that can be dismissed with Escape. The start screen, run report and event cards cannot. */
export function escapeCloses(layer) {
  return Boolean(layer) && layer.kind === 'panel' && layer.id !== 'over-screen';
}

/* ----------------------------------------------------------- announcements */

const num = (v) => { const n = Number(String(v).replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : null; };

export function readStatus(read) {
  return {
    speed: num(read('speed')), fuel: num(read('fuel')), condition: num(read('condition')),
    pax: num(read('pax')), capacity: num(read('capacity')), score: num(read('score')),
    distance: num(read('distance')),
    route: String(read('route-label') || '').trim(), level: String(read('level-label') || '').trim(),
    status: String(read('status-label') || '').trim(), mission: String(read('mission-label') || '').trim(),
  };
}

export const FUEL_WARN = 25;
export const FUEL_CRITICAL = 10;
export const CONDITION_WARN = 40;

/** Messages worth speaking when the status moves from `prev` to `next` (threshold crossings, boarding, level). */
export function announcementsFor(prev, next) {
  const out = [];
  if (!prev || !next) return out;
  if (prev.fuel != null && next.fuel != null) {
    if (prev.fuel > FUEL_CRITICAL && next.fuel <= FUEL_CRITICAL) out.push(`Fuel critical, ${Math.round(next.fuel)} percent. Find a fuel pad.`);
    else if (prev.fuel > FUEL_WARN && next.fuel <= FUEL_WARN) out.push(`Fuel low, ${Math.round(next.fuel)} percent.`);
  }
  if (prev.condition != null && next.condition != null && prev.condition > CONDITION_WARN && next.condition <= CONDITION_WARN) {
    out.push(`Keke condition low, ${Math.round(next.condition)} percent.`);
  }
  if (prev.pax != null && next.pax != null && prev.pax !== next.pax) {
    const cap = next.capacity != null ? ` of ${next.capacity}` : '';
    out.push(next.pax > prev.pax ? `Passenger boarded. ${next.pax}${cap} aboard.` : `Passenger dropped off. ${next.pax}${cap} aboard.`);
  }
  if (prev.level && next.level && prev.level !== next.level) out.push(`${next.level.toLowerCase().replace(/^./, (c) => c.toUpperCase())} reached.`);
  return out;
}

/** The "read my status" message (press I while driving). */
export function statusSummary(s) {
  const parts = [];
  if (s.speed != null) parts.push(`Speed ${Math.round(s.speed)} kilometres per hour`);
  if (s.fuel != null) parts.push(`Fuel ${Math.round(s.fuel)} percent`);
  if (s.condition != null) parts.push(`Keke condition ${Math.round(s.condition)} percent`);
  if (s.pax != null) parts.push(`${s.pax}${s.capacity != null ? ` of ${s.capacity}` : ''} passengers aboard`);
  if (s.score != null) parts.push(`Score ${Math.round(s.score)}`);
  if (s.route) parts.push(`Route: ${s.route}`);
  return parts.join('. ') + '.';
}
