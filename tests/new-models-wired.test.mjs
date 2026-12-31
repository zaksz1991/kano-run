import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';

// The user's own models from public/assets/models/models/ (Karota.glb, police_truck.glb, roadside_food_stall.glb)
// are used by the game through light, game-ready copies made by scripts/decimate-glb.py and scripts/atlas-glb.py.

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const MODELS = 'public/assets/models/';

function glb(path) {
  const d = readFileSync(new URL('../' + MODELS + path, import.meta.url));
  const n = d.readUInt32LE(12);
  const j = JSON.parse(d.subarray(20, 20 + n).toString());
  let tris = 0;
  const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const m of j.meshes) for (const p of m.primitives) {
    tris += j.accessors[p.indices].count / 3;
    const a = j.accessors[p.attributes.POSITION];
    for (let i = 0; i < 3; i += 1) { box.min[i] = Math.min(box.min[i], a.min[i]); box.max[i] = Math.max(box.max[i], a.max[i]); }
  }
  const size = box.max.map((v, i) => v - box.min[i]);
  return { j, tris, size, bytes: statSync(new URL('../' + MODELS + path, import.meta.url)).size };
}

test('the catalog tries your own models first and keeps the older ones as fallbacks', () => {
  const mm = read('js/ModelManager.js');
  assert.match(mm, /karota: \[\s*'vehicles\/special\/karota-truck\.glb'[^\]]*'vehicles\/special\/karota\.glb',/);
  assert.match(mm, /karotaOfficer: \[\s*'characters\/officers\/karota-officer-khaki\.glb'[^\]]*'characters\/officers\/karota-officer\.glb'/);
  assert.match(mm, /marketStallFood: \['world\/market\/market-stall-food\.glb'\]/);
  assert.match(mm, /marketStallFood: 2\.2,/);
});

test('every game-ready copy exists and fits the loader limits (12,000 triangles, a person is metres tall)', () => {
  for (const [path, maxTris] of [
    ['vehicles/special/karota-truck.glb', 12000],
    ['characters/officers/karota-officer-khaki.glb', 12000],
    ['world/market/market-stall-food.glb', 2000],
  ]) {
    assert.ok(existsSync(new URL('../' + MODELS + path, import.meta.url)), path + ' is missing');
    const g = glb(path);
    assert.ok(g.tris <= maxTris, `${path}: ${g.tris} triangles (limit ${maxTris})`);
    assert.ok(g.size[1] > 0.05 && g.size[1] < 120, `${path}: height ${g.size[1]} is outside what the loader accepts`);
    assert.ok(g.bytes < 1.5e6, `${path}: ${g.bytes} bytes is heavy for a phone`);
  }
  const officer = glb('characters/officers/karota-officer-khaki.glb');
  assert.ok(officer.size[1] > 1.6 && officer.size[1] < 2.0, 'the officer was built in centimetres: he must be about 1.8 m tall, got ' + officer.size[1]);
});

test('the food stall is one mesh with one material, so it costs one draw call like the other stalls', () => {
  const { j } = glb('world/market/market-stall-food.glb');
  assert.equal(j.meshes.length, 1);
  assert.equal(j.meshes[0].primitives.length, 1);
  assert.equal(j.materials.length, 1);
});

test('the food stall is offered everywhere stalls are chosen, and the picker can actually reach all six', () => {
  const lists = ['js/KanoCityLife.js', 'js/KanoRoadsideVendors.js', 'js/KanoSceneUpgrade.js', 'js/renderer3d.js'];
  for (const f of lists) assert.match(read(f), /'marketStallFood'/, f);
  const r = read('js/renderer3d.js');
  const m = r.match(/STALL_KEYS\[\(index \* (\d+) \+ \(side > 0 \? 1 : 0\)\) % STALL_KEYS\.length\]/);
  assert.ok(m, 'stall picker not found');
  for (const side of [-1, 1]) {
    const reached = new Set();
    for (let index = 0; index < 12; index += 1) reached.add((index * Number(m[1]) + (side > 0 ? 1 : 0)) % 6);
    assert.equal(reached.size, 6, `side ${side} only reaches ${[...reached].sort()} of the six stall types`);
  }
});

test("the food stall's front faces the road (it is built the other way round from the other stalls)", () => {
  assert.match(read('js/ModelManager.js'), /'world\/market\/market-stall-food\.glb': Math\.PI,/);
});

test('the KAROTA chase light bar sits on the new truck roof', () => {
  const c = read('js/KanoKarotaChase.js');
  assert.match(c, /red\.position\.set\(-0\.35, 1\.95, 0\)/);
  assert.match(c, /blue\.position\.set\(0\.35, 1\.95, 0\)/);
});
