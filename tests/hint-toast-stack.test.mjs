import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../js/KanoInteractionReliability.js', import.meta.url), 'utf8');

test('pop-up messages ride above the guidance banner instead of covering it', () => {
  assert.match(src, /#game-container \.toast\{margin-bottom:var\(--kano-hint-lift,0px\)!important\}/);
  assert.match(src, /setHintLift\(Math\.ceil\(this\.hint\.offsetHeight/, 'lift follows the banner height');
  const resets = src.match(/setHintLift\(0\)/g) || [];
  assert.ok(resets.length >= 2, 'lift is cleared whenever the banner hides');
  assert.match(src, /removeProperty\('--kano-hint-lift'\)/, 'lift is cleared when the banner is removed');
});
