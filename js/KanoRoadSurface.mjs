/**
 * Road surface: how the asphalt of the player's carriageway is shaded.
 *
 * The road is one 27 m wide plane covered by a small tarmac tile (a 256 px grit picture repeated every
 * 1.25 m). On its own that reads as a flat black sheet with a faint repeating pattern. This module adds,
 * inside the road's own shader and with no extra objects:
 *
 *   - soft patches of lighter and darker tarmac (a small tiling "wear" picture that repeats every 24 m,
 *     so it hides the 1.25 m repeat of the grit)
 *   - two polished wheel tracks in every lane, broken up along the road
 *   - a few faint oil drips between the tracks
 *   - red-brown Kano dust that gathers along the white edge line
 *   - a hard shoulder that is the same tarmac a little darker, fading into sand towards the kerb
 *
 * Everything here is plain functions: the picture is made from a seeded random number generator (no canvas),
 * the shader text is returned as strings, and `trackMask` / `shoulderMix` repeat the shader's arithmetic so the
 * numbers can be tested without a graphics card. It touches no lanes, collisions or stops: looks only.
 */

export const SURFACE = Object.freeze({
  laneCentres: Object.freeze([-3, 0, 3]),
  laneWidth: 3,
  edgeLineX: 4.5,        // the white line at the edge of the three lanes
  shoulderFrom: 4.55,    // tarmac beyond the line is the hard shoulder
  kerbX: 7.8,
  trackOffset: 0.8,      // wheel tracks sit this far either side of the lane centre
  trackCore: 0.18,       // half width of the full-strength part of a track
  trackFade: 0.40,       // where a track has faded out completely
  wearLength: 24,        // metres along the road before the wear picture repeats
  roadWidth: 27,         // the plane is 10 m wide, scaled 2.7 across
  wearSize: 128,         // the wear picture is 128 x 128 pixels
});

/** Small seeded random number generator (the same numbers on every device). */
export function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Smooth random values on a grid that wraps, so the picture tiles with no seam in either direction. */
function valueNoise(size, cellsX, cellsY, rand) {
  const lattice = new Float32Array(cellsX * cellsY);
  for (let i = 0; i < lattice.length; i += 1) lattice[i] = rand();
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    const fy = (y / size) * cellsY;
    const y0 = Math.floor(fy);
    const ty = fy - y0;
    const sy = ty * ty * (3 - 2 * ty);
    const ya = y0 % cellsY;
    const yb = (y0 + 1) % cellsY;
    for (let x = 0; x < size; x += 1) {
      const fx = (x / size) * cellsX;
      const x0 = Math.floor(fx);
      const tx = fx - x0;
      const sx = tx * tx * (3 - 2 * tx);
      const xa = x0 % cellsX;
      const xb = (x0 + 1) % cellsX;
      const top = lattice[ya * cellsX + xa] * (1 - sx) + lattice[ya * cellsX + xb] * sx;
      const bottom = lattice[yb * cellsX + xa] * (1 - sx) + lattice[yb * cellsX + xb] * sx;
      out[y * size + x] = top * (1 - sy) + bottom * sy;
    }
  }
  return out;
}

/** Several layers of noise added together, then stretched to use the whole 0..1 range. */
function layered(size, layers, rand) {
  const sum = new Float32Array(size * size);
  for (const [cx, cy, weight] of layers) {
    const layer = valueNoise(size, cx, cy, rand);
    for (let i = 0; i < sum.length; i += 1) sum[i] += layer[i] * weight;
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < sum.length; i += 1) { if (sum[i] < lo) lo = sum[i]; if (sum[i] > hi) hi = sum[i]; }
  const span = hi - lo || 1;
  for (let i = 0; i < sum.length; i += 1) sum[i] = (sum[i] - lo) / span;
  return sum;
}

/**
 * The wear picture, as RGBA bytes.
 *   red   soft blotches 5-7 m across (lighter and darker tarmac)
 *   green streaks about 1 m wide and 8 m long that run along the road (they break up the wheel tracks)
 *   blue  scattered spots (oil drips where they are strongest)
 */
export function generateWear(size = SURFACE.wearSize, seed = 20261221) {
  const rand = lcg(seed);
  const red = layered(size, [[4, 4, 1], [8, 8, 0.5], [16, 16, 0.25]], rand);
  const green = layered(size, [[28, 3, 1], [56, 6, 0.5]], rand);
  const blue = layered(size, [[9, 9, 1], [18, 18, 0.5]], rand);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i += 1) {
    data[i * 4] = Math.round(red[i] * 255);
    data[i * 4 + 1] = Math.round(green[i] * 255);
    data[i * 4 + 2] = Math.round(blue[i] * 255);
    data[i * 4 + 3] = 255;
  }
  return data;
}

