import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SURFACE, generateWear, scrollFraction, smoothstep, trackMask, shoulderMix, dustMix, surfaceShaderParts,
} from '../js/KanoRoadSurface.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the wear picture is the same every time, fully opaque, and uses the whole range in every channel', () => {
  const a = generateWear();
  const b = generateWear();
  assert.equal(a.length, SURFACE.wearSize * SURFACE.wearSize * 4);
  assert.deepEqual(a.slice(0, 4000), b.slice(0, 4000));
  for (let channel = 0; channel < 3; channel += 1) {
    let lo = 255; let hi = 0; let sum = 0;
    for (let i = channel; i < a.length; i += 4) { lo = Math.min(lo, a[i]); hi = Math.max(hi, a[i]); sum += a[i]; }
    assert.ok(lo < 12 && hi > 243, `channel ${channel} uses ${lo}..${hi}`);
    const mean = sum / (a.length / 4);
    assert.ok(mean > 80 && mean < 175, `channel ${channel} mean ${mean.toFixed(0)}`);
  }
  for (let i = 3; i < a.length; i += 4) assert.equal(a[i], 255);
});

test('the wear picture tiles: its wrap-around edge is no rougher than any other column or row', () => {
  const size = SURFACE.wearSize;
  const d = generateWear(size);
  const at = (x, y, c) => d[(y * size + x) * 4 + c];
  for (let c = 0; c < 3; c += 1) {
    let across = 0; let wrapAcross = 0; let down = 0; let wrapDown = 0;
    for (let i = 0; i < size; i += 1) {
      for (let x = 0; x < size - 1; x += 1) across += Math.abs(at(x + 1, i, c) - at(x, i, c));
      wrapAcross += Math.abs(at(0, i, c) - at(size - 1, i, c));
      for (let y = 0; y < size - 1; y += 1) down += Math.abs(at(i, y + 1, c) - at(i, y, c));
      wrapDown += Math.abs(at(i, 0, c) - at(i, size - 1, c));
    }
    const meanAcross = across / (size * (size - 1));
    const meanDown = down / (size * (size - 1));
    assert.ok(wrapAcross / size < meanAcross * 3 + 2, `channel ${c}: seam across ${(wrapAcross / size).toFixed(1)} vs ${meanAcross.toFixed(1)}`);
    assert.ok(wrapDown / size < meanDown * 3 + 2, `channel ${c}: seam down ${(wrapDown / size).toFixed(1)} vs ${meanDown.toFixed(1)}`);
  }
});

test('the wear scroll is always a fraction of one repeat, forwards or backwards', () => {
  assert.equal(scrollFraction(0), 0);
  assert.ok(Math.abs(scrollFraction(12) - 0.5) < 1e-9);
  assert.ok(Math.abs(scrollFraction(24) - 0) < 1e-9);
  assert.ok(Math.abs(scrollFraction(-6) - 0.75) < 1e-9);
  assert.equal(scrollFraction(NaN), 0);
  for (const m of [1e6 + 0.3, -1e6 - 0.3, 5, -5]) {
    const f = scrollFraction(m);
    assert.ok(f >= 0 && f < 1, `${m} -> ${f}`);
  }
});

test('wheel tracks sit 0.8 m either side of every lane centre and nowhere else', () => {
  for (const centre of SURFACE.laneCentres) {
    for (const side of [-1, 1]) {
      const x = centre + side * SURFACE.trackOffset;
      assert.ok(trackMask(x) > 0.98, `track at ${x}`);
    }
    assert.ok(trackMask(centre) < 0.02, `lane centre ${centre} stays plain`);
  }
  for (const boundary of [-1.5, 1.5]) assert.ok(trackMask(boundary) < 0.02, `lane line ${boundary} stays plain`);
  for (const x of [4.5, 4.8, 7, -4.5, -6]) assert.equal(trackMask(x), 0, `no track at ${x}`);
});

