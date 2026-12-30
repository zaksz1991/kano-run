import test from 'node:test';
import assert from 'node:assert/strict';

// A strict fake browser: play() is refused (NotAllowedError) unless it runs while a tap is "active", exactly like a
// phone that only starts sound from a tap. Files listed in `missing` fail to load with a media error.
const state = { activation: false, missing: new Set(), blockedAttempts: 0, heads: [] };
const listeners = new Map();
class FakeContext {
  constructor() { this.state = 'suspended'; this.destination = {}; this.sampleRate = 8000; }
  resume() { if (state.activation) this.state = 'running'; return Promise.resolve(); }
  close() { return Promise.resolve(); }
  createGain() { return { connect() {}, disconnect() {}, gain: { value: 1, setValueAtTime() {}, setTargetAtTime() {}, linearRampToValueAtTime() {} } }; }
  createBufferSource() { return { buffer: null, playbackRate: { value: 1 }, connect() {}, disconnect() {}, start() {}, stop() {} }; }
  decodeAudioData(d, ok) { const b = { sampleRate: 8000, length: 8, getChannelData: () => new Float32Array(8) }; ok?.(b); return Promise.resolve(b); }
}
class FakeAudio {
  constructor() { this.paused = true; this.ended = false; this.currentTime = 0; this.volume = 1; this.loop = false; this.handlers = {}; this.error = null; this._src = ''; }
  set src(v) { this._src = v; this.error = null; if (v) queueMicrotask(() => this.checkFile()); }
  get src() { return this._src; }
  get currentSrc() { return this._src; }
  checkFile() {
    const name = decodeURIComponent(this._src.split('/').pop());
    if (state.missing.has(name) && this._src) { this.error = { code: 4, message: 'DEMUXER_ERROR_COULD_NOT_OPEN' }; this.paused = true; this.fire('error'); }
  }
  fire(type) { for (const h of this.handlers[type] || []) h(); }
  setAttribute() {} removeAttribute(name) { if (name === 'src') this._src = ''; } load() {} pause() { this.paused = true; }
  addEventListener(type, handler) { (this.handlers[type] ||= []).push(handler); }
  canPlayType(type) { return /opus/.test(type) ? 'probably' : 'maybe'; }
  play() {
    if (!state.activation) { state.blockedAttempts += 1; return Promise.reject(Object.assign(new Error('play() failed because the user did not interact with the document first.'), { name: 'NotAllowedError' })); }
    const name = decodeURIComponent(this._src.split('/').pop());
    if (state.missing.has(name)) return Promise.reject(Object.assign(new Error('The element has no supported sources.'), { name: 'NotSupportedError' }));
    this.paused = false; return Promise.resolve();
  }
}
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.window = globalThis;
globalThis.document = {
  addEventListener(type, fn) { (listeners.get(type) || listeners.set(type, new Set()).get(type)).add(fn); },
  removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
};
globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
const events = [];
window.dispatchEvent = (e) => { events.push(e); return true; };
globalThis.AudioContext = FakeContext;
globalThis.Audio = FakeAudio;
globalThis.fetch = async (url, init) => { state.heads.push([String(url), init?.method]); return { ok: false, status: 404, headers: { get: () => 'text/html' } }; };

const logs = [];
for (const level of ['info', 'warn', 'error']) { const original = console[level]; console[level] = (...a) => { logs.push([level, a.join(' ')]); }; console[level].original = original; }

const { default: AudioManager } = await import('../js/audio.js');
const { RADIO } = await import('../js/config.js');
const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const tap = (type = 'pointerup') => { state.activation = true; for (const fn of [...(listeners.get(type) || [])]) fn({ isTrusted: true }); state.activation = false; };
const fresh = () => { state.activation = false; state.missing.clear(); logs.length = 0; events.length = 0; return new AudioManager(); };

