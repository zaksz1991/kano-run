import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';
import * as core from '../js/KanoA11yCore.mjs';

const html = readFileSync('index.html', 'utf8');
const read = (p) => readFileSync(p, 'utf8');
const BG = [10, 21, 32]; // #0a1520, the colour behind panel text

/* --------------------------------------------------------------- settings */

test('settings fall back to safe defaults and ignore junk', () => {
  assert.deepEqual(core.sanitizeSettings(null), core.A11Y_DEFAULTS);
  assert.deepEqual(core.sanitizeSettings({ colorblind: 'purple', contrast: 7, targets: 'large' }), { ...core.A11Y_DEFAULTS, targets: 'large' });
  assert.equal(core.sanitizeSettings('x').motion, 'auto');
});

test('"auto" follows the phone, an explicit choice wins', () => {
  assert.equal(core.resolveEffective({}, { prefersContrastMore: true }).highContrast, true);
  assert.equal(core.resolveEffective({ contrast: 'normal' }, { prefersContrastMore: true }).highContrast, false);
  assert.equal(core.resolveEffective({ contrast: 'high' }, {}).highContrast, true);
  assert.equal(core.resolveEffective({}, { prefersReducedMotion: true }).reducedMotion, true);
  assert.equal(core.resolveEffective({ motion: 'full' }, { prefersReducedMotion: true }).reducedMotion, false);
  assert.equal(core.resolveEffective({ motion: 'reduce' }, {}).reducedMotion, true);
  assert.equal(core.resolveEffective({ targets: 'large' }, {}).largeTargets, true);
});

test('the snippet in index.html <head> sets exactly the attributes the module would', () => {
  const m = html.match(/<script>\/\* Saved accessibility choices[\s\S]*?<\/script>/);
  assert.ok(m, 'early settings snippet is in the head');
  const code = m[0].replace(/^<script>/, '').replace(/<\/script>$/, '');
  const grid = [];
  for (const colorblind of core.A11Y_OPTIONS.colorblind) for (const contrast of core.A11Y_OPTIONS.contrast) for (const targets of core.A11Y_OPTIONS.targets) for (const motion of core.A11Y_OPTIONS.motion) grid.push({ colorblind, contrast, targets, motion });
  for (const saved of [...grid, null, { colorblind: 'junk', contrast: 'junk', motion: 'junk' }]) {
    for (const env of [{}, { prefersContrastMore: true }, { prefersReducedMotion: true }, { prefersContrastMore: true, prefersReducedMotion: true }]) {
      const attrs = {};
      const sandbox = {
        window: { matchMedia: (q) => ({ matches: q.includes('contrast') ? Boolean(env.prefersContrastMore) : Boolean(env.prefersReducedMotion) }) },
        matchMedia: (q) => ({ matches: q.includes('contrast') ? Boolean(env.prefersContrastMore) : Boolean(env.prefersReducedMotion) }),
        localStorage: { getItem: () => (saved ? JSON.stringify(saved) : null) },
        document: { documentElement: { setAttribute: (k, v) => { attrs[k] = v; } } },
        JSON,
      };
      vm.runInNewContext(code, sandbox);
      const want = {};
      for (const [k, v] of Object.entries(core.htmlAttributes(core.resolveEffective(saved, env)))) if (v != null) want[k] = v;
      assert.deepEqual(attrs, want, JSON.stringify({ saved, env }));
    }
  }
});

/* ------------------------------------------------------------ colour-blind */

test('colour-blind status colours stay apart under the simulated vision types', () => {
  assert.ok(core.paletteSeparation(core.COLORBLIND_PALETTES.redgreen, 'protanopia') >= 30);
  assert.ok(core.paletteSeparation(core.COLORBLIND_PALETTES.redgreen, 'deuteranopia') >= 30);
  assert.ok(core.paletteSeparation(core.COLORBLIND_PALETTES.blueyellow, 'tritanopia') >= 40);
  // The game's original green / amber / red are too close for protanopia: this is why the mode exists.
  assert.ok(core.paletteSeparation({ good: '#28c4a5', warn: '#f5c542', bad: '#e98d86' }, 'protanopia') < 15);
});

test('pick-up, drop-off and fuel markers stay apart for every vision type', () => {
  for (const mode of Object.keys(core.ZONE_COLORS)) {
    for (const type of core.COLOR_VISION_TYPES) assert.ok(core.zoneSeparation(core.ZONE_COLORS[mode], type) >= 40, `${mode} ${type}`);
  }
});

