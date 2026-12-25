import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  wallPlan, companions, advanceZ, seeded, NEAR_Z, PAVEMENT_OUTER_X, BUILDING_MIN_FACE,
} from '../js/KanoStreetWallLayout.mjs';
import { shadeAt, bakeBuildingShade } from '../js/KanoStreetWall.js';
import { startupFiles } from '../scripts/generate-preload.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
// the renderer's ring: slots alternate sides, 14 m apart on phones (index * -14 - 8) and 9 m apart on desktop
const ring = (count, spacing) => Array.from({ length: count }, (_, index) => ({ index, side: index % 2 ? 1 : -1, z: -index * spacing - 8 }));

test('the ring and the wall never put a building on the footway', () => {
  assert.ok(BUILDING_MIN_FACE > PAVEMENT_OUTER_X, 'the minimum wall distance is behind the pavement edge');
  for (const cfg of [{ mobile: true, tier: 'low' }, { mobile: true, tier: 'mid' }, { mobile: false }]) {
    const plan = wallPlan(cfg);
    const slots = cfg.mobile ? ring(10, 14) : ring(24, 9);
    for (const c of companions({ slots, plan })) assert.ok(c.face >= BUILDING_MIN_FACE + 1, `${c.row} face ${c.face}`);
  }
});

test('on phones one tall building stands exactly half a slot beyond each low block, in the gap', () => {
  const slots = ring(10, 14);
  const mids = companions({ slots, plan: wallPlan({ mobile: true, tier: 'low' }) }).filter((c) => c.row === 'mid');
  assert.equal(mids.length, 10);
  for (const mid of mids) {
    const own = slots[mid.slotIndex];
    assert.equal(mid.side, own.side);
    assert.equal(own.z - mid.z, 14);
    // the nearest same-side neighbours are 28 m away either side of the block, so the gap is 14 m each way
    const sameSide = slots.filter((s) => s.side === own.side && s.index !== own.index);
    const nearest = Math.min(...sameSide.map((s) => Math.abs(s.z - mid.z)));
    assert.ok(nearest >= 14 - 1e-9, `nearest block ${nearest} m away`);
  }
});

test('the weakest phone class gets no skyline row, stronger ones and desktop do, and counts stay small', () => {
  const low = companions({ slots: ring(10, 14), plan: wallPlan({ mobile: true, tier: 'low' }) });
  const mid = companions({ slots: ring(10, 14), plan: wallPlan({ mobile: true, tier: 'mid' }) });
  const desktop = companions({ slots: ring(24, 9), plan: wallPlan({ mobile: false }) });
  assert.equal(low.filter((c) => c.row === 'rear').length, 0);
  assert.ok(mid.filter((c) => c.row === 'rear').length > 0);
  assert.ok(desktop.filter((c) => c.row === 'rear').length > 0);
  assert.ok(low.length <= 10 && mid.length <= 16 && desktop.length <= 20, `${low.length} / ${mid.length} / ${desktop.length}`);
  for (const c of [...mid, ...desktop].filter((x) => x.row === 'rear')) assert.ok(c.face >= 24, 'skyline row stands well back');
});

test('the same street is built every run', () => {
  const plan = wallPlan({ mobile: true, tier: 'mid' });
  assert.deepEqual(companions({ slots: ring(10, 14), plan }), companions({ slots: ring(10, 14), plan }));
  const a = seeded(5); const b = seeded(5);
  assert.equal(a(), b());
});

test('a companion recycles with the renderer\'s own rule, so it never drifts against its block', () => {
  const loop = 155;
  assert.equal(advanceZ(11, 2, loop), 13 - loop);
  assert.equal(advanceZ(-loop + 1, -3, loop), -loop - 2 + loop);
  assert.equal(advanceZ(-40, 1.5, loop), -38.5);
  // after any number of frames the offset between a block and its companion stays 14 m
  let block = -50; let companion = block - 14;
  for (let i = 0; i < 4000; i += 1) {
    const scroll = 0.37 + (i % 7) * 0.02;
    block = advanceZ(block, scroll, loop); companion = advanceZ(companion, scroll, loop);
    const diff = ((block - companion) % loop + loop) % loop;
    assert.ok(Math.abs(diff - 14) < 1e-6, `drifted at frame ${i}: ${diff}`);
  }
  assert.equal(NEAR_Z, 12);
});

test('shade is dark and dusty low on a wall, never above 1, none on roofs, dark under eaves', () => {
  assert.equal(shadeAt(0.9, 1), 1);
  assert.equal(shadeAt(0.0, -1), 0.55);
  assert.ok(shadeAt(0, 0) < shadeAt(0.15, 0) && shadeAt(0.15, 0) < shadeAt(0.3, 0));
  assert.equal(shadeAt(0.5, 0), 1);
  for (let h = 0; h <= 1; h += 0.05) for (const n of [-1, -0.4, 0, 0.4, 1]) {
    const s = shadeAt(h, n);
    assert.ok(s >= 0.5 && s <= 1, `${h} ${n} -> ${s}`);
  }
});

test('baking the shade adds a vertex colour once, darker at the foot than the roof, and keeps existing colours', () => {
  const box = (colored) => {
    const geometry = new THREE.BoxGeometry(4, 6, 4);
    geometry.translate(0, 3, 0);
    if (colored) geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 3).fill(0.3), 3));
    return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial());
  };
  const group = new THREE.Group(); const mesh = box(false); group.add(mesh);
  const shaded = bakeBuildingShade(group);
  assert.equal(shaded, mesh.geometry.attributes.position.count);
  assert.equal(bakeBuildingShade(group), 0, 'second call does nothing');
  assert.equal(mesh.material.vertexColors, true);
  const color = mesh.geometry.attributes.color; const position = mesh.geometry.attributes.position; const normal = mesh.geometry.attributes.normal;
  let foot = 1; let roof = 0;
  for (let i = 0; i < position.count; i += 1) {
    assert.ok(color.getY(i) >= 0.5 && color.getY(i) <= 1);
    if (Math.abs(normal.getY(i)) < 0.1 && position.getY(i) < 0.01) foot = Math.min(foot, color.getY(i));
    if (normal.getY(i) > 0.9) roof = Math.max(roof, color.getY(i));
  }
  assert.ok(foot < 0.65, `wall foot ${foot}`);
  assert.equal(roof, 1);
  const own = new THREE.Group(); const coloured = box(true); own.add(coloured);
  bakeBuildingShade(own);
  assert.equal(coloured.geometry.attributes.color.getY(0), Math.fround(0.3), 'a model that already has vertex colours is left alone');
});

test('the wall replaces the old frontages, stays out of the start-up download and out of the scenery merge', () => {
  const main = read('js/main.js');
  assert.ok(!/KanoLeftFrontage|KanoRightFrontage/.test(main), 'old frontage modules are gone');
  assert.ok(/KanoStreetWall\.js/.test(read('js/KanoWorldPerformanceInstancingUpgrade.js')));
  assert.ok(!startupFiles().some((file) => /KanoStreetWall/.test(file)), 'the wall loads after the start-up scripts');
  assert.ok(/STREET_WALL/.test(read('js/KanoSceneryDiet.js')), 'the phone scenery merge must leave the moving wall alone');
});
