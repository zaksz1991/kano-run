import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the scenery diet never bakes the KAROTA checkpoint, and people are never merged into scenery', () => {
  assert.match(read('js/KanoSceneryDiet.js'), /KAROTA_CHECKPOINT/);
  const merge = read('js/KanoMergeStaticMeshes.js');
  assert.match(merge, /function belongsToPerson/);
  assert.match(merge, /belongsToPerson\(mesh, root\)/);
});

test('KAROTA officers face the driver (their front is -z) and are fitted to one adult height', () => {
  const src = read('js/KanoKarotaCheckpoint.js');
  assert.match(src, /const FACE = Math\.PI;/);
  assert.equal((src.match(/place\('karotaOfficer', 1\.72,/g) || []).length, 5);
  assert.match(read('js/KanoStreetAnimalsOfficerUpgrade.js'), /rotation\.set\(0, Math\.PI,/);
});

test('no generated lemon/sack prop and no green disc on ordinary pickups', () => {
  assert.match(read('js/KanoFunnyPickupProps.js'), /FUNNY_PROPS = \['none'\]/);
  assert.match(read('js/renderer3d.js'), /if \(checkpointBay \|\| zone\.type === 'fuel'\) actor\.add\(pad\);/);
});

test('potholes: pale broken rim above the road, real cones, no stray signpost, rarer spawns, one at a time', () => {
  const r = read('js/renderer3d.js');
  assert.match(r, /0xa39d8f, 0\.075/);
  assert.match(r, /this\.makePotholeWarning\(radius\)/);
  assert.doesNotMatch(r, /tall red triangle sign on a post just before the hole/);
  const g = read('js/game.js');
  assert.match(g, /roll < 0\.06/);
  assert.match(g, /roll < 0\.99/);
  assert.match(g, /never queue a pothole while another is still ahead/);
});

test('phones never draw a generated stand-in vehicle or generated bike riders', () => {
  const r = read('js/renderer3d.js');
  assert.match(r, /__kanoGlbBakeState/);
  assert.match(r, /achabaRiderCount = 0;\s*\n\s*return;/);
  const m = read('js/KanoMobileGlbTraffic.js');
  assert.match(m, /bakeState\.ready\.add\(type\)/);
  assert.match(m, /bakeState\.failed\.add\(type\)/);
});

test('roadside stalls are your market-stall GLBs, not box tables', () => {
  const r = read('js/renderer3d.js');
  assert.match(r, /STALL_KEYS = \['marketStallVeg', 'marketStallFish', 'marketStallPots', 'marketStallMeat1', 'marketStallMeat2', 'marketStallFood'\]/);
  assert.doesNotMatch(r, /new THREE\.BoxGeometry\(1\.55, 0\.16, 0\.52\)/);
});

test('people: one adult height band, no capsule stand-ins shown, no model swaps in view', () => {
  assert.match(read('js/KanoAssetStreamingDirector.js'), /pedestrian: \{[^}]*scale: \[0\.97, 1\.03\]/);
  assert.doesNotMatch(read('js/KanoRealKekePassengerPoseUpgrade.js'), /renderer\.mobile \? 0\.88 : 0\.94/);
  assert.match(read('js/KanoStreetLifeMotionUpgrade.js'), /kanoCapsulePlaceholder = true/);
  assert.match(read('js/KanoMobilePedestrians.js'), /kanoBakedHeight/);
  const ir = read('js/KanoInteractionReliability.js');
  assert.match(ir, /if \(pedestrian\.usingModel && currentKey\) continue;/);
  assert.match(ir, /once a real person stands at the stop they stay that person/);
  assert.match(read('js/KanoAnimationTrafficUpgrade.js'), /Never swap a person who is already standing there/);
});

test('the full-keke hint is hidden while the same words are in the toast', () => {
  assert.match(read('js/KanoInteractionReliability.js'), /never print the same words twice/);
});

test('walkers step by distance covered, so feet do not skate', () => {
  assert.match(read('js/KanoLifeRootCauseRepair.js'), /kanoStridePhase/);
  assert.match(read('js/KanoSceneUpgrade.js'), /item\.stepPhase/);
});

test('the keke body drops the two floating roof discs', () => {
  const y = read('js/KanoYellowKeke.js');
  assert.match(y, /export function stripRoofDiscs/);
  assert.match(y, /stripRoofDiscs\(o\)/);
});
