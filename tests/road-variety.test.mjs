import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const world = read('js/KanoCurvedWorld.js');

test('the road bends visibly and climbs and drops, as a view effect only', () => {
  const bend = Number(/const MAX_BEND = ([0-9.]+);/.exec(world)[1]);
  const climb = Number(/const MAX_CLIMB = ([0-9.]+);/.exec(world)[1]);
  const crest = Number(/const MAX_CREST = ([0-9.]+);/.exec(world)[1]);
  assert.ok(bend >= 0.0008, 'bends of at least 8 m at 100 m');
  assert.ok(climb >= 0.0005 && climb <= 0.0008);
  assert.ok(crest >= 0.0003 && crest < climb, 'a crest is gentler than a climb');
  assert.match(world, /mvPosition\.y \+= kanoHill \* min\(mvPosition\.z \* mvPosition\.z/);
  assert.match(world, /lib\.vertexShader = 'uniform float kanoCurve;\\nuniform float kanoShift;\\nuniform float kanoHill;/, 'shadow shaders declare the hill uniform too');
  assert.match(world, /shader\.uniforms\.kanoHill = depthPass \? NO_HILL : HILL/, 'shadows are cast in true space');
});

test('every drive starts flat, and hills fade out around a flyover', () => {
  assert.match(world, /const FLAT_START = \d+/);
  assert.match(world, /travelled \/ FLAT_START/);
  assert.match(world, /road && !flyoverNear\(this\)/);
  assert.match(world, /renderer\?\.flyovers/);
});

test('long single-quad planes are cut into rows so they follow the bend and hills', () => {
  assert.match(world, /q\.heightSegments !== 1 \|\| !\(q\.height >= 60\)/);
  assert.match(world, /Math\.ceil\(q\.height \/ ROW\)/);
  assert.match(world, /tessellateLongPlanes\(this\.world\)/);
});

test('pick-up labels are projected the way the bent road is drawn', () => {
  const tags = read('js/KanoZoneTags.js');
  assert.match(tags, /window\.kanoCurvedWorld\?\.project/);
  assert.match(world, /export function projectBent/);
});

test('projectBent applies the same three terms as the vertex shader', () => {
  const fn = world.slice(world.indexOf('export function projectBent'), world.indexOf('if (typeof window'));
  assert.match(fn, /SHIFT\.value > 0 && _bent\.x < -5\.7\) _bent\.x -= SHIFT\.value/, 'two-way sideways shift');
  assert.match(fn, /_bent\.x \+= SHARED\.value \* z2/, 'bend');
  assert.match(fn, /_bent\.y \+= HILL\.value \* Math\.min\(z2, HILL_CAP\)/, 'hill, capped like the shader');
  assert.match(world, /if \(kwp\.x < -5\.7\)/, 'the shader uses the same -5.7 m edge');
});
