/**
 * Paint for the real napep models (keke-4 / keke-5).
 *
 * Their yellow body is in the texture (a colour atlas: yellow panels and the yellow tail band; the canopy, glass, lights and
 * tyres are other colours). Multiplying that texture by a paint colour does not work: yellow x blue is dark green, yellow x purple
 * is brown. Instead the yellow pixels get the paint's hue and keep their own light and shade, and nothing else is touched.
 * One recoloured texture is built per paint and cached, so changing paint in the garage costs one canvas pass the first time.
 */
import * as THREE from 'three';

function rgbToHsv(r, g, b) {
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn;
  let h = 0;
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return [h, mx ? d / mx : 0, mx];
}

function hsvToRgb(h, s, v) {
  const c = v * s; const x = c * (1 - Math.abs(((h / 60) % 2) - 1)); const m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/** True for the napep's yellow livery pixels (warm yellow/amber, clearly saturated and bright). */
export function isLiveryYellow(h, s, v) {
  return h >= 32 && h <= 66 && s >= 0.45 && v >= 0.45;
}

/** Recolour the yellow pixels of `rgba` (Uint8ClampedArray) to `hex`, in place. Returns how many pixels changed. */
export function recolourYellowPixels(rgba, hex) {
  const target = new THREE.Color(hex);
  const [th, ts, tv] = rgbToHsv(target.r, target.g, target.b);
  const white = ts < 0.18; // Clean White: lift the yellow to near-white instead of a hue
  let changed = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 8) continue;
    const [h, s, v] = rgbToHsv(rgba[i] / 255, rgba[i + 1] / 255, rgba[i + 2] / 255);
    if (!isLiveryYellow(h, s, v)) continue;
    // keep the source's shading: its brightness relative to a full-bright yellow
    const shade = Math.min(1, v);
    const out = white
      ? hsvToRgb(th, ts * 0.6, Math.min(1, 0.55 + shade * 0.45) * Math.max(0.9, tv))
      : hsvToRgb(th, Math.min(1, ts * (0.65 + s * 0.35)), Math.min(1, shade * Math.max(0.55, tv) * 1.05));
    rgba[i] = out[0]; rgba[i + 1] = out[1]; rgba[i + 2] = out[2];
    changed += 1;
  }
  return changed;
}

const caches = new WeakMap(); // source image -> Map(hex -> texture)

/** A recoloured copy of `map` for `hex`, or null when it cannot be made (no canvas, no image). Cached per image and paint. */
export function paintedNapepTexture(map, hex) {
  try {
    const img = map?.image;
    if (!img || !(img.width > 0) || typeof document === 'undefined') return null;
    let byHex = caches.get(img);
    if (!byHex) { byHex = new Map(); caches.set(img, byHex); }
    const key = String(hex).toLowerCase();
    if (byHex.has(key)) return byHex.get(key);
    const size = Math.min(1024, img.width);
    const c = document.createElement('canvas'); c.width = size; c.height = size;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size);
    recolourYellowPixels(data.data, key);
    ctx.putImageData(data, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.flipY = map.flipY; tex.colorSpace = map.colorSpace || THREE.SRGBColorSpace;
    tex.anisotropy = map.anisotropy || 1;
    tex.wrapS = map.wrapS; tex.wrapT = map.wrapT;
    tex.needsUpdate = true;
    byHex.set(key, tex);
    return tex;
  } catch (_) { return null; }
}
