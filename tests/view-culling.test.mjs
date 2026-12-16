import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { installViewCulling } from '../js/KanoViewCulling.js';

// Stand-in for the real renderer: three.js defines render() on each renderer instance, and the
// game wraps that instance. This lets us run the wrapper without a graphics chip.
const drawn = [];
const fakeRenderer = { render(scene, camera) { drawn.push({ scene, camera }); } };
installViewCulling(fakeRenderer);
const draw = (scene, camera) => fakeRenderer.render(scene, camera);

function makeCamera() {
  const camera = new THREE.PerspectiveCamera(58, 0.5, 0.5, 125);
  camera.position.set(0, 3, 9);
  camera.lookAt(0, 1, -20);
  camera.updateMatrixWorld(true);
  return camera;
}
function inView(object, camera) {
  camera.updateMatrixWorld(true);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  object.updateMatrixWorld(true);
  return frustum.intersectsObject(object);
}
function instanced(name, positions) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial(), positions.length);
  mesh.name = name;
  mesh.frustumCulled = false;
  positions.forEach((p, i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(...p)));
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

test('instanced scenery that the game left uncullable is culled by its live instance positions', () => {
  const scene = new THREE.Scene();
  const camera = makeCamera();
  const ahead = instanced('KANO_MARKET_STALL_marketStallVeg', [[3, 0, -20], [3, 0, -30]]);
  const behind = instanced('KANO_STALL_marketStallFish', [[3, 0, 60], [-3, 0, 80]]);
  scene.add(ahead, behind);
  draw(scene, camera);
  assert.equal(ahead.frustumCulled, true);
  assert.equal(behind.frustumCulled, true);
  assert.equal(inView(ahead, camera), true, 'stalls in front are still drawn');
  assert.equal(inView(behind, camera), false, 'stalls behind the camera are skipped');
});

test('a moving instance is picked up the next frame, and the bounds keep a sway margin', () => {
  const scene = new THREE.Scene();
  const camera = makeCamera();
  const trees = instanced('Kano GLB neem tree', [[0, 0, 70]]);
  scene.add(trees);
  draw(scene, camera);
  assert.equal(inView(trees, camera), false);
  trees.setMatrixAt(0, new THREE.Matrix4().makeTranslation(2, 0, -25));
  trees.instanceMatrix.needsUpdate = true;
  draw(scene, camera);
  assert.equal(inView(trees, camera), true, 'the tree that moved into view is drawn');
  const base = new THREE.Sphere();
  trees.geometry.computeBoundingSphere();
  assert.ok(trees.boundingSphere.radius >= trees.geometry.boundingSphere.radius + 3.9, 'sway margin');
});

test('still scenery is not recomputed every frame', () => {
  const scene = new THREE.Scene();
  const camera = makeCamera();
  const kerbs = instanced('KANO_INSTANCED_BLACK_WHITE_KERBS', [[5, 0, -10], [5, 0, -20]]);
  let calls = 0;
  const original = kerbs.computeBoundingSphere.bind(kerbs);
  kerbs.computeBoundingSphere = () => { calls += 1; original(); };
  scene.add(kerbs);
  for (let i = 0; i < 30; i += 1) draw(scene, camera);
  assert.equal(calls, 1);
});

test('shader-driven effects, particles and ordinary meshes are left exactly as the game set them', () => {
  const scene = new THREE.Scene();
  const camera = makeCamera();
  const shader = instanced('windy_grass', [[0, 0, 70]]);
  shader.material = new THREE.ShaderMaterial();
  const rain = instanced('KANO_RAIN_DROPS', [[0, 0, 70]]);
  const dust = instanced('harmattan dust', [[0, 0, 70]]);
  const plain = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  plain.frustumCulled = false;
  const skinnedLike = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  skinnedLike.frustumCulled = false;
  scene.add(shader, rain, dust, plain, skinnedLike);
  draw(scene, camera);
  for (const object of [shader, rain, dust, plain, skinnedLike]) assert.equal(object.frustumCulled, false, object.name || 'mesh');
});

test('a mesh the game never made uncullable keeps three.js default behaviour', () => {
  const scene = new THREE.Scene();
  const camera = makeCamera();
  const normal = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 1);
  scene.add(normal);
  draw(scene, camera);
  assert.equal(normal.frustumCulled, true);
  assert.equal(normal.userData.kanoViewCulled, undefined);
});

test('an instanced mesh with no instances never breaks drawing', () => {
  const scene = new THREE.Scene();
  const camera = makeCamera();
  const empty = instanced('KANO_CROWD_TORSOS', [[0, 0, -10]]);
  empty.count = 0;
  scene.add(empty);
  assert.doesNotThrow(() => { draw(scene, camera); draw(scene, camera); });
});

test('the camera and fog are never touched', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x8ccde5, 38, 105);
  const camera = makeCamera();
  draw(scene, camera);
  scene.fog.far = 70;
  draw(scene, camera);
  assert.equal(camera.far, 125);
  assert.equal(scene.fog.far, 70);
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
  const stalls = instanced('KANO_MARKET_STALL_marketStallVeg', [[0, 0, 70]]);
  scene.add(stalls);
  draw(scene, ortho);
  assert.equal(stalls.frustumCulled, false, 'orthographic views are left alone');
});

test('the wrapper is installed once per renderer and always reaches the real draw call', () => {
  const before = drawn.length;
  const scene = new THREE.Scene();
  draw(scene, makeCamera());
  assert.equal(drawn.length, before + 1);
  const wrapped = fakeRenderer.render;
  installViewCulling(fakeRenderer);
  assert.equal(fakeRenderer.render, wrapped, 'a second install does nothing');
  draw(scene, makeCamera());
  assert.equal(drawn.length, before + 2, 'still drawn exactly once per call');
  assert.equal(installViewCulling(null), null);
  assert.deepEqual(installViewCulling({}), {});
});

test('the game builds its renderer through the wrapper', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../js/renderer3d.js', import.meta.url), 'utf8');
  assert.match(source, /import \{ installViewCulling \} from '\.\/KanoViewCulling\.js'/);
  assert.match(source, /new THREE\.WebGLRenderer\([\s\S]*?\);\s*installViewCulling\(this\.renderer\)/);
});
