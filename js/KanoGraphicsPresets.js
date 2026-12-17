/**
 * Graphics presets: LOW, MEDIUM, HIGH, ULTRA, and the hardware detection that picks one.
 *
 * LOW is the game exactly as it plays today (the look every phone has been tuned for), so a weak phone
 * never gets slower by being offered more. Every step up adds visual work and nothing else:
 *
 *   LOW     as before
 *   MEDIUM  gradient sky, smooth day/night blending, sun that follows the clock, reflections on vehicles and glass
 *   HIGH    + shadows from the sun, reflections on buildings and wet roads, richer road and building surfaces
 *   ULTRA   + bloom, ambient occlusion, bigger shadow map, sharper resolution
 *
 * Pure functions only (no DOM, no three.js) so the choice can be tested without a browser.
 */

export const STORAGE_KEY = 'kano-graphics';
export const LEVELS = ['low', 'medium', 'high', 'ultra'];

export const PRESETS = {
  low: {
    label: 'Low',
    sky: false, smooth: false, sunPath: false,
    reflections: 0, // 0 none, 1 vehicles + glass, 2 + buildings + wet road
    materials: false,
    shadows: 0, // shadow map size, 0 = off
    bloom: false, ao: false,
    pixelRatioMax: 0, // 0 = leave resolution to the game's own governors
  },
  medium: {
    label: 'Medium',
    sky: true, smooth: true, sunPath: true,
    reflections: 1,
    materials: true,
    shadows: 0,
    bloom: false, ao: false,
    pixelRatioMax: 0,
  },
  high: {
    label: 'High',
    sky: true, smooth: true, sunPath: true,
    reflections: 2,
    materials: true,
    shadows: 1024,
    bloom: false, ao: false,
    pixelRatioMax: 0,
  },
  ultra: {
    label: 'Ultra',
    sky: true, smooth: true, sunPath: true,
    reflections: 2,
    materials: true,
    shadows: 2048,
    bloom: true, ao: true,
    pixelRatioMax: 2,
  },
};

const clampLevel = (level) => Math.max(0, Math.min(LEVELS.length - 1, level));
export const levelIndex = (name) => Math.max(0, LEVELS.indexOf(name));

/** One step down from a preset (never below LOW). */
export function stepDown(name, steps = 1) {
  return LEVELS[clampLevel(levelIndex(name) - steps)];
}

const SOFTWARE = /SwiftShader|llvmpipe|softpipe|Software|Microsoft Basic Render/i;

// Phone and tablet chips, weakest to strongest. The strings come from WEBGL_debug_renderer_info.
const PHONE_LOW = /Mali-(T\d|4\d\d|G3\d|G5[0-2]\b|G57\b)|Mali[- ]?(400|450)|Adreno[^0-9]{0,8}(2\d\d|3\d\d|4\d\d|5\d\d|61\d|62\d)\b|PowerVR|Apple A([6-9]|1[01])\b/i;
const PHONE_HIGH = /Mali-G(7[6-9]|[89]\d\d)|Immortalis|Adreno[^0-9]{0,8}7\d\d|Apple A(1[5-9]|[2-9]\d)\b|Apple M\d/i;
const PHONE_MID = /Mali-G(5[3-9]|6\d|7[0-5])|Adreno[^0-9]{0,8}6[3-9]\d|Apple A1[2-4]\b/i;

const DESKTOP_ULTRA = /RTX|Apple M\d|Radeon RX (5[7-9]\d\d|6\d\d\d|7\d\d\d|9\d\d\d)|GeForce GTX 1(0[7-8]\d|6[6-9]\d)|Arc[^a-z]{0,3}A[57]\d\d/i;
const DESKTOP_MEDIUM = /Intel[^a-z]{0,6}(HD|UHD|Graphics)(?!.*Xe)|Intel\(R\) (HD|UHD)|Radeon\(TM\) Graphics|Radeon Vega [3-9] |Mesa Intel/i;

/**
 * Pick a preset from what the browser tells us.
 * info: { gpu, cores, memoryGB, phone, width, height }
 */
