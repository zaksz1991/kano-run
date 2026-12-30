/**
 * Road bends and hills. The game's road is a straight 1-D strip, so both are
 * pure view effects: every vertex is pushed sideways (bends) and up or down
 * (hills) in camera space by k * depth^2 (the classic "curved world" shader).
 * The road, kerbs, flyover, traffic and scenery all move together, so nothing
 * separates; driving, lanes and collisions are untouched because the keke sits
 * at depth ~0. The pick-up/drop-off labels use projectBent() so they stay on
 * the (bent) person or stop they point at.
 *
 * It only touches the built-in vertex projection chunk and a shared uniform, so
 * it costs nothing measurable on the GPU.
 */
import * as THREE from 'three';
import { Renderer3D } from './renderer3d.js';

const SHARED = { value: 0 };
const HILL = { value: 0 };
const NO_HILL = { value: 0 };
// Hills only lift or drop what is within this distance (squared): beyond it the offset stops growing, so the far sky and fog stay put.
const HILL_CAP = 160 * 160;
// Two-way road: everything left of the keke's carriageway is pushed this many metres further left,
// opening room for the median and the oncoming carriageway (see KanoTwoWayRoad.js).
const SHIFT = { value: 0 };
const NO_SHIFT = { value: 0 };
const NO_BEND = { value: 0 };
export const KANO_LEFT_SHIFT = 9.5;
export const KANO_SHIFT_UNIFORM = SHIFT;
const PATCHED = Symbol.for('kano.life.curvedWorld.v1');

if (!THREE.ShaderChunk[PATCHED] && THREE.ShaderChunk.project_vertex && THREE.ShaderChunk.fog_pars_vertex) {
  THREE.ShaderChunk.fog_pars_vertex += '\nuniform float kanoCurve;\nuniform float kanoShift;\nuniform float kanoHill;\n';
  THREE.ShaderChunk.project_vertex = THREE.ShaderChunk.project_vertex.replace(
    'mvPosition = modelViewMatrix * mvPosition;',
    'if (kanoShift > 0.0) { vec4 kwp = modelMatrix * mvPosition; if (kwp.x < -5.7) { mvPosition.xyz += inverse(mat3(modelMatrix)) * vec3(-kanoShift, 0.0, 0.0); } }\n\tmvPosition = modelViewMatrix * mvPosition;\n\tmvPosition.x += kanoCurve * mvPosition.z * mvPosition.z;\n\tmvPosition.y += kanoHill * min(mvPosition.z * mvPosition.z, ' + HILL_CAP.toFixed(1) + ');',
  );
  // The shadow-map depth shaders do not include fog_pars_vertex, so they need the two uniforms declared as well,
  // or they fail to compile ("kanoShift undeclared") and no shadow is ever drawn.
  for (const lib of [THREE.ShaderLib.depth, THREE.ShaderLib.distanceRGBA]) {
    if (lib?.vertexShader && !lib.vertexShader.includes('uniform float kanoShift')) {
      lib.vertexShader = 'uniform float kanoCurve;\nuniform float kanoShift;\nuniform float kanoHill;\n' + lib.vertexShader;
    }
  }
  const original = THREE.Material.prototype.onBeforeCompile;
  THREE.Material.prototype.onBeforeCompile = function kanoCurveBeforeCompile(shader, renderer) {
    if (shader?.uniforms) {
      // Shadows are cast in true world space: the bend and the sideways shift are only for the camera's picture.
      const depthPass = Boolean(this?.isMeshDepthMaterial || this?.isMeshDistanceMaterial);
      shader.uniforms.kanoCurve = depthPass ? NO_BEND : SHARED;
      shader.uniforms.kanoHill = depthPass ? NO_HILL : HILL;
      shader.uniforms.kanoShift = depthPass || this?.userData?.kanoNoShift ? NO_SHIFT : SHIFT;
    }
    return original.call(this, shader, renderer);
  };
  Object.defineProperty(THREE.ShaderChunk, PATCHED, { value: true, enumerable: false });
}

let phase = 0;
let hillPhase = 0;
let travelled = 0;
let eased = 0;
let easedHill = 0;
// Sideways: about 9 m at 100 m on the biggest bend (it was 5.5 m, which on a phone read as a straight road).
const MAX_BEND = 0.0009;
// Up and down: a climb lifts the road 6 m at 100 m; a crest drops it 3.5 m (the road then disappears over the top about 100 m ahead).
const MAX_CLIMB = 0.0006;
const MAX_CREST = 0.00035;
// The first stretch of every drive is flat, so the title screen and the first seconds look as they always did.
const FLAT_START = 180;

/**
 * The ground, shoulders and road-edge strips were each ONE long quad (4 corner points, up to 270 m). Bending moves only vertices, so a
 * long quad cannot curve, and a hill lifts its far corners and tilts the whole plane up through the camera. Cut each into 6 m rows
 * (a few hundred triangles in all) so they follow the bend and the hills like everything else.
 */
