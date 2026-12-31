import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// whistle.mp3 is KAROTA's whistle. The chase used to play a made-up square-wave siren (an oscillator), which the project rule
// forbids: every sound comes from the player's own files.
const chase = readFileSync(new URL('../js/KanoKarotaChase.js', import.meta.url), 'utf8');
const audioSource = readFileSync(new URL('../js/audio.js', import.meta.url), 'utf8');

test('the KAROTA chase makes no synthetic sound', () => {
  assert.ok(!/createOscillator|webkitAudioContext|new Ctx\(|osc\.type|\.audio\?\.ctx/.test(chase), 'no oscillator, no private audio context');
  assert.match(chase, /kanoAudioManager/);
  assert.match(chase, /\.whistle\(\{/);
});

test('KAROTA blows the whistle in a chase, when cornering you, and when an officer flags you down', () => {
  assert.match(chase, /audio\.t >= audio\.next[\s\S]*blowWhistle\(false\)/, 'bursts while the chase lasts');
  assert.match(chase, /blowWhistle\(true\);\s*\n\s*g\.ui\?\.toast\?\.\(`🚔 KAROTA cornered you/, 'a long blast when you are booked');
  assert.match(chase, /g\.state === 'EVENT' && g\.s\.event === 'karota'/, 'an officer flagging the keke down');
  assert.match(chase, /loadWhistleBuffer/, 'the 31 KB file is fetched when a chase starts');
});

test('the junction wardens still use the same whistle.mp3', () => {
  const ambience = readFileSync(new URL('../js/KanoCityAmbience.js', import.meta.url), 'utf8');
  assert.match(ambience, /a\.whistleBuffer/);
});

test('audio.whistle() plays whistle.mp3 only, with gain, length and pitch from the caller', async () => {
  const started = [];
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  globalThis.window = globalThis;
  globalThis.document = { addEventListener() {}, removeEventListener() {} };
  globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
  const makeBuffer = () => { const data = new Float32Array(8000); for (let i = 800; i < 7600; i += 1) data[i] = 0.4 * Math.sin(i / 3); return { sampleRate: 8000, length: data.length, getChannelData: () => data }; };
  globalThis.AudioContext = class {
    constructor() { this.state = 'running'; this.destination = {}; this.sampleRate = 8000; }
    resume() { return Promise.resolve(); } close() { return Promise.resolve(); }
    createOscillator() { throw new Error('a made-up sound was requested'); }
    createGain() { return { connect() {}, disconnect() {}, gain: { value: 1 } }; }
    createBufferSource() { const s = { buffer: null, playbackRate: { value: 1 }, connect() {}, disconnect() {}, start: (...a) => started.push({ args: a, rate: s.playbackRate.value, gain: s.gain }), stop() {} }; return s; }
    decodeAudioData(d, ok) { const b = makeBuffer(); ok?.(b); return Promise.resolve(b); }
  };
  globalThis.Audio = class { constructor() { this.paused = true; } setAttribute() {} addEventListener() {} removeAttribute() {} load() {} pause() {} canPlayType() { return 'maybe'; } play() { return Promise.resolve(); } set src(v) {} };
  const urls = [];
  globalThis.fetch = async (url) => { urls.push(String(url)); return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) }; };
  const { default: AudioManager } = await import('../js/audio.js');
  const audio = new AudioManager();
  assert.equal(audio.whistle({ gain: 0.8 }), false, 'the first call starts the one-time load');
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(audio.whistleBuffer, 'whistle.mp3 is decoded');
  assert.ok(urls.some((u) => /\/assets\/models\/audio\/whistle\.mp3$/.test(u)), 'it is your whistle.mp3');
  assert.equal(audio.whistle({ gain: 0.8, duration: 1.0, rate: 1.1 }), true);
  const last = started.at(-1);
  assert.equal(last.args.length, 3, 'start(when, offset, duration)');
  assert.equal(last.args[2], 1.0);
  assert.ok(last.args[1] > 0.05 && last.args[1] < 0.2, `starts at the first sound, not the silence (${last.args[1]})`);
  assert.equal(last.rate, 1.1);
  assert.equal(audio.whistle(), true, 'no options: the whole whistle');
  assert.equal(started.at(-1).args.length, 2);
  audio.dispose();
});
