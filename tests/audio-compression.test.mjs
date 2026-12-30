import test from 'node:test';
import assert from 'node:assert/strict';
import { AUDIO_ASSET_ROOT, OPUS_AUDIO_MIME, resolveAudioAsset, supportsOpusAudio, switchToMp3Fallback } from '../js/audio-format.js';
import { ACTIVE_AUDIO_TRACKS } from '../scripts/compress-audio.mjs';

const variants = Object.freeze({
  'engine.mp3': 'engine.opus.ogg',
  'radio-kano.mp3': 'radio-kano.opus.ogg',
});

test('Opus support detection accepts the browser maybe/probably responses and fails closed', () => {
  assert.equal(supportsOpusAudio({ canPlayType: (mime) => mime === OPUS_AUDIO_MIME ? 'probably' : '' }), true);
  assert.equal(supportsOpusAudio({ canPlayType: () => 'maybe' }), true);
  assert.equal(supportsOpusAudio({ canPlayType: () => '' }), false);
  assert.equal(supportsOpusAudio({ canPlayType: () => { throw new Error('probe failed'); } }), false);
  assert.equal(supportsOpusAudio(null), false);
});

test('registered compressed variants are selected only if the browser supports Opus', () => {
  assert.deepEqual(resolveAudioAsset('radio-kano.mp3', variants, true), {
    url: `${AUDIO_ASSET_ROOT}radio-kano.opus.ogg`,
    fallbackUrl: `${AUDIO_ASSET_ROOT}radio-kano.mp3`,
    format: 'opus',
    mp3Url: `${AUDIO_ASSET_ROOT}radio-kano.mp3`,
  });
  assert.equal(resolveAudioAsset('radio-kano.mp3', variants, false).url, `${AUDIO_ASSET_ROOT}radio-kano.mp3`);
  assert.equal(resolveAudioAsset('radio-kano.mp3', {}, true).format, 'mp3');
});

test('audio asset resolution rejects traversal and non-audio paths', () => {
  assert.equal(resolveAudioAsset('../secret.mp3', variants, true), null);
  assert.equal(resolveAudioAsset('folder/radio-kano.mp3', variants, true), null);
  assert.equal(resolveAudioAsset('radio-kano.wav', variants, true), null);
});

test('Ogg playback failure can switch to MP3 exactly once without touching the original file', () => {
  const player = {
    src: `${AUDIO_ASSET_ROOT}radio-kano.opus.ogg`,
    __kanoAudioFallbackUrl: `${AUDIO_ASSET_ROOT}radio-kano.mp3`,
    __kanoAudioFallbackUsed: false,
    loadCount: 0,
    load() { this.loadCount += 1; },
  };
  assert.equal(switchToMp3Fallback(player), true);
  assert.equal(player.src, `${AUDIO_ASSET_ROOT}radio-kano.mp3`);
  assert.equal(player.__kanoAudioUsingMp3Fallback, true);
  assert.equal(player.loadCount, 1);
  assert.equal(switchToMp3Fallback(player), false);
  assert.equal(player.loadCount, 1);
});

test('audio compression converts only the tracks where Opus really saves data, and keeps source MP3s as fallbacks', () => {
  assert.deepEqual(ACTIVE_AUDIO_TRACKS.map(({ file }) => file), [
    'engine.mp3', 'horn.mp3', 'radio-kano.mp3', 'freedom.mp3',
    'Muhuyi_Magaji_Rimin_gado_daba.mp3', 'Muhuyi_Magaji_Rimin_gado_koyi.mp3',
    'Muhuyi_Magaji_Rimin_gado_kwaya.mp3', 'Muhuyi_Magaji_Rimin_gado_tauri.mp3', 'keke_argument.aac',
  ]);
  assert.ok(ACTIVE_AUDIO_TRACKS.every(({ bitrate, channels }) => /^\d+k$/.test(bitrate) && Number.parseInt(bitrate, 10) >= 24 && Number.parseInt(bitrate, 10) <= 48 && channels === 1));
});

test('the registered Opus files exist, are smaller than their MP3 sources and the MP3s are still there', async () => {
  const { readFileSync, statSync, existsSync } = await import('node:fs');
  const registry = readFileSync(new URL('../js/audio-variants.generated.js', import.meta.url), 'utf8');
  const entries = [...registry.matchAll(/"([^"]+\.(?:mp3|aac))":\s*"([^"]+\.ogg)"/g)];
  assert.deepEqual(entries.map((m) => m[1]).sort(), [
    'Muhuyi_Magaji_Rimin_gado_daba.mp3', 'Muhuyi_Magaji_Rimin_gado_koyi.mp3', 'Muhuyi_Magaji_Rimin_gado_kwaya.mp3',
    'Muhuyi_Magaji_Rimin_gado_tauri.mp3', 'engine.mp3', 'freedom.mp3', 'horn.mp3', 'keke_argument.aac', 'radio-kano.mp3',
  ]);
  for (const [, mp3, ogg] of entries) {
    const dir = new URL('../public/assets/models/audio/', import.meta.url);
    assert.ok(existsSync(new URL(ogg, dir)), `${ogg} exists`);
    assert.ok(existsSync(new URL(mp3, dir)), `${mp3} kept as the fallback`);
    assert.ok(statSync(new URL(ogg, dir)).size < statSync(new URL(mp3, dir)).size, `${ogg} is smaller`);
  }
});