test('the browser blocks the radio, and the next tap starts it inside the tap', async () => {
  const audio = fresh();
  audio.started = true;
  assert.equal(await audio.syncRadioStation(true), false, 'no tap yet: the browser refuses');
  assert.equal(audio.radioBlocked, true);
  assert.equal(audio.radioStatus().blockedUntilTap, true);
  assert.ok(logs.some(([l, m]) => l === 'warn' && /tap/.test(m)), 'the console explains it');
  tap('pointerup');
  await settle();
  const status = audio.radioStatus();
  assert.equal(status.playing, true, 'started by the tap');
  assert.equal(status.blockedUntilTap, false);
  assert.equal(status.file, 'radio-kano.opus.ogg');
  audio.dispose();
});

test('a script-made click does not count as a tap', async () => {
  const audio = fresh();
  audio.started = true;
  await audio.syncRadioStation(true);
  for (const fn of [...(listeners.get('click') || [])]) fn({ isTrusted: false });
  await settle();
  assert.equal(audio.radioStatus().playing, false);
  assert.equal(audio.radioBlocked, true);
  audio.dispose();
});

test('the Web Audio context wakes up inside the tap', async () => {
  const audio = fresh();
  audio.ensureContext();
  assert.equal(audio.ctx.state, 'suspended');
  tap('touchend');
  assert.equal(audio.ctx.state, 'running');
  audio.dispose();
});

test('CHANGE RADIO style call: station switching starts the new station at once, inside the tap', async () => {
  const audio = fresh();
  audio.started = true;
  state.activation = true;
  const first = audio.syncRadioStation(true); // called straight from the tap handler: no waiting before play()
  assert.equal(audio.radioAudio.paused, false, 'play() already ran synchronously inside the call');
  await first;
  const stations = RADIO.length;
  assert.equal(stations, 18);
  state.activation = false;
  audio.dispose();
});

test('a missing file falls back to your other recordings and says so', async () => {
  const audio = fresh();
  audio.started = true;
  // Freedom FM's compressed copy and its MP3 are both missing.
  state.missing.add('freedom.opus.ogg'); state.missing.add('freedom.mp3');
  const index = RADIO.findIndex((s) => /freedom/i.test(s.name));
  assert.ok(index >= 0);
  const save = (await import('../js/storage.js')).save;
  save.radioIndex = index;
  state.activation = true;
  await audio.syncRadioStation(true);
  await settle(60);
  state.activation = false;
  const status = audio.radioStatus();
  assert.equal(status.playing, true, 'the radio still plays');
  assert.equal(status.usingFallback, true);
  assert.match(status.file, /^radio-kano/);
  assert.ok(logs.some(([l, m]) => l === 'error' && /freedom/.test(m)), 'error line names the failing file');
  assert.ok(logs.some(([l, m]) => l === 'warn' && /plays instead/.test(m)));
  assert.ok(state.heads.some(([url, method]) => /freedom/.test(url) && method === 'HEAD'), 'the server is asked why (HTTP status)');
  assert.ok(events.some((e) => e.type === 'kano:radio-fallback'));
  audio.dispose();
});

test('when nothing at all can be played, the console says so once and the game keeps running', async () => {
  const audio = fresh();
  audio.started = true;
  for (const name of ['radio-kano.opus.ogg', 'radio-kano.mp3', 'ruffneck.mp3', 'freedom.opus.ogg', 'freedom.mp3']) state.missing.add(name);
  const index = RADIO.findIndex((s) => /freedom/i.test(s.name));
  (await import('../js/storage.js')).save.radioIndex = index;
  state.activation = true;
  await audio.syncRadioStation(true);
  await settle(80);
  state.activation = false;
  assert.equal(audio.radioStatus().playing, false);
  assert.ok(logs.some(([l, m]) => l === 'error' && /radio is silent/.test(m)));
  assert.equal(logs.filter(([, m]) => /radio is silent/.test(m)).length, 1);
  audio.dispose();
});

test('Muted says so in the console instead of failing silently', () => {
  const audio = fresh();
  audio.enabled = false;
  logs.length = 0;
  assert.equal(audio.start(), false);
  assert.ok(logs.some(([l, m]) => /Muted/.test(m)));
  audio.dispose();
});

test('dispose removes the tap listeners', () => {
  const audio = fresh();
  const before = [...listeners.values()].reduce((n, set) => n + set.size, 0);
  audio.dispose();
  const after = [...listeners.values()].reduce((n, set) => n + set.size, 0);
  assert.ok(after < before);
});
