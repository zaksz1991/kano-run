import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const audio = readFileSync('js/audio.js', 'utf8');
const models = readFileSync('js/ModelManager.js', 'utf8');

test('every radio file has its own volume and none is quieter than the engine hum', () => {
  const files = [...audio.matchAll(/RADIO_FILES = \[([\s\S]*?)\];/g)][0][1].match(/'[^']+\.mp3'/g).map((f) => f.slice(1, -1));
  const table = Object.fromEntries([...audio.matchAll(/'([\w-]+\.mp3)': ([\d.]+),/g)].map((m) => [m[1], Number(m[2])]));
  for (const f of files) {
    assert.ok(f in table, `${f} has no radio volume`);
    // Loud masters (about -7 LUFS) get a low volume on purpose so they land at the same loudness as the rest.
    assert.ok(table[f] >= 0.1 && table[f] <= 1, `${f} volume ${table[f]} is out of range`);
  }
  // the old fixed 0.16 left most stations below the engine (0.24 of a quieter recording)
  assert.doesNotMatch(audio, /player\.volume = 0\.16;/);
  assert.match(audio, /player\.volume = radioVolumeFor\(chosenName\)/);
  assert.match(audio, /player\.volume = radioVolumeFor\(nextName\)/);
});

test('Cool FM file was raised (it was 16 dB below Radio Kano) and is still a small mono mp3', () => {
  const size = statSync('public/assets/models/audio/cool.mp3').size;
  assert.ok(size > 100_000 && size < 260_000, `cool.mp3 is ${size} bytes`);
  assert.match(audio, /'cool\.mp3': 0\.95,/);
});

test('the radio gets the whole link for its first seconds, then scenery downloads resume', () => {
  assert.match(audio, /window\.__kanoGlbHold\?\.\(\)/);
  assert.match(audio, /player\.addEventListener\('canplay', freeTheLink, \{ once: true \}\)/);
  assert.match(audio, /player\.addEventListener\('error', freeTheLink, \{ once: true \}\)/);
  assert.match(audio, /error\?\.name === 'NotAllowedError'\) \{[\s\S]*?window\.__kanoGlbRelease/, 'a blocked station lets the scenery downloads resume');
  assert.match(models, /const GLB_RADIO_HOLD_MS = 25000;/);
  assert.match(models, /if \(next\.rank > 0 && glbHoldUntil && Date\.now\(\) < glbHoldUntil\) break;/);
  // the keke itself is never held
  assert.match(models, /glbKekeDone = true; glbKekeActive -= 1; glbStartHold\(\);/);
});
