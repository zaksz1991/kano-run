import test from 'node:test';
import assert from 'node:assert/strict';

// Regression for "the radio is completely silent on my phone". On a slow connection (3G, 2G or Data Saver) the radio waits
// for the keke to arrive. It used to be woken only by the driving loop (audio.engine, once per frame while the game is in
// PLAY). A street event, a menu or a pause stops that loop, so after the keke arrived nothing started the station and it stayed
// silent (radioIndex -1, no file requested) for as long as the player stayed on that screen. The audio manager now has its own
// timer. This test never calls audio.engine(): it proves the radio starts without the driving loop.
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.window = globalThis;
globalThis.document = { addEventListener() {}, removeEventListener() {} };
globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
window.dispatchEvent = () => true;
class FakeContext {
  constructor() { this.state = 'running'; this.destination = {}; this.sampleRate = 8000; }
  resume() { return Promise.resolve(); } close() { return Promise.resolve(); }
  createGain() { return { connect() {}, disconnect() {}, gain: { value: 1, setValueAtTime() {}, setTargetAtTime() {}, linearRampToValueAtTime() {} } }; }
  createBufferSource() { return { buffer: null, playbackRate: { value: 1 }, connect() {}, disconnect() {}, start() {}, stop() {} }; }
  decodeAudioData(d, ok) { const b = { sampleRate: 8000, length: 8, getChannelData: () => new Float32Array(8) }; ok?.(b); return Promise.resolve(b); }
}
class FakeAudio {
  constructor() { this.paused = true; this.ended = false; this.currentTime = 0; this.volume = 1; this.loop = false; this.error = null; this._src = ''; }
  set src(v) { this._src = v; } get src() { return this._src; } get currentSrc() { return this._src; }
  setAttribute() {} removeAttribute() {} load() {} pause() { this.paused = true; } addEventListener() {}
  canPlayType() { return 'probably'; }
  play() { this.paused = false; return Promise.resolve(); }
}
globalThis.AudioContext = FakeContext;
globalThis.Audio = FakeAudio;
globalThis.fetch = async () => ({ ok: false, status: 404, headers: { get: () => '' } });
for (const level of ['info', 'warn', 'error']) console[level] = () => {};

let connection = { effectiveType: '3g', saveData: false, downlink: 0.1 };
Object.defineProperty(globalThis.navigator, 'connection', { get: () => connection, configurable: true });
let keke = { done: false, started: true };
window.__kanoKekeState = () => keke;
let clockShift = 0;
const realNow = Date.now.bind(Date);
Date.now = () => realNow() + clockShift;

const { default: AudioManager } = await import('../js/audio.js');
const { save } = await import('../js/storage.js');
const settle = (ms) => new Promise((r) => setTimeout(r, ms));

test('slow connection: the radio waits for the keke, then starts by itself with no driving loop running', async () => {
  const audio = new AudioManager();
  audio.start(); // the START DRIVING tap
  assert.equal(audio.radioAudio, null, 'still waiting for the keke');
  assert.ok(audio.radioRetryTimer, 'the audio manager looks again by itself');
  await settle(300);
  assert.equal(audio.radioAudio, null, 'keke not here yet');
  keke = { done: true, started: true }; // the keke arrives while the game sits on an event or menu: audio.engine() is never called
  await settle(1400);
  const status = audio.radioStatus();
  assert.equal(status.playing, true, 'the station started without the driving loop');
  assert.equal(status.station, 'Vision FM 92.1');
  assert.equal(audio.radioRetryTimer, null, 'the timer stops once the radio has started');
  audio.dispose();
});

test('slow connection: even if the keke never arrives the radio starts after the cap', async () => {
  keke = { done: false, started: true };
  const audio = new AudioManager();
  audio.start();
  assert.ok(audio.radioRetryTimer || audio.radioAudio);
  clockShift += 16000; // 16 s later
  await settle(1400);
  assert.equal(audio.radioStatus().playing, true, 'the wait always ends (15 s)');
  audio.dispose();
});

test('the retry timer is cancelled when the radio is switched off, sound is muted, or the manager is disposed', async () => {
  keke = { done: false, started: true };
  clockShift = 0;
  // a new wait window: pretend the page has just started
  const audio = new AudioManager();
  audio.radioEnabled = true;
  audio.scheduleRadioRetry();
  assert.ok(audio.radioRetryTimer);
  audio.stopRadioBed();
  assert.equal(audio.radioRetryTimer, null, 'RADIO OFF cancels it');
  audio.scheduleRadioRetry();
  audio.radioEnabled = true;
  audio.toggle(); // Sound -> Muted
  assert.equal(audio.radioRetryTimer, null, 'muting cancels it');
  audio.toggle();
  audio.scheduleRadioRetry();
  audio.dispose();
  assert.equal(audio.radioRetryTimer, null, 'dispose cancels it');
});

test('fast connection: no waiting and no timer', async () => {
  connection = { effectiveType: '4g', saveData: false, downlink: 10 };
  keke = { done: false, started: true };
  save.radioEnabled = true; // the previous test switched the radio off, and that choice is saved
  save.muted = false;
  const audio = new AudioManager();
  audio.start();
  await settle(20);
  assert.equal(audio.radioRetryTimer, null);
  assert.equal(audio.radioStatus().playing, true, 'starts at once');
  audio.dispose();
});