test('colour-blind notice text is readable on the panel colour', () => {
  for (const pal of Object.values(core.COLORBLIND_PALETTES)) {
    for (const key of ['goodText', 'badText']) assert.ok(core.contrastRatio(core.hexToRgb(pal[key]), BG) >= 4.5, key);
  }
});

/* ------------------------------------------------------------- focus logic */

test('Tab wraps inside the open layer and recaptures stray focus', () => {
  assert.equal(core.nextFocusIndex(0, 0, false), -1);
  assert.equal(core.nextFocusIndex(3, 2, false), 0);
  assert.equal(core.nextFocusIndex(3, 0, true), 2);
  assert.equal(core.nextFocusIndex(3, 1, false), 2);
  assert.equal(core.nextFocusIndex(3, -1, false), 0);
  assert.equal(core.nextFocusIndex(3, -1, true), 2);
});

test('the keyboard belongs to the top layer: dialogs, then panels, then the start screen', () => {
  const start = { id: 'start-screen', kind: 'base' };
  const garage = { id: 'garage-screen', kind: 'panel' };
  const menu = { id: 'menu-screen', kind: 'panel' };
  const card = { id: 'event-card', kind: 'dialog' };
  assert.equal(core.topLayer([]), null);
  assert.equal(core.topLayer([start]).id, 'start-screen');
  assert.equal(core.topLayer([start, garage]).id, 'garage-screen');
  assert.equal(core.topLayer([garage, start]).id, 'garage-screen');
  assert.equal(core.topLayer([menu, garage]).id, 'garage-screen');
  assert.equal(core.topLayer([garage, card, menu]).id, 'event-card');
  assert.equal(core.escapeCloses(garage), true);
  assert.equal(core.escapeCloses(start), false);
  assert.equal(core.escapeCloses(card), false);
  assert.equal(core.escapeCloses({ id: 'over-screen', kind: 'panel' }), false);
});

/* ------------------------------------------------------------ announcements */

test('status announcements fire on threshold crossings, not on every tick', () => {
  const base = { fuel: 40, condition: 90, pax: 0, capacity: 5, level: 'LEVEL 1' };
  assert.deepEqual(core.announcementsFor(base, { ...base, fuel: 39 }), []);
  assert.match(core.announcementsFor(base, { ...base, fuel: 24 })[0], /Fuel low, 24 percent/);
  assert.match(core.announcementsFor({ ...base, fuel: 26 }, { ...base, fuel: 25 })[0], /Fuel low, 25 percent/);
  assert.deepEqual(core.announcementsFor({ ...base, fuel: 25 }, { ...base, fuel: 24 }), []);
  assert.deepEqual(core.announcementsFor({ ...base, fuel: 24 }, { ...base, fuel: 23 }), []);
  assert.match(core.announcementsFor({ ...base, fuel: 12 }, { ...base, fuel: 9 })[0], /Fuel critical/);
  assert.match(core.announcementsFor(base, { ...base, condition: 39 })[0], /condition low/);
  assert.match(core.announcementsFor(base, { ...base, pax: 1 })[0], /Passenger boarded\. 1 of 5 aboard/);
  assert.match(core.announcementsFor({ ...base, pax: 2 }, { ...base, pax: 1 })[0], /Passenger dropped off\. 1 of 5/);
  assert.match(core.announcementsFor(base, { ...base, level: 'LEVEL 2' })[0], /Level 2 reached/);
  assert.deepEqual(core.announcementsFor(null, base), []);
});

test('the I-key summary reads out the important numbers', () => {
  const text = core.statusSummary(core.readStatus((id) => ({ speed: '34', fuel: '62', condition: '88', pax: '2', capacity: '5', score: '420', 'route-label': 'Sabon Gari → looking for fares' }[id])));
  assert.match(text, /Speed 34 kilometres per hour/);
  assert.match(text, /Fuel 62 percent/);
  assert.match(text, /2 of 5 passengers aboard/);
  assert.match(text, /Score 420/);
  assert.match(text, /Route: Sabon Gari/);
});

/* ------------------------------------------------------------- static page */

test('pinch-zoom is never switched off (WCAG 1.4.4)', () => {
  const viewport = html.match(/<meta name="viewport" content="([^"]*)"/)[1];
  assert.doesNotMatch(viewport, /user-scalable\s*=\s*(no|0)|maximum-scale/i);
  const lock = read('js/KanoScreenLock.js');
  const content = lock.match(/const content = '([^']*)'/)[1];
  assert.doesNotMatch(content, /user-scalable|maximum-scale/i);
  assert.match(lock, /onDrivingSurface/);
});