/** How far the wear picture has scrolled, as a fraction of one repeat (always 0..1, also for backing up). */
export function scrollFraction(metres, length = SURFACE.wearLength) {
  const m = Number.isFinite(metres) ? metres : 0;
  const f = (m % length) / length;
  return f < 0 ? f + 1 : f;
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
/** GLSL smoothstep (edge0 must be below edge1, as the GLSL rules require). */
export function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** 0..1: how strongly the polished wheel tracks show at road position x (metres from the road centre). */
export function trackMask(x, s = SURFACE) {
  const ax = Math.abs(x);
  const lane = Math.floor((x + s.edgeLineX) / s.laneWidth);
  const centre = lane * s.laneWidth - s.laneWidth;
  const dx = Math.abs(x - centre);
  const onRoad = 1 - smoothstep(s.edgeLineX - 0.2, s.edgeLineX, ax);
  return (1 - smoothstep(s.trackCore, s.trackFade, Math.abs(dx - s.trackOffset))) * onRoad;
}

/** 0..1: how much of the shoulder look replaces the carriageway tarmac at x. */
export function shoulderMix(x, s = SURFACE) {
  return smoothstep(s.shoulderFrom, s.shoulderFrom + 0.15, Math.abs(x));
}

/** 0..1: how much red-brown dust drifts onto the tarmac at x (along the edge line, and again towards the kerb). */
export function dustMix(x, s = SURFACE) {
  const ax = Math.abs(x);
  const edge = smoothstep(3.5, s.edgeLineX - 0.05, ax) * (1 - smoothstep(s.shoulderFrom - 0.05, s.shoulderFrom, ax));
  const drift = smoothstep(5.0, s.kerbX - 0.2, ax);
  return Math.max(edge * 0.2, drift * 0.375); // the shader varies the drift between 0.25 and 0.5, so 0.375 on average
}

const f = (n) => Number(n).toFixed(4);

/**
 * The shader text. `vKRoadX` is the distance across the road from its centre line in metres and `vKRoadY` the
 * position along it, both worked out per corner of the plane (`scaleX` is the road mesh's own x scale).
 */
export function surfaceShaderParts(scaleX, s = SURFACE) {
  const vertexCommon = '#include <common>\nvarying float vKRoadX;\nvarying float vKRoadY;';
  const vertexBegin = `#include <begin_vertex>\nvKRoadX = position.x * ${f(scaleX)};\nvKRoadY = position.y;`;
  const fragmentCommon = [
    '#include <common>',
    'varying float vKRoadX;',
    'varying float vKRoadY;',
    'uniform sampler2D tKWear;',
    'uniform float uKWearScroll;',
    'uniform float uKRoadDetail;',
  ].join('\n');
  const fragmentMap = `#include <map_fragment>
{
  float kAx = abs(vKRoadX);
  vec3 kWear = texture2D(tKWear, vec2(vKRoadX * ${f(1 / s.roadWidth)} + 0.5, vKRoadY * ${f(1 / s.wearLength)} + uKWearScroll)).rgb;
  vec3 kTar = diffuseColor.rgb;
#ifdef USE_MAP
  if (uKRoadDetail > 0.5) {
    vec3 kGrit = texture2D(map, vMapUv * 0.413 + vec2(0.37, 0.11)).rgb;
    kTar = mix(kTar, kGrit, 0.45);
  }
#endif
  kTar *= 0.86 + 0.30 * kWear.r;
  float kLane = floor((vKRoadX + ${f(s.edgeLineX)}) / ${f(s.laneWidth)});
  float kDx = abs(vKRoadX - (kLane * ${f(s.laneWidth)} - ${f(s.laneWidth)}));
  float kOnRoad = 1.0 - smoothstep(${f(s.edgeLineX - 0.2)}, ${f(s.edgeLineX)}, kAx);
  float kTrack = (1.0 - smoothstep(${f(s.trackCore)}, ${f(s.trackFade)}, abs(kDx - ${f(s.trackOffset)}))) * kOnRoad;
  kTar *= 1.0 - kTrack * (0.10 + 0.14 * kWear.g);
  float kOil = smoothstep(0.62, 0.90, kWear.b) * (1.0 - smoothstep(0.15, 0.55, kDx)) * kOnRoad;
  kTar *= 1.0 - kOil * 0.18;
  vec3 kDust = vec3(0.26, 0.20, 0.13) * (0.6 + 0.6 * kWear.g);
  float kEdge = smoothstep(3.5, ${f(s.edgeLineX - 0.05)}, kAx) * (1.0 - smoothstep(${f(s.shoulderFrom - 0.05)}, ${f(s.shoulderFrom)}, kAx));
  kTar = mix(kTar, kDust, kEdge * 0.20);
  float kShoulder = smoothstep(${f(s.shoulderFrom)}, ${f(s.shoulderFrom + 0.15)}, kAx);
  float kDrift = smoothstep(5.0, ${f(s.kerbX - 0.2)}, kAx);
  vec3 kSide = mix(kTar * 0.62, kDust, kDrift * (0.25 + 0.25 * kWear.r));
  diffuseColor.rgb = mix(kTar, kSide, kShoulder);
}`;
  return { vertexCommon, vertexBegin, fragmentCommon, fragmentMap };
}
