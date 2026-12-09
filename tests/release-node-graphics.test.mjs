import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { releaseNodeGraphics, removeAndRelease } from '../js/KanoReleaseNodeGraphics.js';

const root = resolve(import.meta.dirname, '..');

function trackedMesh(name) {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const state = { disposed: 0 };
  geometry.addEventListener('dispose', () => { state.disposed += 1; });
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  mesh.name = name;
  return { mesh, state };
}

test('releaseNodeGraphics frees every geometry the node owns, once', () => {
  const group = new THREE.Group();
  const inner = new THREE.Group();
  const a = trackedMesh('a');
  const b = trackedMesh('b');
  const c = trackedMesh('c');
  inner.add(b.mesh);
  group.add(a.mesh, inner, c.mesh);
  // Two meshes using the same geometry must dispose it only once.
  c.mesh.geometry = a.mesh.geometry;
  assert.equal(c.state.disposed, 0);

  const freed = releaseNodeGraphics(group);
  assert.equal(a.state.disposed, 1);
  assert.equal(b.state.disposed, 1);
  assert.equal(freed, 2, 'a and c point at one geometry, so only two distinct geometries are released');
});

test('shared geometry and model-manager clones are never disposed', () => {
  const group = new THREE.Group();
  const own = trackedMesh('own');
  const sharedRoot = new THREE.Group();
  sharedRoot.userData.sharedGeometry = true;
  const underShared = trackedMesh('underShared');
  sharedRoot.add(underShared.mesh);
  const clone = new THREE.Group();
  clone.userData.modelManagerInstance = true;
  const underClone = trackedMesh('underClone');
  clone.add(underClone.mesh);
  group.add(own.mesh, sharedRoot, clone);

  releaseNodeGraphics(group);
  assert.equal(own.state.disposed, 1);
  assert.equal(underShared.state.disposed, 0);
  assert.equal(underClone.state.disposed, 0);
});

test('removeAndRelease detaches the node and frees its geometry', () => {
  const scene = new THREE.Group();
  const station = new THREE.Group();
  const part = trackedMesh('part');
  station.add(part.mesh);
  scene.add(station);

  const freed = removeAndRelease(station);
  assert.equal(freed, 1);
  assert.equal(station.parent, null);
  assert.equal(scene.children.length, 0);
  assert.equal(part.state.disposed, 1);
});

test('bad input is harmless', () => {
  assert.equal(releaseNodeGraphics(null), 0);
  assert.equal(releaseNodeGraphics(undefined), 0);
  assert.equal(removeAndRelease(null), 0);
  assert.equal(releaseNodeGraphics({}), 0);
});

test('dropped checkpoint and station anchors release their graphics, not just their scene slot', async () => {
  const source = await readFile(resolve(root, 'js/KanoInfrastructureWorldAnchorsUpgrade.js'), 'utf8');
  assert.match(source, /import \{ removeAndRelease \} from '\.\/KanoReleaseNodeGraphics\.js'/);
  const trim = source.slice(source.indexOf('function trimRecords'), source.indexOf('function promoteChildToWorld'));
  assert.match(trim, /removeAndRelease\(record\.node\)/);
  assert.doesNotMatch(trim, /record\.node\?\.parent\?\.remove/);
  const reset = source.slice(source.indexOf('function resetForNewRun'), source.indexOf('function installRendererPatches'));
  assert.match(reset, /removeAndRelease\(record\.node\)/);
  assert.doesNotMatch(reset, /record\.node\?\.parent\?\.remove/);
});

