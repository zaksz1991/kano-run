/**
 * Your own people on every phone sidewalk (used by KanoStreetLifeMotionUpgrade on phones).
 * Each people GLB is baked once into a single static mesh in its rest pose (skinned bodies included), drawn from the
 * model's own textures and colours, then every roadside walker becomes a cheap static figure with a light walking
 * gait. One to a few draw calls per walker, no skeleton cost.
 */
import * as THREE from 'three';

const KEYS = ['pedestrian', 'pedestrianWoman', 'passengerMan', 'passengerWoman', 'passenger', 'security', 'hijabWomanA', 'hijabWomanB', 'hijabWomanC', 'hausaFlagger', 'womanShaped'];
const HEIGHT = 1.72;
const baked = new Map();
const requested = new Set();
// Walking legs and swinging arms for the baked (single-mesh) people: a vertex shader swings the lower body about the hip.
// The swing value is set per person just before it is drawn (shared materials, one draw call per walker).
const gaitUniform = { value: 0 };
function patchGait(material) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uKWalk = gaitUniform;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float kSide = position.x >= 0.0 ? 1.0 : -1.0;
      float kLeg = clamp((0.90 - position.y) / 0.90, 0.0, 1.0);
      transformed.z += kSide * uKWalk * kLeg * 0.40;
      transformed.y += max(0.0, -kSide * uKWalk) * kLeg * kLeg * 0.07;
      float kArm = step(0.95, position.y) * step(position.y, 1.55) * step(0.20, abs(position.x));
      transformed.z -= kSide * uKWalk * kArm * 0.16;`);
    shader.vertexShader = 'uniform float uKWalk;\n' + shader.vertexShader;
  };
  material.customProgramCacheKey = () => 'kano-baked-gait';
  material.dispose = () => {}; // shared by every walker of this model: never released while one is removed
}

const MAX_DRAW_CALLS_PER_PERSON = 4;

/**
 * Bakes one of your people GLBs into a single static mesh in its rest pose (skinned bodies included).
 * The picture is still drawn by the GPU from the model's own textures and colours: the old version read the texture
 * on the CPU one vertex at a time and any texture it misread (small face areas, palette textures) came out as a
 * white or wrong-coloured person, which is then covered up by random garment colours. Materials with no texture are
 * folded into vertex colours so a person stays at one to a few draw calls.
 */
function bake(model) {
  model.updateMatrixWorld(true);
  const buckets = new Map();
  const flat = { pos: [], uv: [], col: [] };
  const v = new THREE.Vector3();
  const bucketFor = (mat) => {
    if (mat.map) {
      let b = buckets.get(mat);
      if (!b) { b = { mat, textured: true, pos: [], uv: [], col: [] }; buckets.set(mat, b); }
      return b;
    }
    return flat;
  };
  model.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const geo = o.geometry;
    const p = geo.getAttribute('position');
    if (!p) return;
    const uv = geo.getAttribute('uv');
    const own = geo.getAttribute('color');
    const index = geo.index;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const total = index ? index.count : p.count;
    const groups = geo.groups && geo.groups.length ? geo.groups : [{ start: 0, count: total, materialIndex: 0 }];
    for (const grp of groups) {
      const mat = mats[grp.materialIndex] || mats[0];
      if (!mat) continue;
      const b = bucketFor(mat);
      const tint = mat.color || { r: 1, g: 1, b: 1 };
      const end = Math.min(grp.start + grp.count, total);
      for (let t = grp.start; t < end; t += 1) {
        const i = index ? index.getX(t) : t;
        if (o.isSkinnedMesh && o.getVertexPosition) o.getVertexPosition(i, v); else v.fromBufferAttribute(p, i);
        v.applyMatrix4(o.matrixWorld);
        b.pos.push(v.x, v.y, v.z);
        b.uv.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
        const useOwn = own && mat.vertexColors;
        const k = useOwn ? [own.getX(i), own.getY(i), own.getZ(i)] : [1, 1, 1];
        // untextured materials keep their colour as a vertex colour; textured ones keep it in the material
        if (b.textured) b.col.push(k[0], k[1], k[2]);
        else b.col.push(k[0] * tint.r, k[1] * tint.g, k[2] * tint.b);
      }
    }
  });

  const parts = [...buckets.values()];
  if (flat.pos.length) parts.push({ ...flat, textured: false });
  if (!parts.length || parts.length > MAX_DRAW_CALLS_PER_PERSON) return null;
  const total = parts.reduce((n, part) => n + part.pos.length / 3, 0);
  if (!total || total > 60000) return null;

  // one geometry, one group per material
  const pos = new Float32Array(total * 3);
  const uvs = new Float32Array(total * 2);
  const col = new Float32Array(total * 3);
  const g = new THREE.BufferGeometry();
  let at = 0;
  parts.forEach((part, mi) => {
    const n = part.pos.length / 3;
    pos.set(part.pos, at * 3); uvs.set(part.uv, at * 2); col.set(part.col, at * 3);
    g.addGroup(at, n, mi);
    at += n;
  });
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingBox();
  const bb = g.boundingBox;
  const h = bb.max.y - bb.min.y;
  if (!(h > 0.05)) return null;
  const s = HEIGHT / h;
  g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  g.scale(s, s, s);
  g.computeVertexNormals();
  g.computeBoundingBox(); g.computeBoundingSphere();

  const materials = parts.map((part) => {
    const mat = part.mat;
    const m = new THREE.MeshLambertMaterial({
      map: part.textured ? mat.map : null,
      color: part.textured && mat.color ? mat.color.clone() : new THREE.Color(0xffffff),
      vertexColors: part.textured ? Boolean(mat.vertexColors) : true,
      side: part.textured && mat.side === THREE.DoubleSide ? THREE.DoubleSide : THREE.FrontSide,
      alphaTest: part.textured ? (mat.alphaTest || (mat.transparent ? 0.5 : 0)) : 0,
    });
    patchGait(m);
    return m;
  });
  g.userData.kanoMaterials = materials;
  return g;
}

function ensure(R) {
  for (const key of KEYS) {
    if (baked.has(key) || requested.has(key)) continue;
    requested.add(key);
    R.models.load(key).then(() => {
      const m = R.models.getInstance(key);
      const g = m && bake(m);
      if (g) baked.set(key, g);
    }).catch(() => { requested.delete(key); });
  }
}

/** A baked person (null while the GLB is still being baked). Used by the street-life system on phones. */
export function bakedPerson(renderer, keys, index, height) {
  ensure(renderer);
  const ready = (keys && keys.length ? keys : KEYS).filter((k) => baked.has(k));
  const pool = ready.length ? ready : [...baked.keys()];
  if (!pool.length) return null;
  const key = pool[index % pool.length];
  const g = baked.get(key);
  const mats = g.userData.kanoMaterials;
  const mesh = new THREE.Mesh(g, mats.length === 1 ? mats[0] : mats);
  mesh.name = 'kano_real_person_baked';
  mesh.userData.kanoGait = 0;
  mesh.userData.sharedGeometry = true; // the baked geometry is shared by every walker of this model
  mesh.onBeforeRender = () => { gaitUniform.value = mesh.userData.kanoGait || 0; for (const m of mats) m.uniformsNeedUpdate = true; };
  // Size by the model's real height (they differ by key, 1.62-1.78 m), so every adult comes out the same height;
  // women stand a little shorter than men, as on any street.
  if (!g.userData.kanoBakedHeight) {
    g.computeBoundingBox();
    g.userData.kanoBakedHeight = Math.max(0.5, g.boundingBox.max.y - Math.min(0, g.boundingBox.min.y));
  }
  const womanKey = /woman|hijab|girl|female/i.test(key);
  mesh.scale.setScalar((height * (womanKey ? 0.96 : 1.02)) / g.userData.kanoBakedHeight);
  const holder = new THREE.Group();
  holder.name = 'kano_real_person';
  // These two GLBs face -z; the rest face +z. The street-life walker uses this to turn people the way they walk.
  holder.userData.kanoFrontSign = (key === 'pedestrian' || key === 'security') ? -1 : 1;
  holder.add(mesh);
  return holder;
}

if (typeof window !== 'undefined' && !window.__kanoMobilePedestrians) {
  window.__kanoMobilePedestrians = true;
  setInterval(() => {
    try {
      const R = window.kanoRenderer;
      if (R?.mobile && R.models && !document.hidden) ensure(R);
    } catch (_) { /* optional */ }
  }, 1800);
}
