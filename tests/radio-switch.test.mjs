import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The RADIO ON/OFF switch, the station picker in the pause menu and the HUD button all live in js/radio.js. For a while nothing
// imported that file, so none of them ever appeared. These tests make sure it is loaded, and that the switch does what it says.
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('main.js loads radio.js, and it is part of the start-up list', async () => {
  assert.match(read('js/main.js'), /^import '\.\/radio\.js';$/m);
  const { startupFiles } = await import('../scripts/generate-preload.mjs');
  assert.ok(startupFiles().includes('/js/radio.js'), 'radio.js must be in the start-up files');
});

test('the HUD has a RADIO ON/OFF button under the station pill, wired to the saved switch', () => {
  const hud = read('js/KanoRadioHud.js');
  assert.match(hud, /power\.id = 'kano-radio-hud-toggle'/);
  assert.match(hud, /window\.kanoRadioControls\.toggle\(\)/);
  assert.match(hud, /RADIO OFF/);
  assert.match(hud, / · OFF/, 'the pill says OFF too');
  assert.match(hud, /min-height:34px/, 'a thumb-sized button');
  // Only one place builds the HUD button.
  assert.doesNotMatch(read('js/radio.js'), /createElement\('button'\)[\s\S]{0,120}kano-radio-hud-toggle/);
});

test('the pause menu has a station picker and a power button', () => {
  const radio = read('js/radio.js');
  assert.match(radio, /kano-radio-station-select/);
  assert.match(radio, /power\.id = 'kano-radio-power'/);
});

test('the switch is remembered, and changing station while the radio is off switches it back on', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  globalThis.window = globalThis;
  globalThis.document = { readyState: 'complete', addEventListener() {}, removeEventListener() {}, getElementById: () => null, head: { append() {} },
    createElement: () => ({ style: {}, classList: { toggle() {}, contains: () => false }, append() {}, addEventListener() {}, setAttribute() {} }), body: {} };
  globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
  window.dispatchEvent = () => true;
  const warn = console.warn; console.warn = () => {};
  try {
    await import('../js/radio.js');
    const { save } = await import('../js/storage.js');
    const radio = window.kanoRadioControls;
    assert.ok(radio, 'window.kanoRadioControls is published');
    assert.equal(radio.powerOn(), true, 'the radio starts on');
    radio.toggle();
    assert.equal(radio.powerOn(), false);
    assert.equal(save.radioEnabled, false, 'the off switch is saved');
    const first = radio.current().name;
    radio.next();
    assert.equal(radio.powerOn(), true, 'CHANGE RADIO while off turns the radio on');
    assert.equal(save.radioEnabled, true);
    assert.notEqual(radio.current().name, first, 'and it moves to the next station');
    radio.toggle(); radio.toggle();
    assert.equal(radio.powerOn(), true);
  } finally { console.warn = warn; }
});

test('the per-frame label refresh only writes to the page when something changed', () => {
  const radio = read('js/radio.js');
  const body = radio.slice(radio.indexOf('function refreshLabels()'), radio.indexOf('function stopRadioInstance'));
  assert.match(body, /if \(button\.textContent !== text\)/);
  assert.doesNotMatch(body, /radio-label/, 'the HUD label is left to the game');
});
