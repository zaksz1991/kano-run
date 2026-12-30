import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const audio = readFileSync('js/audio.js', 'utf8');
const config = readFileSync('js/config.js', 'utf8');
const ui = readFileSync('js/ui.js', 'utf8');
const DIR = 'public/assets/models/audio/';

const files = () => {
  const block = audio.match(/const RADIO_FILES = \[([\s\S]*?)\n\];/)[1];
  return [...block.matchAll(/\[([^\]]*)\]/g)].map((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]));
};
const stations = () => {
  const list = config.match(/export const RADIO=\[(.*?)\];/)[1];
  return [...list.matchAll(/\{name:'([^']+)'(?:,freq:'([^']*)')?\}/g)].map((m) => ({ name: m[1], freq: m[2] || '' }));
};

test('every station has exactly one list of files, in the same order', () => {
  assert.equal(stations().length, files().length);
  assert.ok(files().every((f) => f.length >= 1));
  const names = stations().map((s) => s.name);
  assert.equal(new Set(names).size, names.length, 'two stations share a name');
});

test('every file a station plays exists, is a real recording and has a volume', () => {
  const table = Object.fromEntries([...audio.matchAll(/'([\w-]+\.(?:mp3|aac))': ([\d.]+),/g)].map((m) => [m[1], Number(m[2])]));
  for (const f of files().flat()) {
    assert.ok(existsSync(DIR + f), `${f} is missing`);
    assert.ok(readFileSync(DIR + f).length > 50_000, `${f} is too small`);
    assert.ok(f in table, `${f} has no volume`);
  }
});

test('the stations added from the unused files play those files', () => {
  const pairs = {
    'Kano Radio': ['kano-radio.mp3'],
    'Kwankwasiyya Radio': ['kwankwasiyya-radio.mp3'],
    'Igbo Radio': ['igbo-radio.mp3', 'Igbo.mp3'],
    'Yoruba Radio': ['yoruba-radio.mp3', 'yoruba.mp3'],
    'Nigeria Radio': ['nigeria.mp3'],
    'RuffNeck Radio 1': ['ruffneck.mp3'],
    'RuffNeck Radio 2': ['ruffneck-2.mp3'],
    'RuffNeck Radio 3': ['Muhuyi_Magaji_Rimin_gado_daba.mp3'],
    'RuffNeck Radio 4': ['Muhuyi_Magaji_Rimin_gado_koyi.mp3'],
    'RuffNeck Radio 5': ['Muhuyi_Magaji_Rimin_gado_kwaya.mp3'],
    'RuffNeck Radio 6': ['Muhuyi_Magaji_Rimin_gado_tauri.mp3'],
    'RuffNeck Radio 7': ['keke_argument.aac'],
  };
  const s = stations(); const f = files();
  for (const [name, list] of Object.entries(pairs)) {
    const i = s.findIndex((x) => x.name === name);
    assert.ok(i >= 0, `${name} is not a station`);
    assert.deepEqual(f[i], list);
  }
});

test('a station with two files plays them in turn; one file repeats', () => {
  assert.match(audio, /player\.loop = programmes\.length < 2;/);
  assert.match(audio, /player\.addEventListener\('ended'/);
  assert.match(audio, /\(\(player\.__kanoAltIndex \|\| 0\) \+ 1\) % programmes\.length/);
});

test('stations without a frequency never show "undefined" in the toast or the HUD', () => {
  assert.doesNotMatch(ui, /\$\{game\.s\.radio\.freq\}`\)/);
  assert.match(ui, /radio\.freq \? ` \$\{game\.s\.radio\.freq\}` : ''/);
  assert.match(ui, /state\.radio\.freq \? ` \$\{state\.radio\.freq\}` : ''/);
});

test('no audio file in the folder is left off the radio (only the engine, horn and whistle effects and the .opus.ogg copies are not stations)', () => {
  // Rule: any recording that is not a station of its own goes on the next "RuffNeck Radio N". Add it to RADIO (js/config.js),
  // RADIO_FILES and RADIO_VOLUME (js/audio.js) and, for a big file, to ACTIVE_AUDIO_TRACKS (scripts/compress-audio.mjs).
  const used = new Set([...files().flat(), 'engine.mp3', 'horn.mp3', 'whistle.mp3']);
  const loose = readdirSync(DIR).filter((f) => /\.(mp3|aac|ogg|wav|m4a|flac)$/i.test(f) && !/\.opus\.ogg$/i.test(f) && !used.has(f));
  assert.deepEqual(loose, [], `these files are on no station: ${loose.join(', ')}`);
});

test('every compressed .opus.ogg copy belongs to a registered original', () => {
  const registry = readFileSync('js/audio-variants.generated.js', 'utf8');
  for (const f of readdirSync(DIR).filter((x) => /\.opus\.ogg$/i.test(x))) assert.ok(registry.includes(`"${f}"`), `${f} is not in the registry`);
});

test('the RuffNeck stations are numbered 1, 2, 3 ... in order, one per leftover recording', () => {
  const names = stations().map((x) => x.name).filter((n) => /^RuffNeck Radio /.test(n));
  assert.deepEqual(names, names.map((_, i) => `RuffNeck Radio ${i + 1}`));
  assert.equal(names.length, 7);
});
