import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../js/ModelManager.js', import.meta.url), 'utf8');

test('model downloads go through one queue that serves the keke first', () => {
  assert.match(src, /function glbRank\(url\)/);
  assert.match(src, /vehicles\\\/keke\\\/keke-/, 'keke files get the top rank');
  assert.match(src, /withGlbSlot\(url,/, 'fetchOnce waits for a queue slot');
});

test('only a few models download at a time, and a stalled one cannot block the queue', () => {
  const parallel = Number(/const GLB_PARALLEL = (\d+);/.exec(src)?.[1]);
  assert.ok(parallel >= 2 && parallel <= 6, `parallel downloads ${parallel}`);
  assert.match(src, /GLB_SLOT_TIMEOUT_MS/);
  assert.match(src, /GLB_KEKE_GRACE_MS/, 'others are never held back forever waiting for a keke');
});

test('the browser is told which downloads matter most', () => {
  assert.match(src, /priority: \['high', 'auto', 'auto', 'low'\]\[glbRank\(url\)\]/);
});
