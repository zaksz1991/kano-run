import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const audio = readFileSync(new URL('../js/audio.js', import.meta.url), 'utf8');
const models = readFileSync(new URL('../js/ModelManager.js', import.meta.url), 'utf8');

const ui = readFileSync(new URL('../js/ui.js', import.meta.url), 'utf8');

test('on a slow connection the radio waits for the keke, not for every model, and only when it starts by itself', () => {
  assert.match(audio, /function slowConnection\(\)/);
  assert.match(audio, /saveData/);
  assert.match(audio, /\(slow-2g\|2g\|3g\)/);
  assert.match(audio, /if \(!force && radioShouldWait\(\)\) \{\s*this\.scheduleRadioRetry\(\);\s*return false;\s*\}/, 'tapping the radio (force) always plays at once, and a deferred start schedules its own retry');
  assert.match(audio, /RADIO_WAIT_MAX_MS = 15000/, 'the wait always ends');
  assert.match(audio, /window\.__kanoKekeState\(\)/);
  assert.match(audio, /return Boolean\(keke && !keke\.done\);/);
  assert.ok(!/__kanoGlbState/.test(audio), 'the radio no longer waits for every model');
});

test('pressing the radio button starts the station inside the tap', () => {
  const handler = ui.slice(ui.indexOf("on('radio-btn', 'click'"), ui.indexOf("on('rank-btn', 'click'"));
  assert.match(handler, /syncRadioStation\?\.\(true\)/, 'forced start, so the browser lets the sound begin');
  assert.ok(handler.indexOf('save.radioIndex =') < handler.indexOf('syncRadioStation'), 'the new station is saved first');
});

test('the model queue tells the radio whether it is still busy', () => {
  assert.match(models, /window\.__kanoGlbState = \(\) => \(\{ busy: glbActive \+ glbWaiting\.length, started: glbFirstAt > 0 \}\)/);
});
