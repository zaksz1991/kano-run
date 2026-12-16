import test from 'node:test';
import assert from 'node:assert/strict';

// Fake browser: counts every oscillator / buffer source so the test can see exactly what the audio manager makes.
const made = { oscillators: 0, sources: [], speak: 0 };
function makeBuffer(seconds, soundFrom) {
  const sampleRate = 8000;
  const data = new Float32Array(Math.round(seconds * sampleRate));
  for (let i = Math.round(soundFrom * sampleRate); i < data.length - 800; i += 1) data[i] = 0.4 * Math.sin(i / 3);
  return { sampleRate, length: data.length, getChannelData: () => data };
}
class FakeContext {
  constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; this.sampleRate = 8000; }
  resume() { return Promise.resolve(); }
  close() { return Promise.resolve(); }
  createOscillator() { made.oscillators += 1; return { connect() {}, start() {}, stop() {}, disconnect() {}, frequency: { setValueAtTime() {}, setTargetAtTime() {}, exponentialRampToValueAtTime() {} }, addEventListener() {} }; }
  createGain() { return { connect() {}, disconnect() {}, gain: { value: 1, setValueAtTime() {}, setTargetAtTime() {}, linearRampToValueAtTime() {} } }; }
  createBiquadFilter() { return { connect() {}, disconnect() {}, frequency: { value: 0, setTargetAtTime() {} }, Q: {} }; }
  createBuffer() { return { getChannelData: () => new Float32Array(8) }; }
  createBufferSource() {
    const s = { buffer: null, playbackRate: { value: 1 }, connect() {}, disconnect() {}, started: null, start(...a) { s.started = a; }, stop() {} };
    made.sources.push(s);
    return s;
  }
  decodeAudioData(data, ok) { const b = makeBuffer(2.8, 0.84); ok?.(b); return Promise.resolve(b); }
}
class FakeAudio {
  constructor() { this.style = {}; this.paused = true; this.currentTime = 0; this.volume = 1; this.playbackRate = 1; }
  setAttribute() {} addEventListener() {} removeAttribute() {} load() {} pause() {}
  canPlayType() { return ''; }
  play() { this.paused = false; return Promise.resolve(); }
}
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.window = globalThis;
globalThis.AudioContext = FakeContext;
globalThis.Audio = FakeAudio;
globalThis.SpeechSynthesisUtterance = class { };
globalThis.speechSynthesis = { cancel() {}, speak() { made.speak += 1; } };
globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });

const { default: AudioManager } = await import('../js/audio.js');
const settle = () => new Promise((r) => setTimeout(r, 20));

test('no made-up sound: engine layer, tones, beeps, chimes, thuds and spoken voice all stay silent', async () => {
  const audio = new AudioManager();
  audio.start();
  audio.engine(40, { throttle: 1 });
  audio.engine(60, { throttle: 1 });
  assert.equal(audio.playTone({ frequency: 440 }), false);
  assert.equal(audio.beep(440, 0.1), false);
  assert.equal(audio.pickup(), false);
  assert.equal(audio.crash(), false);
  assert.equal(audio.speak('hello'), false);
  assert.equal(audio.playSyntheticHorn(), false);
  assert.equal(made.oscillators, 0, 'no oscillator was created');
  assert.equal(made.speak, 0, 'no computer voice was spoken');
  audio.dispose();
});

test('the horn plays your horn.mp3 from where the sound really starts, not from the silence', async () => {
  made.sources.length = 0;
  const audio = new AudioManager();
  audio.start();
  await settle();
  assert.ok(audio.hornBuffer, 'horn.mp3 was decoded');
  assert.ok(audio.hornOffset > 0.8 && audio.hornOffset < 0.85, `measured start ${audio.hornOffset}`);
  made.sources.length = 0;
  assert.equal(audio.horn(), true);
  assert.equal(made.sources.length, 1);
  assert.equal(made.sources[0].started[1], audio.hornOffset);
  audio.dispose();
});

test('when the horn file is not ready and cannot play, the horn stays silent instead of buzzing', async () => {
  made.oscillators = 0;
  const audio = new AudioManager();
  audio.hornAudioFailed = true;
  audio.hornBufferLoading = true; // decode still running
  assert.equal(audio.horn(), false);
  assert.equal(made.oscillators, 0);
  audio.dispose();
});

test('whistle uses whistle.mp3 once decoded', async () => {
  made.sources.length = 0;
  const audio = new AudioManager();
  audio.start();
  assert.equal(audio.whistle(), false); // starts the decode
  await settle();
  made.sources.length = 0;
  assert.equal(audio.whistle(), true);
  assert.equal(made.sources.length, 1);
  audio.dispose();
});
