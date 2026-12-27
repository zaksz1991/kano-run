import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const audioSource = fs.readFileSync(path.join(ROOT, 'js', 'audio.js'), 'utf8');
const RADIO_DIR = path.join(ROOT, 'public', 'assets', 'models', 'audio');

test('radio source uses the one audio asset directory', () => {
  assert.match(audioSource, /const RADIO_ROOT = '\/assets\/models\/audio\/'/);
  assert.doesNotMatch(audioSource, /const RADIO_ROOTS\s*=/);
  assert.doesNotMatch(audioSource, /method:\s*['"]HEAD['"]/i);
});

test('every configured radio track exists on disk in the audio asset directory', () => {
  const expected = ['radio-kano.mp3', 'rahama.mp3', 'freedom.mp3', 'cool.mp3', 'arewa.mp3', 'wazobia.mp3',
    'kano-radio.mp3', 'kwankwasiyya-radio.mp3', 'igbo-radio.mp3', 'Igbo.mp3', 'yoruba-radio.mp3', 'yoruba.mp3', 'nigeria.mp3', 'ruffneck.mp3', 'ruffneck-2.mp3'];
  for (const filename of expected) {
    const file = path.join(RADIO_DIR, filename);
    assert.ok(fs.existsSync(file), `${filename} is missing from public/assets/models/audio`);
    assert.ok(fs.statSync(file).size > 50_000, `${filename} is too small to be a real station recording`);
    assert.ok(audioSource.includes(`'${filename}'`), `audio.js does not map ${filename}`);
  }
});

test('radio tracks are not preloaded before playback', () => {
  assert.match(audioSource, /player\.preload = 'none';/);
});
