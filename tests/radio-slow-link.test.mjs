import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const audio = readFileSync(new URL('../js/audio.js', import.meta.url), 'utf8');
const models = readFileSync(new URL('../js/ModelManager.js', import.meta.url), 'utf8');

test('on a slow connection the radio waits for the models, but only when it starts by itself', () => {
  assert.match(audio, /function slowConnection\(\)/);
  assert.match(audio, /saveData/);
  assert.match(audio, /\(slow-2g\|2g\|3g\)/);
  assert.match(audio, /if \(!force && radioShouldWait\(\)\) return false;/, 'tapping the radio (force) always plays at once');
  assert.match(audio, /RADIO_WAIT_MAX_MS = 240000/, 'the wait always ends');
});

test('the model queue tells the radio whether it is still busy', () => {
  assert.match(models, /window\.__kanoGlbState = \(\) => \(\{ busy: glbActive \+ glbWaiting\.length, started: glbFirstAt > 0 \}\)/);
});