test('screens, dialogs and close buttons have names and roles', () => {
  for (const id of ['start-screen', 'menu-screen', 'garage-screen', 'over-screen', 'help-screen', 'event-card']) {
    const tag = html.match(new RegExp(`<section[^>]*id="${id}"[^>]*>`))[0];
    assert.match(tag, /role="(dialog|region)"/, id);
    assert.match(tag, /aria-(label|labelledby)=/, id);
  }
  for (const btn of html.match(/<button[^>]*class="close-x"[^>]*>/g)) assert.match(btn, /aria-label="Close/, btn);
  assert.match(html, /<canvas id="game-canvas" role="img" aria-label="[^"]{20,}"/);
  assert.match(html, /<a class="skip-link" href="#app">/);
  assert.match(html, /id="kano-a11y-live"[^>]*aria-live="polite"/);
});

test('the driving HUD is not a live region (it changes every frame)', () => {
  const hud = html.match(/<section class="hud"[^>]*>/)[0];
  assert.doesNotMatch(hud, /aria-live/);
});

test('ids are unique in index.html and across the life modules that used to clash', () => {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
  const files = readdirSync('js').filter((f) => f.endsWith('.js'));
  const owners = (literal) => files.filter((f) => read(`js/${f}`).includes(literal));
  assert.deepEqual(owners('id="kcp-notice"'), ['KanoNorthernDriverCareerProgressionUpgrade.js']);
  assert.deepEqual(owners('id="kds-notice"'), ['KanoNorthernDriverSocialDramaUpgrade.js']);
  assert.deepEqual(owners('id="kds-history"').sort(), ['KanoNorthernDriverSocialDramaUpgrade.js']);
  assert.deepEqual(owners('id="kds-title"'), ['KanoNorthernDriverSocialDramaUpgrade.js']);
  assert.deepEqual(owners("id = 'kfe-style'"), []);
  assert.ok(!read('js/KanoNorthernDriverFestivalEconomyUpgrade.js').includes("'kfe-style'"));
  assert.ok(!read('js/KanoNorthernDriverFuelEconomyUpgrade.js').includes("style.id = 'kfe-style'"));
});

test('the settings layer loads after the keke, the stylesheet is linked, and the modes exist in CSS', () => {
  assert.match(html, /a11y\.src = '\/js\/KanoAccessibility\.js'/);
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(links.includes('/css/kano-accessibility.css'));
  assert.ok(links.indexOf('/css/kano-accessibility.css') < links.indexOf('/css/kano-title-screen.css'));
  const css = read('css/kano-accessibility.css');
  for (const rule of ['data-a11y-cb', 'data-a11y-contrast="high"', 'data-a11y-targets="large"', 'data-a11y-motion="reduce"', ':focus-visible', 'forced-colors', '.skip-link', '.sr-only']) assert.ok(css.includes(rule), rule);
  assert.ok(!/maximum-scale/.test(css));
});

test('colour-blind mode reaches the 3D markers and the floating tags', () => {
  assert.match(read('js/renderer3d.js'), /globalThis\.kanoA11y\?\.zoneColors\?\.pads/);
  assert.match(read('js/renderer3d.js'), /globalThis\.kanoA11y\?\.reducedMotion \? 0/);
  assert.match(read('js/KanoZoneTags.js'), /dataset\.kind = it\.kind\.k/);
});

test('the game keys do not swallow keys typed inside menus and dialogs', async () => {
  if (typeof globalThis.Element === 'undefined') globalThis.Element = class {};
  const { Controls } = await import('../js/controls.js');
  const make = (hits) => Object.assign(new globalThis.Element(), { closest: (sel) => (hits.some((h) => sel.includes(h)) ? {} : null) });
  const probe = (target, key) => Controls.prototype.isUiTarget.call({}, target, key);
  assert.equal(probe(make(['.screen']), 'a'), true);
  assert.equal(probe(make(['[role="dialog"]']), 'arrowdown'), true);
  assert.equal(probe(make(['button']), ' '), true);
  assert.equal(probe(make(['button']), 'enter'), true);
  assert.equal(probe(make(['button']), 'a'), false); // steering still works with a HUD button focused
  assert.equal(probe(make([]), ' '), false);
  assert.equal(probe(null, ' '), false);
});
