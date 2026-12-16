/**
 * KANO LIFE — draw only what the camera can actually see.
 *
 * Instanced scenery (market stalls, neem trees, kerbs, shop signs ...) had frustum culling switched
 * off, because the bounding sphere three.js stores goes stale when instances move. So every one of
 * those draws was sent to the graphics chip even when it was behind the camera or far to the side.
 * We now rebuild each one's bounding sphere from its live instance matrices (only when the game
 * flags a change with instanceMatrix.needsUpdate) and let three.js cull it normally. The sphere gets
 * a 4 m margin for wind sway.
 *
 * The picture is identical, frame for frame (checked pixel by pixel in the browser): only draws that
 * cannot add a pixel are skipped. Anything that moves in a shader (rain, dust, particles, sky) is left
 * alone. Switch off with window.__kanoNoViewCulling = true (or window.kanoViewCulling.disable(),
 * which also puts every mesh back the way the game had it).
 *
 * (A shorter camera far plane that follows the fog was tried and dropped: it changed a few hundred
 * pixels near the horizon, so it was not a free saving.)
 */
import * as THREE from 'three';

const KEEP_OUT = /rain|dust|splash|spark|star|cloud|particle|smoke|confetti|firework|sky|snow|bird|insect|mosquito|fly\b|flies/i;
const RESCAN_FRAMES = 45;
const SWAY_MARGIN = 4;   // metres added to every instanced bounding sphere

const scenes = new WeakMap();   // scene -> { frame, meshes }
let enabled = true;

function nameChain(object) {
  let text = '';
  for (let o = object, i = 0; o && i < 4; o = o.parent, i += 1) text += ` ${o.name || ''}`;
  return text;
}

function eligible(mesh) {
  if (!mesh.isInstancedMesh || mesh.userData?.kanoKeepCulling === false) return false;
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  if (materials.some((m) => !m || m.isShaderMaterial || m.isRawShaderMaterial)) return false;
  return !KEEP_OUT.test(nameChain(mesh));
}

function scan(scene, state) {
  const found = [];
  scene.traverse((o) => {
    if (o.isInstancedMesh && (o.userData.kanoViewCulled || o.frustumCulled === false) && eligible(o)) found.push(o);
  });
  state.meshes = found;
}

function refreshBounds(mesh) {
  if (!mesh.parent) return;
  mesh.userData.kanoViewCulled = true;
  mesh.frustumCulled = true;
  // Rebuild the sphere only when the instances changed (the game flags every change with
  // instanceMatrix.needsUpdate, which bumps .version), so still scenery costs nothing per frame.
  const version = mesh.instanceMatrix ? mesh.instanceMatrix.version : 0;
  const ud = mesh.userData;
  if (ud.kanoBoundsVersion === version && ud.kanoBoundsCount === mesh.count && mesh.boundingSphere) return;
  ud.kanoBoundsVersion = version;
  ud.kanoBoundsCount = mesh.count;
  mesh.computeBoundingSphere();
  const sphere = mesh.boundingSphere;
  if (sphere && sphere.radius >= 0) sphere.radius += SWAY_MARGIN;
}

function prepare(scene) {
  let state = scenes.get(scene);
  if (!state) { state = { frame: 0, meshes: [] }; scenes.set(scene, state); }
  if (state.frame % RESCAN_FRAMES === 0) scan(scene, state);
  state.frame += 1;
  for (const mesh of state.meshes) refreshBounds(mesh);
}

const liveStates = new Set();

/** Used by disable(): put every registered mesh back the way the game had it. */
function restore() {
  for (const state of liveStates) {
    for (const mesh of state.meshes) mesh.frustumCulled = false;
  }
}

/**
 * Wraps one renderer's draw call. three.js defines render() on each renderer instance (not on the
 * class), so this has to be called with the renderer the game created.
 */
export function installViewCulling(webgl) {
  if (!webgl || typeof webgl.render !== 'function' || webgl.__kanoViewCulling) return webgl;
  webgl.__kanoViewCulling = true;
  const original = webgl.render;
  webgl.render = function viewCullingRender(scene, camera) {
    if (enabled && !(typeof window !== 'undefined' && window.__kanoNoViewCulling) && scene?.isScene && camera?.isPerspectiveCamera) {
      try {
        prepare(scene);
        liveStates.add(scenes.get(scene));
      } catch (error) {
        // Culling is an optimisation only: on any surprise, stop doing it and keep drawing as before.
        enabled = false;
        try { restore(); } catch (_) { /* nothing more to undo */ }
        console.warn('[Kano Life] view culling switched off:', error);
      }
    }
    return original.call(this, scene, camera);
  };
  return webgl;
}

if (typeof window !== 'undefined') {
  window.kanoViewCulling = {
    disable() {
      enabled = false;
      restore();
      for (const state of liveStates) state.frame = 0;
    },
    enable() { enabled = true; },
    stats() {
      let meshes = 0;
      for (const state of liveStates) meshes += state.meshes.length;
      return { enabled, meshes };
    },
  };
}
