/**
 * Real Kano kekes are yellow with a black roof. The player's keke GLB uses a colour-swatch atlas whose body swatch
 * is dark green and roof swatch brown, then the gold paint multiplied them into olive/brown mud. This recolours the
 * atlas once: dark green body -> Kano yellow, brown roof -> charcoal, bright green window -> glass blue. Other paints
 * (Arewa green, desert red ...) tint the same yellow body as before.
 */
import * as THREE from 'three';

function hsv(r, g, b) {
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn;
  let h = 0;
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return [h, mx ? d / mx : 0, mx];
}
function rgb(h, s, v) {
  const c = v * s; const x = c * (1 - Math.abs(((h / 60) % 2) - 1)); const m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

function recolour(map) {
  const img = map?.image;
  if (!img || !(img.width > 0)) return null;
  const size = Math.min(1024, img.width);
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    const [h, s, v] = hsv(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255);
    let out = null;
    if (h >= 200 && h <= 262 && s > 0.35) out = rgb(46, 0.93, Math.min(1, 0.7 + v * 0.35));
    else if (((h >= 90 && h <= 215 && s > 0.06 && ((s < 0.55 && v > 0.55) || (s < 0.72 && v > 0.82))) || (h >= 40 && h <= 75 && s > 0.08 && s < 0.5 && v > 0.7))) out = rgb(220, 0.1, 0.1 + v * 0.08);
    else if (h >= 60 && h < 160 && s >= 0.3 && v > 0.3) out = rgb(220, 0.05, 0.1 + v * 0.1);
    else if (h >= 14 && h <= 52 && s > 0.17 && v < 0.92) out = rgb(220, 0.1, 0.12 + v * 0.1);
    if (out) { px[i] = out[0]; px[i + 1] = out[1]; px[i + 2] = out[2]; }
  }
  ctx.putImageData(data, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.flipY = map.flipY; tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = map.anisotropy || 1;
  tex.needsUpdate = true;
  return tex;
}


/**
 * The keke body GLB carries two small flat round discs at the windscreen pillars (about 6 cm across, at roof height,
 * out beside the hood). From behind they read as yellow headlights floating on either side of the keke. Drop any
 * such isolated thin disc from the baked body so nothing floats beside the roof. Runs once per geometry.
 */
export function stripRoofDiscs(mesh) {
  try {
    const g = mesh?.geometry;
    if (!g || !g.index || g.userData.kanoRoofDiscsStripped) return 0;
    g.userData.kanoRoofDiscsStripped = true;
    const pos = g.attributes.position;
    const idx = g.index;
    const parent = new Int32Array(pos.count).map((_, i) => i);
    const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    const weld = new Map();
    for (let i = 0; i < pos.count; i += 1) {
      const key = `${Math.round(pos.getX(i) * 400)}|${Math.round(pos.getY(i) * 400)}|${Math.round(pos.getZ(i) * 400)}`;
      const seen = weld.get(key);
      if (seen === undefined) weld.set(key, i); else parent[find(i)] = find(seen);
    }
    const tris = idx.count / 3;
    for (let t = 0; t < tris; t += 1) {
      const a = idx.getX(t * 3); const b = idx.getX(t * 3 + 1); const c = idx.getX(t * 3 + 2);
      parent[find(b)] = find(a); parent[find(c)] = find(a);
    }
    const comps = new Map();
    for (let t = 0; t < tris; t += 1) {
      const root = find(idx.getX(t * 3));
      let comp = comps.get(root);
      if (!comp) { comp = { tris: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }; comps.set(root, comp); }
      comp.tris.push(t);
      for (let k = 0; k < 3; k += 1) {
        const vi = idx.getX(t * 3 + k);
        const xyz = [pos.getX(vi), pos.getY(vi), pos.getZ(vi)];
        for (let d = 0; d < 3; d += 1) { comp.min[d] = Math.min(comp.min[d], xyz[d]); comp.max[d] = Math.max(comp.max[d], xyz[d]); }
      }
    }
    const drop = new Set();
    for (const comp of comps.values()) {
      if (comp.tris.length < 10 || comp.tris.length > 80) continue;
      const size = comp.max.map((m, d) => m - comp.min[d]);
      const centre = comp.max.map((m, d) => (m + comp.min[d]) / 2);
      const thin = Math.min(...size);
      const wide = Math.max(...size);
      if (thin < 0.035 && wide > 0.04 && wide < 0.16 && Math.abs(centre[0]) > 0.45 && centre[1] > 1.1 && centre[1] < 1.7) {
        for (const t of comp.tris) drop.add(t);
      }
    }
    if (!drop.size) return 0;
    const kept = [];
    for (let t = 0; t < tris; t += 1) if (!drop.has(t)) kept.push(idx.getX(t * 3), idx.getX(t * 3 + 1), idx.getX(t * 3 + 2));
    g.setIndex(pos.count > 65535 ? new THREE.Uint32BufferAttribute(kept, 1) : new THREE.Uint16BufferAttribute(kept, 1));
    return drop.size;
  } catch (_) { return 0; }
}

// keke-4 / keke-5 are real napep models with their own yellow body and black canopy. This recolour was written for the
// older colour-swatch atlas (keke-3) and turns a real livery's yellow dark, so it must leave them alone.
export function hasOwnLivery(root) {
  const path = String(root?.userData?.modelPath || root?.userData?.assetPath || '');
  return /(?:^|\/)keke-[45]\.glb$/i.test(path);
}

const cache = new WeakMap();
/** Recolour any keke GLB instance (race rivals) to the same yellow/black livery. */
export function yellowize(root) {
  if (hasOwnLivery(root)) return;
  try {
    root.traverse((o) => {
      if (!o.isMesh || o.name !== 'merged_by_material') return;
      stripRoofDiscs(o);
      const m0 = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!m0?.map) return;
      const src = m0.map.image;
      let tex = cache.get(src);
      if (!tex) { tex = recolour(m0.map); if (tex) cache.set(src, tex); }
      if (!tex) return;
      const m = m0.clone(); m.map = tex; m.color.setHex(0xffffff); m.needsUpdate = true;
      o.material = m;
    });
  } catch (_) { /* optional */ }
}

function apply(R) {
  const root = R.player;
  if (!root || R.__kanoYellowKeke || hasOwnLivery(root)) return;
  let done = false;
  root.traverse((o) => {
    if (done || !o.isMesh || o.name !== 'merged_by_material') return;
    stripRoofDiscs(o);
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!m?.map) return;
    const tex = recolour(m.map);
    if (!tex) return;
    m.map = tex;
    m.needsUpdate = true;
    o.userData.kanoYellowKeke = true;
    R.__kanoYellowKeke = o;
    done = true;
  });
}

if (typeof window !== 'undefined' && !window.__kanoYellowKekeInstalled) {
  window.__kanoYellowKekeInstalled = true;
  setInterval(() => {
    try {
      const R = window.kanoRenderer;
      if (!R?.player) return;
      apply(R);
      const o = R.__kanoYellowKeke;
      if (o) {
        // gold (default paint) must not multiply the yellow into mud; other paints still tint.
        const g = window.kanoGame;
        const paintId = g?.save?.paint || g?.selectedPaint || 'gold';
        const m = Array.isArray(o.material) ? o.material[0] : o.material;
        if (paintId === 'gold' && m.color.getHex() !== 0xffffff) m.color.setHex(0xffffff);
      }
    } catch (_) { /* optional */ }
  }, 700);
}