const ROW = 6;
function tessellateLongPlanes(root) {
  let changed = 0;
  root.traverse((mesh) => {
    if (!mesh.isMesh || mesh.isInstancedMesh || mesh.userData.kanoTessellated) return;
    const g = mesh.geometry;
    const q = g?.parameters;
    if (g?.type !== 'PlaneGeometry' || !q || q.heightSegments !== 1 || !(q.height >= 60)) return;
    mesh.userData.kanoTessellated = true;
    mesh.geometry = new THREE.PlaneGeometry(q.width, q.height, q.widthSegments || 1, Math.ceil(q.height / ROW));
    changed += 1;
  });
  return changed;
}

/** True while a flyover is in (or about to be in) view. Its deck is a fixed model, so hills fade out around it. */
function flyoverNear(renderer) {
  for (const f of renderer?.flyovers || []) {
    if (f?.visible !== false && f.position.z > -430 && f.position.z < 200) return true;
  }
  return false;
}

const _bent = new THREE.Vector3();
/**
 * Projects a world point to normalised screen space the way the bent road is drawn (same sideways shift, bend and hill as the
 * vertex shader), so a label stays on the person or stop it points at. `out` may be `point` itself.
 */
export function projectBent(point, camera, out = point) {
  _bent.copy(point);
  if (SHIFT.value > 0 && _bent.x < -5.7) _bent.x -= SHIFT.value;
  _bent.applyMatrix4(camera.matrixWorldInverse);
  const z2 = _bent.z * _bent.z;
  _bent.x += SHARED.value * z2;
  _bent.y += HILL.value * Math.min(z2, HILL_CAP);
  return out.copy(_bent.applyMatrix4(camera.projectionMatrix));
}

if (typeof window !== 'undefined') {
  window.kanoCurvedWorld = {
    shared: SHARED,
    hill: HILL,
    project: projectBent,
    off: () => { SHARED.value = 0; HILL.value = 0; Renderer3D.prototype.__kanoCurveOff = true; },
  };
}

if (!Renderer3D.prototype[PATCHED]) {
  const draw = Renderer3D.prototype.draw;
  if (typeof draw === 'function') {
    Renderer3D.prototype.draw = function drawWithCurvedWorld(state, deltaSeconds, ...args) {
      try {
        if (!this.__kanoCurveFlushed && this.scene) {
          // Materials compiled before this module loaded need one recompile to bend.
          this.__kanoCurveFlushed = true;
          this.scene.traverse((o) => {
            const m = o.material;
            (Array.isArray(m) ? m : [m]).forEach((x) => { if (x) x.needsUpdate = true; });
          });
        }
        const dt = Math.max(0, Math.min(0.05, Number(deltaSeconds) || 0));
        const nowMs = typeof performance !== 'undefined' ? performance.now() : 0;
        if (this.world && nowMs - (this.__kanoTessAt || 0) > 4000) { this.__kanoTessAt = nowMs; tessellateLongPlanes(this.world); }
        const road = this.lifeScene === 'road' && !Renderer3D.prototype.__kanoCurveOff;
        const speed = Math.abs(Number(state?.speed) || 0);
        phase += speed * dt * 0.0026;
        hillPhase += speed * dt * 0.0019;
        travelled += speed * dt;
        const ramp = Math.max(0, Math.min(1, travelled / FLAT_START));
        // Two slow sines so bends vary in length and direction, with short straights between them.
        const wave = Math.sin(phase) * 0.7 + Math.sin(phase * 0.43 + 1.3) * 0.5;
        const shaped = Math.sign(wave) * Math.max(0, Math.abs(wave) - 0.1) / 1.1;
        const target = road ? Math.max(-1, Math.min(1, shaped)) * MAX_BEND * ramp : 0;
        eased += (target - eased) * Math.min(1, dt * 1.2);
        // Hills use their own, slower, unrelated waves so a climb does not always arrive with a bend.
        const rise = Math.sin(hillPhase + 0.9) * 0.65 + Math.sin(hillPhase * 0.37 + 2.1) * 0.55;
        const hillShaped = Math.sign(rise) * Math.max(0, Math.abs(rise) - 0.15) / 1.05;
        const hillTarget = road && !flyoverNear(this) ? Math.max(-1, Math.min(1, hillShaped)) * (hillShaped >= 0 ? MAX_CLIMB : MAX_CREST) * ramp : 0;
        easedHill += (hillTarget - easedHill) * Math.min(1, dt * 0.9);
        SHIFT.value = road && this.world?.visible !== false && !window.kanoOneWayRoad ? KANO_LEFT_SHIFT : 0;
        SHARED.value = typeof window !== 'undefined' && typeof window.kanoCurvedWorld?.force === 'number' ? window.kanoCurvedWorld.force : eased;
        HILL.value = typeof window !== 'undefined' && typeof window.kanoCurvedWorld?.forceHill === 'number' ? window.kanoCurvedWorld.forceHill : easedHill;
      } catch (_) { SHARED.value = 0; HILL.value = 0; }
      return draw.call(this, state, deltaSeconds, ...args);
    };
  }
  Object.defineProperty(Renderer3D.prototype, PATCHED, { value: true, configurable: false });
}
