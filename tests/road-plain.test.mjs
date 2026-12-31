import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const read = (f) => readFileSync(f, 'utf8');

test('the road is plain asphalt: no wear shader, wheel tracks, oil, patches or dusty shoulder', () => {
  // js/KanoRoadSurface.mjs may still sit in the repo as a dead file (a zip upload cannot delete it): nothing may load it.
  for (const f of readdirSync('js').filter((name) => /\.(js|mjs)$/.test(name) && name !== 'KanoRoadSurface.mjs')) {
    assert.doesNotMatch(read(`js/${f}`), /KanoRoadSurface/, `js/${f} still loads the old road-surface module`);
  }
  const road = read('js/KanoDustyRoadLook.js');
  assert.doesNotMatch(road, /tKWear|surfaceShaderParts|generateWear|WEAR_SCROLL|onBeforeCompile|kanoRoadSurface/);
  const detail = read('js/KanoRoadDetail.js');
  assert.doesNotMatch(detail, /wearMat|wearGeo|tyre-wear strips in each lane/);
  assert.doesNotMatch(detail, /__kanoRoadSurface/);
});

test('the asphalt is a normal grey, not near-black', () => {
  const road = read('js/KanoDustyRoadLook.js');
  const base = road.match(/ctx\.fillStyle = '#([0-9a-f]{6})';\s*\n\s*ctx\.fillRect\(0, 0, size, size\);/i)[1];
  const lum = [0, 2, 4].map((i) => parseInt(base.slice(i, i + 2), 16)).reduce((a, b) => a + b) / 3;
  assert.ok(lum >= 85 && lum <= 130, `base grey ${base} has brightness ${lum}`);
  // the lift laid over the very dark road-pack picture is strong enough to reach a normal grey
  const lift = Number(road.match(/rgba\(134,137,141,([\d.]+)\)/)[1]);
  assert.ok(lift >= 0.5, `lift ${lift} is too weak`);
});

test('lane dashes are white', () => {
  assert.match(read('js/renderer3d.js'), /laneDashMaterial = this\.material\(0xf4f4f0\)/);
  assert.match(read('js/KanoTwoWayRoad.js'), /mat\(0xf4f4f0, 0\.8\)/);
});

test('the pavement is clean slabs: no cracks, stains or dust', () => {
  const pave = read('js/KanoPavement.js');
  assert.doesNotMatch(pave, /hairline cracks|gutter stain|windblown|rgba\(182,150,104/);
  assert.match(pave, /Joints between slabs/);
});

test('floating dust is a few tiny specks, low over the road, only in a dusty street event', () => {
  const a = read('js/KanoAtmosphere.js');
  assert.match(a, /const dustCount = this\.mobile \? 22 : 40;/);
  assert.match(a, /size: this\.mobile \? 0\.02 : 0\.028, transparent: true, opacity: 0\.16/);
  assert.match(a, /const dusty = this\.enabled && activeScene && \['harmattan', 'badRoad', 'muddy'\]\.includes\(env\)/);
  assert.doesNotMatch(a, /const dusty = [^\n]*season === 'harmattan'/);
  // specks hang 0.8 to 3 m below the camera, never up in the sky
  assert.match(a, /y: rand\(-3\.0, -0\.8\)/);
});

test('the horizon haze is faint', () => {
  const h = read('js/KanoHarmattanHaze.js');
  const base = Number(h.match(/const base = harmattan \? ([\d.]+)/)[1]);
  assert.ok(base <= 0.5, `haze strength ${base}`);
});
