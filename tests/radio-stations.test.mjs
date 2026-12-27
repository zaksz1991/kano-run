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
  const table = Object.fromEntries([...audio.matchAll(/'([\w-]+\.mp3)': ([\d.]+),/g)].map((m) => [m[1], Number(m[2])]));
  for (const f of files().flat()) {
    assert.ok(existsSync(DIR + f), `${f} is missing`);
    assert.ok(readFileSync(DIR + f).length > 50_000, `${f} is too small`);
    assert.ok(f in table, `${f} has no volume`);
  }
});

test('the five stations added from the unused files play those files', () => {
  const pairs = {
    'Kano Radio': ['kano-radio.mp3'],
    'Kwankwasiyya Radio': ['kwankwasiyya-radio.mp3'],
    'Igbo Radio': ['igbo-radio.mp3', 'Igbo.mp3'],
    'Yoruba Radio': ['yoruba-radio.mp3', 'yoruba.mp3'],
    'Nigeria Radio': ['nigeria.mp3'],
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

test('the lecture recording is on no station until its rights are confirmed', () => {
  assert.ok(existsSync(DIR + 'ruffneck-2.mp3'));
  assert.ok(!files().flat().includes('ruffneck-2.mp3'));
});

test('no audio file in the folder is left without a purpose', () => {
  const used = new Set([...files().flat(), 'engine.mp3', 'horn.mp3', 'whistle.mp3']);
  const loose = readdirSync(DIR).filter((f) => f.endsWith('.mp3') && !used.has(f));
  // ruffneck.mp3 (28 s) and ruffneck-2.mp3 (lecture) are the only ones allowed to stay unused.
  assert.deepEqual(loose.sort(), ['ruffneck-2.mp3', 'ruffneck.mp3']);
});
