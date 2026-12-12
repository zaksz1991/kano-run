import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync('js/KanoZoneTags.js', 'utf8');

test('pick-up / drop-off / fuel tags are large enough to read on a phone at a glance', () => {
  // the headline line is the only visible text: it was 10px scaled down to 0.6-0.85, i.e. 6-8px on screen
  const head = src.match(/\.kzt b\{display:block;font:900 (\d+)px/);
  assert.ok(head && Number(head[1]) >= 14, 'headline font is at least 14px');
  const scale = src.match(/const s = Math\.max\(([\d.]+), Math\.min\(([\d.]+), ([\d.]+) - it\.depth \* ([\d.]+)\)\)/);
  assert.ok(scale, 'scale formula present');
  assert.ok(Number(scale[1]) >= 0.9, 'a far tag is never shrunk below 90%');
  assert.ok(Number(scale[2]) <= 1.2, 'a near tag does not grow into a banner');
  assert.ok(Number(head[1]) * Number(scale[1]) >= 12, 'smallest on-screen lettering is at least 12px');
});

test('only two tags are shown at a time and they stay below the top HUD', () => {
  assert.match(src, /if \(n >= 2\) break;/);
  assert.match(src, /const y = Math\.max\(304, y0\);/);
});
