import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const image = new URL('../public/assets/kano-life-keke-hero.webp', import.meta.url);

test('the menu keke picture is small and does not outrank the game scripts', () => {
  // It is shown in a box at most 340 CSS px wide. At 202 KB and "high" priority it took a fifth of a slow phone's first minute.
  assert.ok(statSync(image).size < 100 * 1024, `menu image is ${statSync(image).size} bytes`);
  const tag = /<img[^>]*kano-life-keke-hero\.webp[^>]*>/.exec(html)?.[0] || '';
  assert.ok(tag, 'the menu image tag exists');
  assert.match(tag, /fetchpriority="low"/);
  assert.doesNotMatch(tag, /fetchpriority="high"/);
  // The size attributes match the file (840 px wide, same shape as before), so the page does not jump when it arrives.
  const buffer = readFileSync(image);
  assert.equal(buffer.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buffer.toString('ascii', 8, 12), 'WEBP');
  assert.match(tag, /width="840" height="563"/);
});
