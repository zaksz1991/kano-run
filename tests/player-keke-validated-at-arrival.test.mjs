import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
const mm = readFileSync(new URL('../js/ModelManager.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('main.js loads the catalogued-keke acceptance repair itself, not only with the deferred life modules', () => {
  assert.match(main, /^import '\.\/KanoKnownKekeModelAcceptanceRepair\.js';$/m);
  // The deferred template still holds the big upgrade chain, so relying on it would again race the first applyModel().
  assert.match(index, /<template id="kano-deferred-modules">[\s\S]*KanoWorldPerformanceInstancingUpgrade\.js/);
});

test('the realistic napep models lead the keke catalogue', () => {
  const block = mm.match(/keke:\s*\[([\s\S]*?)\]/)[1];
  const paths = [...block.matchAll(/'vehicles\/keke\/(keke-\d)\.glb'/g)].map((m) => m[1]);
  assert.deepEqual(paths.slice(0, 3), ['keke-5', 'keke-4', 'keke-3']);
});