test('the shoulder starts at the white edge line, the same on both sides, and the dust gathers at the line and the kerb', () => {
  for (const x of [0, 1.5, 3, 4.4, 4.5]) { assert.equal(shoulderMix(x), 0); assert.equal(shoulderMix(-x), 0); }
  for (const x of [4.75, 6, 7.8, 12]) { assert.equal(shoulderMix(x), 1); assert.equal(shoulderMix(-x), 1); }
  assert.equal(dustMix(0), 0);
  assert.equal(dustMix(3), 0);
  assert.ok(dustMix(4.4) > 0.15 && dustMix(4.4) <= 0.2);
  assert.ok(dustMix(7.6) > 0.3 && dustMix(7.6) <= 0.4);
  assert.equal(dustMix(-4.4), dustMix(4.4));
  assert.ok(dustMix(5.2) < dustMix(7.6), 'more sand towards the kerb');
});

test('the shader text is valid for phone drivers: balanced braces, GLSL-legal smoothstep, map reads guarded', () => {
  const p = surfaceShaderParts(2.7);
  for (const [name, text] of Object.entries(p)) {
    assert.equal((text.match(/\{/g) || []).length, (text.match(/\}/g) || []).length, `${name} braces`);
    assert.equal((text.match(/\(/g) || []).length, (text.match(/\)/g) || []).length, `${name} parentheses`);
  }
  // GLSL leaves smoothstep undefined when edge0 >= edge1 (some phone GPUs return garbage), so every call must be ordered.
  const calls = [...p.fragmentMap.matchAll(/smoothstep\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,/g)];
  assert.ok(calls.length >= 7, `found ${calls.length} smoothstep calls`);
  for (const [text, a, b] of calls) assert.ok(Number(a) < Number(b), `smoothstep edges out of order in ${text}`);
  // The second grit read uses the road map, which only exists while USE_MAP is defined.
  const mapRead = p.fragmentMap.indexOf('texture2D(map');
  assert.ok(mapRead > p.fragmentMap.indexOf('#ifdef USE_MAP'));
  assert.ok(mapRead < p.fragmentMap.indexOf('#endif'));
  assert.ok(p.fragmentMap.startsWith('#include <map_fragment>'));
  assert.match(p.vertexBegin, /vKRoadX = position\.x \* 2\.7000;/);
  assert.match(p.vertexBegin, /vKRoadY = position\.y;/);
  for (const name of ['tKWear', 'uKWearScroll', 'uKRoadDetail', 'vKRoadX', 'vKRoadY']) assert.match(p.fragmentCommon, new RegExp(name));
});

test('the shader numbers are the ones the JavaScript mirror tests', () => {
  const p = surfaceShaderParts(2.7).fragmentMap;
  assert.match(p, /smoothstep\(0\.1800, 0\.4000, abs\(kDx - 0\.8000\)\)/);
  assert.match(p, /smoothstep\(4\.3000, 4\.5000, kAx\)/);
  assert.match(p, /smoothstep\(4\.5500, 4\.7000, kAx\)/);
  assert.match(p, /floor\(\(vKRoadX \+ 4\.5000\) \/ 3\.0000\)/);
  assert.ok(Math.abs(smoothstep(0, 1, 0.5) - 0.5) < 1e-12);
});

test('the road look uses the surface shader, scrolls it with the grit, and retires the old tyre strips', () => {
  const dusty = read('js/KanoDustyRoadLook.js');
  assert.match(dusty, /from '\.\/KanoRoadSurface\.mjs'/);
  assert.match(dusty, /surfaceShaderParts\(road\.scale\.x\)/);
  assert.match(dusty, /WEAR_SCROLL\.value = scrollFraction\(this\.__kanoRoadGritScroll/);
  assert.match(dusty, /renderer\.__kanoRoadSurface = true/);
  assert.match(dusty, /window\.kanoGraphics\?\.preset === 'low'/);
  assert.ok(!dusty.includes('0.028, 0.029, 0.031'), 'the flat near-black shoulder colour is gone');
  const detail = read('js/KanoRoadDetail.js');
  assert.match(detail, /strips\.push\(m\)/);
  assert.match(detail, /strip\.visible = !surfaceShaded/);
});

test('pedestrian.glb (rejected by the size check on every start) is no longer downloaded for nothing', () => {
  const mm = read('js/ModelManager.js');
  const block = mm.slice(mm.indexOf('  pedestrian: ['), mm.indexOf('  pedestrianWoman: ['));
  assert.ok(!/'characters\/pedestrians\/pedestrian\.glb'/.test(block));
  assert.match(block, /'characters\/pedestrians\/Man in Long Sleeves\.glb'/);
});