test('ownedGeometriesOf / disposeGeometries free baked-in parts but spare shared model geometry', async () => {
  const { ownedGeometriesOf, disposeGeometries } = await import('../js/KanoReleaseNodeGraphics.js');
  const group = new THREE.Group();
  const own = trackedMesh('own');
  const shared = new THREE.Group();
  shared.userData.sharedGeometry = true;
  const sharedPart = trackedMesh('sharedPart');
  shared.add(sharedPart.mesh);
  const clone = new THREE.Group();
  clone.userData.modelManagerInstance = true;
  const clonePart = trackedMesh('clonePart');
  clone.add(clonePart.mesh);
  group.add(own.mesh, shared, clone);

  const freeable = ownedGeometriesOf([own.mesh, sharedPart.mesh, clonePart.mesh]);
  assert.equal(freeable.size, 1);
  assert.equal(disposeGeometries(freeable), 1);
  assert.equal(own.state.disposed, 1);
  assert.equal(sharedPart.state.disposed, 0);
  assert.equal(clonePart.state.disposed, 0);
});

test('scenery diet frees the parts it bakes into one mesh (phones kept them on the GPU forever)', async () => {
  const { mergeFlatDeep } = await import('../js/KanoSceneryDiet.js');
  const group = new THREE.Group();
  const parts = [];
  for (let i = 0; i < 4; i += 1) {
    const part = trackedMesh(`part${i}`);
    part.mesh.material = new THREE.MeshStandardMaterial({ color: 0x884422 });
    part.mesh.position.set(i, 0, 0);
    group.add(part.mesh);
    parts.push(part);
  }
  // A model-manager clone inside the same group must keep its shared geometry.
  const clone = new THREE.Group();
  clone.userData.modelManagerInstance = true;
  const modelPart = trackedMesh('modelPart');
  modelPart.mesh.material = new THREE.MeshStandardMaterial({ color: 0x228844 });
  clone.add(modelPart.mesh);
  group.add(clone);

  const saved = mergeFlatDeep(group);
  assert.ok(saved >= 4, 'parts were merged');
  for (const part of parts) assert.equal(part.state.disposed, 1, `${part.mesh.name} geometry freed after merge`);
  assert.equal(modelPart.state.disposed, 0, 'shared model geometry is left alone');
  const merged = group.children.find((child) => child.name === 'merged_flat_scenery');
  assert.ok(merged, 'merged mesh exists');
  assert.equal(merged.geometry.getAttribute('position').count > 0, true);
});

test('wedding convoy decoration is released when its car leaves the road', async () => {
  const source = await readFile(resolve(root, 'js/KanoCulturalStreetEventsUpgrade.js'), 'utf8');
  assert.match(source, /import \{ removeAndRelease \} from '\.\/KanoReleaseNodeGraphics\.js'/);
  assert.match(source, /decoratedWeddingActors\.add\(actor\)/);
  assert.match(source, /if \(actor\.parent\) continue;/);
  assert.match(source, /releaseGoneWeddingDecor\(\)/);
});

test('pooled geometry (shared by many meshes) is never freed by per-mesh cleanup', async () => {
  const { ownedGeometriesOf } = await import('../js/KanoReleaseNodeGraphics.js');
  const pooled = trackedMesh('pooled');
  pooled.mesh.geometry.userData.kanoPooled = true;
  const own = trackedMesh('own');
  const rig = new THREE.Group();
  rig.add(pooled.mesh, own.mesh);

  assert.equal(ownedGeometriesOf([pooled.mesh, own.mesh]).size, 1);
  const freed = releaseNodeGraphics(rig);
  assert.equal(freed, 1);
  assert.equal(pooled.state.disposed, 0, 'pooled geometry stays alive for the next walker');
  assert.equal(own.state.disposed, 1);
});

test('walking passenger rigs: pool is marked pooled and removal frees the rig, not the pool', async () => {
  const source = await readFile(resolve(root, 'js/KanoSceneUpgrade.js'), 'utf8');
  assert.match(source, /import \{ removeAndRelease \} from '\.\/KanoReleaseNodeGraphics\.js'/);
  assert.match(source, /geometry\.userData\.kanoPooled = true/);
  assert.match(source, /removeAndRelease\(oldest\.rig\.root\)/);
  assert.match(source, /removeAndRelease\(item\.rig\.root\)/);
  assert.doesNotMatch(source, /world\.remove\((oldest|item)\.rig\.root\)/);
});

