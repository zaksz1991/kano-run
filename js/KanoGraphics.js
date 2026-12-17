/**
 * Graphics presets: picks LOW, MEDIUM, HIGH or ULTRA for this device, offers the choice in Settings,
 * and loads the heavy visual module (KanoVisualUpgrade.js) only when the preset needs it.
 *
 * This file is small and always loaded. On LOW (every weak phone) nothing else is downloaded or run, so the game
 * plays exactly as it did before this phase.
 *
 *   ?graphics=low|medium|high|ultra   in the address overrides everything for that visit (for testing)
 *   Settings > Graphics               Auto (the detected level) or a fixed level, saved on the device
 *
 * In Auto, a device that cannot hold about 24 frames per second steps down one level and remembers it, so the next
 * visit starts at the lower level straight away. Picking a level by hand clears that and is never overridden.
 */
import {
  LEVELS, PRESETS, detectTier, normaliseChoice, readChoice, readHardware, resolvePreset, stepDown, writeChoice,
} from './KanoGraphicsPresets.js';

export const CAP_KEY = 'kano-graphics-cap';
const ROW_ID = 'kano-graphics-row';
const SELECT_ID = 'graphics-select';

export const stats = { choice: 'auto', preset: 'low', detected: null, cap: 0, loaded: false, errors: [] };

/** `?graphics=ultra` → 'ultra'. Anything else → ''. */
export function queryOverride(search) {
  const match = /[?&]graphics=([a-z]+)/i.exec(String(search || ''));
  const value = match ? match[1].toLowerCase() : '';
  return LEVELS.includes(value) ? value : '';
}

export function readCap(storage = globalThis.localStorage) {
  try {
    const n = Number(storage?.getItem(CAP_KEY));
    return Number.isInteger(n) && n > 0 && n < LEVELS.length ? n : 0;
  } catch { return 0; }
}

export function writeCap(steps, storage = globalThis.localStorage) {
  try {
    if (steps > 0) storage?.setItem(CAP_KEY, String(steps));
    else storage?.removeItem(CAP_KEY);
  } catch { /* private mode */ }
}

const LABELS = { auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };

function buildRow() {
  const row = document.createElement('div');
  row.className = 'setting-row';
  row.id = ROW_ID;
  const label = document.createElement('label');
  label.htmlFor = SELECT_ID;
  label.textContent = 'Graphics';
  const select = document.createElement('select');
  select.id = SELECT_ID;
  for (const value of ['auto', ...LEVELS]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = LABELS[value];
    select.append(option);
  }
  row.append(label, select);
  return row;
}

function mountRow() {
  if (typeof document === 'undefined') return null;
  const existing = document.getElementById(ROW_ID);
  if (existing) return existing;
  const quality = document.getElementById('quality-select');
  const host = quality?.closest('.setting-row') || quality?.parentElement;
  const row = buildRow();
  if (host?.parentElement) { host.after(row); return row; }
  const menu = document.getElementById('menu-screen');
  const note = menu?.querySelector('.menu-settings-note');
  if (note) { note.insertAdjacentElement('beforebegin', row); return row; }
  return null;
}

export function installGraphics(webgl, getGame, env = {}) {
  const storage = env.storage ?? globalThis.localStorage;
  const search = env.search ?? globalThis.location?.search ?? '';
  const load = env.load ?? (() => import('./KanoVisualUpgrade.js'));

  const detected = detectTier(readHardware(webgl.getContext?.()));
  let choice = readChoice(storage);
  let cap = readCap(storage);
  const forced = queryOverride(search);
  let visual = null;
  let loading = null;
  let wanted = 'low';

  stats.detected = detected;

  const resolve = () => forced || resolvePreset(choice, detected, cap);

  async function ensureVisual() {
    if (visual) return visual;
    if (!loading) {
      loading = load().then((module) => {
        visual = module.createVisualUpgrade(webgl, getGame, { onStepDown });
        stats.loaded = true;
        return visual;
      }).catch((error) => {
        stats.errors.push(String(error?.message || error).slice(0, 140));
        loading = null;
        return null;
      });
    }
    return loading;
  }

  async function apply() {
    wanted = resolve();
    stats.choice = choice;
    stats.cap = cap;
    stats.preset = wanted;
    syncRow();
    if (wanted === 'low' && !visual) return wanted; // LOW never loads the visual module
    const v = await ensureVisual();
    if (!v) { stats.preset = 'low'; return 'low'; }
    v.apply(resolve()); // the newest choice, in case it changed while the module was loading
    return wanted;
  }

  function onStepDown(fps) {
    if (forced || choice !== 'auto' || stats.preset === 'low') return;
    cap += 1;
    writeCap(cap, storage);
    stats.lastStepDownFps = Math.round(fps);
    apply();
  }

  function set(next) {
    choice = normaliseChoice(next);
    cap = 0;
    writeChoice(choice, storage);
    writeCap(0, storage);
    return apply();
  }

  let row = null;
  function syncRow() {
    if (typeof document === 'undefined') return;
    const select = row?.querySelector('select') || document.getElementById(SELECT_ID);
    if (!select) return;
    const auto = select.querySelector('option[value="auto"]');
    if (auto) auto.textContent = `Auto (${LABELS[resolvePreset('auto', detected, cap)]})`;
    if (select.value !== choice) select.value = choice;
  }

  function attachRow() {
    row = mountRow();
    if (!row) return false;
    const select = row.querySelector('select');
    if (!select.dataset.kanoGraphics) {
      select.dataset.kanoGraphics = '1';
      select.addEventListener('change', () => { set(select.value); });
    }
    syncRow();
    return true;
  }

  if (typeof document !== 'undefined' && !attachRow()) {
    // Other modules build and move the settings rows; wait for the menu to exist.
    const observer = new MutationObserver(() => { if (attachRow()) observer.disconnect(); });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => observer.disconnect(), 60000);
  }

  const api = {
    get choice() { return choice; },
    get preset() { return stats.preset; },
    detected,
    stats,
    presets: PRESETS,
    set,
    apply,
    stepDown: () => onStepDown(0),
    get visual() { return visual; },
  };
  if (typeof window !== 'undefined') window.kanoGraphics = api;
  apply();
  return api;
}

export { stepDown };
