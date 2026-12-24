import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import * as THREE from 'three';
import { straightenDeckModel, buildDeckRibbonGeometry } from '../js/KanoFlyoverDriveabilityUpgrade.js';
import { PAVEMENT, pavementCentreX, pavementRepeatY, pavementOffsetY } from '../js/KanoPavement.js';

const pavementSrc = readFileSync(new URL('../js/KanoPavement.js', import.meta.url), 'utf8');
const trimSrc = readFileSync(new URL('../js/KanoFlyoverTrim.js', import.meta.url), 'utf8');
const flyoverSrc = readFileSync(new URL('../js/KanoFlyoverDriveabilityUpgrade.js', import.meta.url), 'utf8');
const wpiSrc = readFileSync(new URL('../js/KanoWorldPerformanceInstancingUpgrade.js', import.meta.url), 'utf8');

test('pavement sits between the kerb and the sand on both sides, raised above the road', () => {
  assert.equal(PAVEMENT.inner, 5.0);
  assert.equal(pavementCentreX(1), 6.5);
  assert.equal(pavementCentreX(-1), -6.5);
  assert.ok(PAVEMENT.top > 0.04 && PAVEMENT.top < 0.2, 'a low pavement: higher than the road, lower than the 0.23 m kerb stone');
  // Waiting passengers stand 6.5 m (right) and 7.0 m (left) from the road centre: inside the 5 m to 8 m strip.
  for (const x of [6.5, 7.0]) assert.ok(x > PAVEMENT.inner && x < PAVEMENT.inner + PAVEMENT.width);
});

test('pavement texture repeat and scroll use the same arithmetic as the road maps', () => {
  assert.equal(pavementRepeatY(), PAVEMENT.length / (PAVEMENT.slabsAlong * PAVEMENT.slabMetres));
  assert.equal(pavementOffsetY(0), 0);
  const metresPerRepeat = PAVEMENT.slabsAlong * PAVEMENT.slabMetres;
  assert.ok(Math.abs(pavementOffsetY(metresPerRepeat) - 0) < 1e-9 || Math.abs(pavementOffsetY(metresPerRepeat) - 1) < 1e-9, 'one full slab period scrolls back to the start');
  const quarter = pavementOffsetY(metresPerRepeat / 4);
  assert.ok(Math.abs(quarter - 0.25) < 1e-9);
  const reverse = pavementOffsetY(-metresPerRepeat / 4);
  assert.ok(reverse >= 0 && reverse < 1);
});

test('pavement planes are subdivided, opt out of the sign enlargement, and beat the road polygon offset', () => {
  assert.ok(PAVEMENT.segments >= 60, 'the curved-world shader bends each vertex, so a long plane needs many segments');
  assert.match(pavementSrc, /PlaneGeometry\(PAVEMENT\.width, PAVEMENT\.length, 1, PAVEMENT\.segments\)/);
  assert.match(pavementSrc, /kanoSignBoosted\s*=\s*true/);
  const signClarity = readFileSync(new URL('../js/KanoSignClarity.js', import.meta.url), 'utf8');
  assert.match(signClarity, /!object\.userData\.kanoSignBoosted/);
  assert.match(pavementSrc, /polygonOffsetFactor\s*=\s*-6/);
  assert.match(pavementSrc, /KANO_PAVEMENT_RIGHT/);
  assert.match(pavementSrc, /KANO_PAVEMENT_LEFT/);
});

test('the pavement module replaces the retired road-sides recolour', () => {
  assert.match(wpiSrc, /import '\.\/KanoPavement\.js';/);
  assert.doesNotMatch(wpiSrc, /KanoRoadSidesFix/);
  assert.equal(existsSync(new URL('../js/KanoRoadSidesFix.js', import.meta.url)), false);
});

// A model deck whose centre line drifts like the real GLB: lateral centre = -0.0217 * x.
function driftingDeck() {
  const geometry = new THREE.BufferGeometry();
  const positions = [];
  const indices = [];
  const slices = 41;
  for (let i = 0; i < slices; i += 1) {
    const x = -100 + (200 * i) / (slices - 1);
    const centre = -0.0217 * x;
    for (const w of [-7, 7]) positions.push(x, 0.1, centre + w);
    if (i > 0) { const a = (i - 1) * 2; indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  const model = new THREE.Group();
  model.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()));
  return model;
}

test('straightenDeckModel takes the sideways drift out of the deck and reports its width', () => {
  const model = driftingDeck();
  const result = straightenDeckModel(model, true);
  assert.ok(result?.group, 'returns a straightened copy');
  assert.ok(Math.abs(result.slope - -0.0217) < 1e-3, `slope ${result.slope}`);
  assert.ok(Math.abs(result.deckHalf - 7) < 0.05, `deck half width ${result.deckHalf}`);
  const mesh = result.group.children[0];
  const pos = mesh.geometry.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const z = pos.getZ(i);
    assert.ok(Math.abs(Math.abs(z) - 7) < 0.1, `vertex ${i} lateral ${z}: both edges symmetric about the road centre`);
  }
  // The original model is left alone (its geometry is shared with other instances).
  const original = model.children[0].geometry.attributes.position;
  assert.ok(Math.abs(original.getZ(original.count - 1) - (-0.0217 * 100 + 7)) < 0.01);
});

test('lane ribbon covers the carriageway only where the deck is above ground, and rises with it', () => {
  const heights = [];
  for (let z = -150; z <= 150; z += 1) heights.push(Math.max(0, Math.min(5.2, (150 - Math.abs(z)) * 0.07)));
  const geometry = buildDeckRibbonGeometry(heights, 3.96);
  assert.ok(geometry);
  const pos = geometry.attributes.position;
  let minY = Infinity; let maxY = -Infinity; let minX = Infinity; let maxX = -Infinity;
  for (let i = 0; i < pos.count; i += 1) {
    minY = Math.min(minY, pos.getY(i)); maxY = Math.max(maxY, pos.getY(i));
    minX = Math.min(minX, pos.getX(i)); maxX = Math.max(maxX, pos.getX(i));
  }
  assert.ok(minY > 0.12, 'skips the ground-level ends so it never z-fights the road');
  assert.ok(Math.abs(maxY - (5.2 + 0.045)) < 1e-6);
  assert.ok(Math.abs(minX - -3.96) < 1e-5);
  assert.ok(Math.abs(maxX - 3.96) < 1e-5);
  assert.equal(buildDeckRibbonGeometry(new Array(301).fill(0), 3.96), null, 'a flat model gets no ribbon');
});

test('the deck is scaled by its measured top width, and the trim follows the deck edge', () => {
  assert.match(flyoverSrc, /GLB_DECK_HALF_WIDTH = 6\.3/);
  assert.match(flyoverSrc, /GLB_DECK_HALF_WIDTH \/ deckHalfModel/);
  assert.match(flyoverSrc, /material\.userData = \{ \.\.\.\(material\.userData \|\| \{\}\), kanoNoShift: true \}/);
  assert.match(flyoverSrc, /record\.deckHalf = /);
  assert.match(trimSrc, /record\.deckHalf \? record\.deckHalf - EDGE_INSET : EDGE_X/);
  assert.match(flyoverSrc, /Math\.abs\(actor\.position\.x\) > 6\.2/);
  // The three lanes (x = -3, 0, 3) sit on the carriageway: 6.3 m deck top * 4.43/7.05 is about 3.96 m each side.
  const carriage = 6.3 * (4.43 / 7.05);
  assert.ok(carriage > 3.65 + 0.2, 'room for an outer-lane car beside the edge line');
});
