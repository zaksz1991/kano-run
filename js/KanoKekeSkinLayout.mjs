/**
 * Where the skin accessories sit on the napep. Pure numbers (no three.js) so the layout can be tested in Node.
 *
 * Coordinates are in the keke's visual pivot (KANO_KEKE_DYNAMICS_VISUAL_PIVOT): x across (right is +), y up, z along the
 * keke with the FRONT at negative z and the REAR at positive z. Measured on the real napep model: body x +-0.67, canopy top
 * y 1.62, canopy z from -0.54 (front header) to 1.2 (rear edge), rear lights at z 1.25 to 1.31, y 0.54 to 0.77.
 */
export const KEKE = Object.freeze({
  halfWidth: 0.67,
  roofY: 1.62,
  canopyFrontZ: -0.54,
  canopyRearZ: 1.2,
  rearLightZ: 1.31,
});

const range = (from, to, count) => Array.from({ length: count }, (_, i) => (count === 1 ? from : from + ((to - from) * i) / (count - 1)));

/** Bulb centres along the canopy rim: both sides, the rear edge and the front header. */
export function bulbPositions() {
  const y = 1.575;
  const x = 0.52; // the roof narrows towards the top; bulbs at the full body width hovered beside it
  const out = [];
  for (const z of range(KEKE.canopyFrontZ + 0.04, KEKE.canopyRearZ, 11)) { out.push([-x, y - 0.03, z]); out.push([x, y - 0.03, z]); }
  for (const bx of range(-0.5, 0.5, 7)) out.push([bx, y, KEKE.canopyRearZ + 0.03]);
  for (const bx of range(-0.5, 0.5, 7)) out.push([bx, y - 0.02, KEKE.canopyFrontZ]);
  return out;
}

/** Flag anchors (the top-centre of each triangle) along the rear edge and both sides of the canopy. */
export function pennantAnchors() {
  const y = 1.5;
  const out = [];
  for (const bx of range(-0.52, 0.52, 8)) out.push({ at: [bx, y, KEKE.canopyRearZ + 0.04], facing: 'rear' });
  for (const z of range(-0.4, KEKE.canopyRearZ - 0.05, 9)) { out.push({ at: [-0.63, y, z], facing: 'left' }); out.push({ at: [0.63, y, z], facing: 'right' }); }
  return out;
}

export const PENNANT_COLOURS = Object.freeze({
  'durbar-pennants': Object.freeze(['#f5c542', '#188b62', '#b94235', '#ffffff']),
  'independence-bunting': Object.freeze(['#008751', '#ffffff', '#008751']),
});

/** The rear plate: its size and where it sits. */
export const PLATE = Object.freeze({ width: 0.58, height: 0.17, depth: 0.02, at: Object.freeze([0, 0.62, 1.33]) });

/** The underglow pad under the keke. */
export const GLOW = Object.freeze({ width: 1.9, length: 3.0, y: 0.045, z: 0.05 });