test('scenery diet leaves pooled geometry alone when it merges a walker', async () => {
  const { mergeFlatDeep } = await import('../js/KanoSceneryDiet.js');
  const group = new THREE.Group();
  const shared = new THREE.CapsuleGeometry(0.16, 0.42, 2, 6);
  shared.userData.kanoPooled = true;
  let disposed = 0;
  shared.addEventListener('dispose', () => { disposed += 1; });
  for (let i = 0; i < 3; i += 1) {
    const m = new THREE.Mesh(shared, new THREE.MeshStandardMaterial({ color: 0x336699 }));
    m.position.x = i;
    group.add(m);
  }
  const own = trackedMesh('own');
  own.mesh.material = new THREE.MeshStandardMaterial({ color: 0x993366 });
  group.add(own.mesh);

  mergeFlatDeep(group);
  assert.equal(disposed, 0, 'pooled capsule survives the merge');
  assert.equal(own.state.disposed, 1);
});

test('geometry flagged as owned is freed even inside a shared model clone; the clone\'s own geometry is not', async () => {
  const { ownedGeometriesOf } = await import('../js/KanoReleaseNodeGraphics.js');
  const clone = new THREE.Group();
  clone.userData.sharedGeometry = true;
  clone.userData.modelManagerInstance = true;
  const modelPart = trackedMesh('modelPart');
  const decoration = trackedMesh('decoration');
  decoration.mesh.geometry.userData.kanoOwnedGeometry = true;
  clone.add(modelPart.mesh, decoration.mesh);

  assert.equal(ownedGeometriesOf([modelPart.mesh, decoration.mesh]).size, 1);
  assert.equal(releaseNodeGraphics(clone), 1);
  assert.equal(modelPart.state.disposed, 0);
  assert.equal(decoration.state.disposed, 1);
});

test('merge helpers flag their merged result as owned, and every disposer honours the flag', async () => {
  const { mergeFlatDeep } = await import('../js/KanoSceneryDiet.js');
  const { mergeChildMeshes, mergeTexturedByMaterial } = await import('../js/KanoMergeStaticMeshes.js');

  const flat = new THREE.Group();
  for (let i = 0; i < 3; i += 1) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x445566 }));
    m.position.x = i;
    flat.add(m);
  }
  mergeFlatDeep(flat);
  assert.equal(flat.children.find((c) => c.name === 'merged_flat_scenery').geometry.userData.kanoOwnedGeometry, true);

  const statics = new THREE.Group();
  for (let i = 0; i < 3; i += 1) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x778899 }));
    m.position.x = i;
    statics.add(m);
  }
  const mergedStatic = mergeChildMeshes(statics);
  assert.equal(mergedStatic.geometry.userData.kanoOwnedGeometry, true);

  const textured = new THREE.Group();
  const texture = new THREE.Texture();
  const material = new THREE.MeshStandardMaterial({ map: texture });
  for (let i = 0; i < 3; i += 1) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    m.position.x = i;
    textured.add(m);
  }
  mergeTexturedByMaterial(textured);
  const mergedTextured = textured.children.find((c) => c.name === 'merged_by_material');
  assert.ok(mergedTextured, 'textured merge produced a mesh');
  assert.equal(mergedTextured.geometry.userData.kanoOwnedGeometry, true);

  for (const file of ['renderer3d.js', 'KanoAnimationTrafficUpgrade.js', 'KanoStreetLifeMotionUpgrade.js', 'KanoInteractionReliability.js']) {
    const text = await readFile(resolve(root, 'js', file), 'utf8');
    assert.match(text, /kanoOwnedGeometry === true/, `${file} frees owned geometry inside shared clones`);
  }
  const cultural = await readFile(resolve(root, 'js/KanoCulturalStreetEventsUpgrade.js'), 'utf8');
  assert.match(cultural, /geometry\.userData\.kanoOwnedGeometry = true/);
});
