import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isLiveryYellow, recolourYellowPixels } from '../js/KanoNapepPaint.js';

const px = (...rgb) => new Uint8ClampedArray(rgb.flatMap(([r, g, b]) => [r, g, b, 255]));
const hue = (r, g, b) => {
  const mx = Math.max(r, g, b); const d = mx - Math.min(r, g, b);
  if (!d) return 0;
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60; return h < 0 ? h + 360 : h;
};

test('only the napep yellow is treated as paintable livery', () => {
  assert.equal(isLiveryYellow(46, 0.9, 0.95), true);
  assert.equal(isLiveryYellow(46, 0.9, 0.2), false, 'dark/black stays');
  assert.equal(isLiveryYellow(210, 0.8, 0.8), false, 'glass blue stays');
  assert.equal(isLiveryYellow(0, 0, 1), false, 'white stays');
  assert.equal(isLiveryYellow(0, 0.9, 0.7), false, 'red lights stay');
});

test('blue paint turns the yellow body blue (a plain colour multiply made it green) and leaves everything else alone', () => {
  const data = px([250, 200, 10], [8, 8, 8], [240, 240, 240], [30, 90, 200], [200, 20, 20]);
  const before = Array.from(data);
  const changed = recolourYellowPixels(data, '#245a9a');
  assert.equal(changed, 1);
  const h = hue(data[0], data[1], data[2]);
  assert.ok(h > 200 && h < 225, `painted pixel hue ${h} should be the blue paint hue`);
  assert.ok(data[2] > data[0] && data[2] > data[1], 'blue channel dominates');
  assert.deepEqual(Array.from(data.slice(4)), before.slice(4), 'black, white, glass and lights are untouched');
});

test('green and red paints land on their own hues; Clean White goes near white', () => {
  const green = px([250, 200, 10]); recolourYellowPixels(green, '#188b62');
  assert.ok(hue(green[0], green[1], green[2]) > 140 && hue(green[0], green[1], green[2]) < 170);
  const red = px([250, 200, 10]); recolourYellowPixels(red, '#b94235');
  const hr = hue(red[0], red[1], red[2]); assert.ok(hr < 12 || hr > 350);
  const white = px([250, 200, 10]); recolourYellowPixels(white, '#ece8dc');
  assert.ok(Math.min(white[0], white[1], white[2]) > 150, 'near-white body');
});

test('the renderer repaints a real napep from its original texture and keeps gold as the original livery', () => {
  const r = readFileSync(new URL('../js/renderer3d.js', import.meta.url), 'utf8');
  assert.match(r, /const ownLivery = hasOwnLivery\(this\.player\);/);
  assert.match(r, /color\.toLowerCase\(\) === '#f5c542' \? original : paintedNapepTexture\(original, color\)/);
  assert.match(r, /kanoOriginalMap/);
});
