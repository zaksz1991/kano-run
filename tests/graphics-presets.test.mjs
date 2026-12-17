import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  LEVELS, PRESETS, detectTier, normaliseChoice, resolvePreset, stepDown, readHardware,
} from '../js/KanoGraphicsPresets.js';
import { installGraphics, queryOverride, readCap, writeCap, CAP_KEY } from '../js/KanoGraphics.js';
import { nightFactor, lightDirection, skyColours, approach } from '../js/KanoVisualUpgrade.js';

globalThis.window ??= {};
const src = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const memory = () => {
  const data = new Map();
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
};

test('LOW changes nothing; every step up only adds work', () => {
  const low = PRESETS.low;
  assert.equal(low.sky || low.smooth || low.sunPath || low.materials || low.bloom || low.ao, false);
  assert.equal(low.reflections, 0);
  assert.equal(low.shadows, 0);
  assert.equal(low.pixelRatioMax, 0);
  // each level keeps what the one below turned on
  for (let i = 1; i < LEVELS.length; i += 1) {
    const below = PRESETS[LEVELS[i - 1]];
    const here = PRESETS[LEVELS[i]];
    for (const key of ['sky', 'smooth', 'sunPath', 'materials', 'bloom', 'ao']) assert.ok(!below[key] || here[key], `${LEVELS[i]} keeps ${key}`);
    for (const key of ['reflections', 'shadows']) assert.ok(here[key] >= below[key], `${LEVELS[i]} keeps ${key}`);
  }
  assert.ok(PRESETS.ultra.bloom && PRESETS.ultra.ao && PRESETS.high.shadows > 0 && !PRESETS.medium.shadows);
});