export function detectTier(info = {}) {
  const gpu = String(info.gpu || '');
  const cores = Number(info.cores) || 4;
  const memory = Number(info.memoryGB) || 0; // 0 = the browser does not say
  const phone = Boolean(info.phone);

  if (SOFTWARE.test(gpu)) return { tier: 'low', reason: 'software renderer' };

  if (phone) {
    if (PHONE_LOW.test(gpu)) return { tier: 'low', reason: 'entry-level phone GPU' };
    if (PHONE_HIGH.test(gpu)) return { tier: cores >= 8 && (memory === 0 || memory >= 6) ? 'high' : 'medium', reason: 'flagship phone GPU' };
    if (PHONE_MID.test(gpu)) return { tier: memory && memory <= 3 ? 'low' : 'medium', reason: 'mid-range phone GPU' };
    // Safari reports just "Apple GPU" without a model. Every iPhone since the A11 has six cores; older ones have two.
    if (/Apple GPU/i.test(gpu)) return cores >= 6 ? { tier: 'medium', reason: 'iPhone' } : { tier: 'low', reason: 'older iPhone' };
    // Unknown chip: judge by memory and cores.
    if ((memory && memory <= 3) || cores <= 4) return { tier: 'low', reason: 'phone with little memory or few cores' };
    if (cores >= 8 && memory >= 6) return { tier: 'medium', reason: 'phone with plenty of memory' };
    return { tier: 'low', reason: 'phone, GPU not recognised' };
  }

  if (DESKTOP_ULTRA.test(gpu)) return { tier: 'ultra', reason: 'powerful graphics card' };
  if (DESKTOP_MEDIUM.test(gpu)) return { tier: cores >= 8 && memory >= 8 ? 'high' : 'medium', reason: 'integrated graphics' };
  if (/NVIDIA|GeForce|Radeon|AMD|Quadro|Intel.*Xe|Iris Xe|Arc/i.test(gpu)) return { tier: 'high', reason: 'dedicated graphics' };
  // Unknown desktop GPU.
  if (cores >= 8 && memory >= 8) return { tier: 'high', reason: 'desktop, GPU not recognised' };
  return { tier: 'medium', reason: 'desktop, GPU not recognised' };
}

/** The saved choice is 'auto' or one of LEVELS. Anything else (including old values) means auto. */
export function normaliseChoice(value) {
  const v = String(value || '').toLowerCase();
  return LEVELS.includes(v) ? v : 'auto';
}

/** What actually runs: the player's choice, or the detected tier for 'auto', lowered by any auto step-down. */
export function resolvePreset(choice, detected, autoStepDowns = 0) {
  const c = normaliseChoice(choice);
  if (c !== 'auto') return c;
  return stepDown(detected?.tier || 'low', autoStepDowns);
}

export function readChoice(storage = globalThis.localStorage) {
  try { return normaliseChoice(storage?.getItem(STORAGE_KEY)); } catch { return 'auto'; }
}

export function writeChoice(choice, storage = globalThis.localStorage) {
  try { storage?.setItem(STORAGE_KEY, normaliseChoice(choice)); } catch { /* private mode */ }
}

/** Read the facts detectTier needs from the browser. gl is optional: a WebGL context to ask for the GPU name. */
export function readHardware(gl, nav = globalThis.navigator, scr = globalThis.screen) {
  let gpu = '';
  try {
    const ext = gl?.getExtension?.('WEBGL_debug_renderer_info');
    gpu = String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl?.getParameter?.(gl.RENDERER) || '');
  } catch { /* the browser hides it */ }
  const ua = String(nav?.userAgent || '');
  const width = Number(scr?.width) || 0;
  const height = Number(scr?.height) || 0;
  const phone = /Mobi|Android|iPhone|iPad|iPod/i.test(ua) || ((nav?.maxTouchPoints || 0) > 1 && Math.min(width, height) < 900);
  return {
    gpu,
    cores: Number(nav?.hardwareConcurrency) || 4,
    memoryGB: Number(nav?.deviceMemory) || 0,
    phone,
    width,
    height,
  };
}