test('weak phones are detected as LOW, strong phones and desktops higher', () => {
  const phone = (gpu, cores = 8, memoryGB = 4) => detectTier({ gpu, cores, memoryGB, phone: true }).tier;
  assert.equal(phone('Mali-G52 MC2'), 'low'); // the phones this game is tuned for
  assert.equal(phone('Mali-G57 MC2'), 'low');
  assert.equal(phone('Adreno (TM) 619'), 'low');
  assert.equal(phone('Mali-G72 MP3'), 'medium');
  assert.equal(phone('Adreno (TM) 650'), 'medium');
  assert.equal(phone('Mali-G78 MP14', 8, 8), 'high');
  assert.equal(phone('Apple GPU', 6), 'medium');
  assert.equal(phone('Some Unknown GPU', 4, 2), 'low');
  assert.equal(detectTier({ gpu: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))', phone: false }).tier, 'low');
  const desktop = (gpu, cores = 8, memoryGB = 8) => detectTier({ gpu, cores, memoryGB, phone: false }).tier;
  assert.equal(desktop('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)'), 'ultra');
  assert.equal(desktop('ANGLE (Intel, Intel(R) UHD Graphics 620)', 4, 4), 'medium');
  assert.equal(desktop('ANGLE (NVIDIA, NVIDIA GeForce GTX 1050 Ti)'), 'high');
});

test('the saved choice, the detected tier and step-downs combine correctly', () => {
  assert.equal(normaliseChoice('ULTRA'), 'ultra');
  assert.equal(normaliseChoice('3d'), 'auto'); // old values from the previous Rendering setting mean auto
  assert.equal(normaliseChoice(undefined), 'auto');
  assert.equal(resolvePreset('auto', { tier: 'high' }), 'high');
  assert.equal(resolvePreset('auto', { tier: 'high' }, 1), 'medium');
  assert.equal(resolvePreset('auto', { tier: 'medium' }, 9), 'low'); // never below LOW
  assert.equal(resolvePreset('ultra', { tier: 'low' }, 3), 'ultra'); // a hand-picked level is never lowered
  assert.equal(stepDown('low'), 'low');
  assert.equal(queryOverride('?v=2&graphics=High'), 'high');
  assert.equal(queryOverride('?graphics=extreme'), '');
});

test('readHardware tells phones from desktops', () => {
  const gl = { getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }), getParameter: () => 'Mali-G52' };
  const phone = readHardware(gl, { userAgent: 'Mozilla/5.0 (Linux; Android 11; Infinix) Mobile Safari', hardwareConcurrency: 8, deviceMemory: 2, maxTouchPoints: 5 }, { width: 360, height: 780 });
  assert.deepEqual([phone.gpu, phone.phone, phone.cores, phone.memoryGB], ['Mali-G52', true, 8, 2]);
  const desk = readHardware(null, { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome', hardwareConcurrency: 12, maxTouchPoints: 0 }, { width: 1920, height: 1080 });
  assert.equal(desk.phone, false);
});

test('LOW never loads the visual module; a higher level loads it once and applies it', async () => {
  let loads = 0;
  const applied = [];
  const load = async () => { loads += 1; return { createVisualUpgrade: () => ({ apply: (n) => applied.push(n), stats: {} }) }; };
  const webgl = { getContext: () => ({ getExtension: () => null, getParameter: () => 'Mali-G52' }) };
  const phone = { userAgent: 'Android Mobile' };
  Object.defineProperty(globalThis, 'navigator', { value: phone, configurable: true });
  const api = installGraphics(webgl, () => ({}), { storage: memory(), search: '', load });
  await api.apply();
  assert.equal(api.preset, 'low');
  assert.equal(loads, 0, 'a LOW phone downloads nothing extra');
  await api.set('high');
  await api.set('ultra');
  assert.equal(loads, 1);
  assert.deepEqual(applied.slice(-2), ['high', 'ultra']);
  await api.set('low');
  assert.equal(applied.at(-1), 'low', 'going back to LOW turns every effect off');
});

test('a device that cannot keep up steps down and remembers it; a hand-picked level is left alone', async () => {
  const storage = memory();
  const applied = [];
  const load = async (opts) => ({ createVisualUpgrade: (_w, _g, o) => { load.onStepDown = o.onStepDown; return { apply: (n) => applied.push(n), stats: {} }; } });
  const webgl = { getContext: () => ({ getExtension: () => null, getParameter: () => 'NVIDIA GeForce RTX 3060' }) };
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Windows Chrome', hardwareConcurrency: 12, deviceMemory: 8 }, configurable: true });
  const api = installGraphics(webgl, () => ({}), { storage, search: '', load });
  await api.apply();
  assert.equal(api.preset, 'ultra');
  load.onStepDown(15);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(api.preset, 'high');
  assert.equal(readCap(storage), 1, 'the lower level is remembered for the next visit');
  await api.set('ultra');
  assert.equal(readCap(storage), 0, 'choosing a level by hand clears it');
  load.onStepDown(10);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(api.preset, 'ultra', 'a hand-picked level is never lowered');
  writeCap(2, storage);
  assert.equal(storage.getItem(CAP_KEY), '2');
});

test('the sun follows the clock and the sky follows the fog', () => {
  assert.equal(nightFactor(12 * 60), 0);
  assert.equal(nightFactor(23 * 60), 1);
  assert.ok(nightFactor(19 * 60) > 0 && nightFactor(19 * 60) < 1);
  const noon = lightDirection(12 * 60);
  const dusk = lightDirection(18.5 * 60);
  const dawn = lightDirection(6.5 * 60);
  assert.ok(noon.y > 0.8, 'high at noon');
  assert.ok(dusk.y < noon.y && dawn.y < noon.y, 'lower at dawn and dusk');
  assert.ok(dusk.y > 0.2 && dawn.y > 0.2, 'never so low that the road goes dark');
  assert.ok(dawn.x > 0 && dusk.x < 0, 'rises on one side, sets on the other');
  assert.ok(noon.z > 0 && dusk.z > 0 && dawn.z > 0, 'always lights the faces turned to the player');
  const fog = new THREE.Color(0x8ccde5);
  const out = skyColours(fog, new THREE.Color(0x6fa0cc), 0, 0);
  assert.ok(out.horizon.equals(fog), 'the horizon is exactly the fog colour, so the road fades into the sky without a seam');
  assert.ok(approach(0, 1, 0.5, 1) > 0 && approach(0, 1, 0.5, 1) < 1);
});

test('the shadow depth shaders can compile with the curved-world patch', () => {
  const curved = src('js/KanoCurvedWorld.js');
  assert.match(curved, /ShaderLib\.depth, THREE\.ShaderLib\.distanceRGBA/);
  assert.match(curved, /uniform float kanoShift/);
  assert.match(curved, /isMeshDepthMaterial \|\| this\?\.isMeshDistanceMaterial/);
});

test('graphics is wired in cheaply: small loader at start-up, heavy module on demand', () => {
  assert.match(src('js/renderer3d.js'), /installGraphics\(this\.renderer, \(\) => this\)/);
  assert.match(src('js/KanoGraphics.js'), /import\('\.\/KanoVisualUpgrade\.js'\)/);
  const preload = src('kano-preload.js');
  assert.match(preload, /KanoGraphics\.js/);
  assert.doesNotMatch(preload, /KanoVisualUpgrade\.js/, 'LOW phones never download the visual module');
});
