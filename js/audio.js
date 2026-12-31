import { save, persist } from './storage.js';
import { RADIO } from './config.js';
import { AUDIO_VARIANTS } from './audio-variants.generated.js';
import { resolveAudioAsset, supportsOpusAudio, switchToMp3Fallback } from './audio-format.js';

const clamp = (value, min, max) => {
  const n = Number(value);
  return Math.max(min, Math.min(max, Number.isFinite(n) ? n : min));
};

const ENGINE_AUDIO_FILE = 'engine.mp3';
const HORN_AUDIO_FILE = 'horn.mp3';
// horn.mp3 holds about 0.8 s of silence before the horn itself, so start playback just before the sound.
const HORN_START_OFFSET = 0.74;

const RADIO_ROOT = '/assets/models/audio/';

// Where the sound really starts in a decoded recording (horn.mp3 has about 0.8 s of silence first), found by looking
// at the samples instead of trusting a fixed number.
function firstSoundOffset(buffer) {
  try {
    const data = buffer.getChannelData(0);
    const threshold = 0.02;
    for (let i = 0; i < data.length; i += 1) {
      if (Math.abs(data[i]) > threshold) return Math.max(0, i / buffer.sampleRate - 0.015);
    }
  } catch { /* use the fixed number below */ }
  return HORN_START_OFFSET;
}

// On a slow connection the radio starts once the player's keke has arrived (the first thing the street needs), not
// after every model: that takes ten minutes or more on 3G, and the station would stay silent all that time.
// The wait always ends after 15 seconds, and pressing the radio button plays at once.
// It used to be re-checked only by the driving loop (audio.engine, 60 times a second while the keke is moving). A street event, a
// menu or a pause stops that loop, so on a 3G phone the radio could stay silent for as long as the player stayed on that screen,
// long after the keke had arrived. The audio manager now keeps its own timer (see scheduleRadioRetry).
const RADIO_WAIT_MAX_MS = 15000;
const RADIO_RETRY_EVERY_MS = 1000;
let radioWaitSince = 0;
function slowConnection() {
  try {
    const c = typeof navigator !== 'undefined' ? navigator.connection : null;
    if (!c) return false;
    return Boolean(c.saveData) || /^(slow-2g|2g|3g)$/.test(c.effectiveType || '') || (c.downlink > 0 && c.downlink < 1);
  } catch { return false; }
}
function radioShouldWait() {
  if (!slowConnection()) return false;
  if (!radioWaitSince) radioWaitSince = Date.now();
  if (Date.now() - radioWaitSince > RADIO_WAIT_MAX_MS) return false;
  try {
    const keke = typeof window !== 'undefined' && typeof window.__kanoKekeState === 'function' ? window.__kanoKekeState() : null;
    return Boolean(keke && !keke.done);
  } catch { return false; }
}

// Order must match js/config.js RADIO. These exact filenames exist in the
// project's asset manifest. Do not probe guessed directories or aliases.
// A station with two files plays them one after the other, and starts again from the first.
// Your own long recordings go on the RuffNeck stations (RuffNeck Radio 1 = ruffneck.mp3, 2 = ruffneck-2.mp3).
const RADIO_FILES = [
  ['radio-kano.mp3'],
  ['rahama.mp3'],
  ['freedom.mp3'],
  ['cool.mp3'],
  ['arewa.mp3', 'hausa-radio.mp3'],
  ['wazobia.mp3'],
  ['kano-radio.mp3'],
  ['kwankwasiyya-radio.mp3'],
  ['igbo-radio.mp3', 'Igbo.mp3'],
  ['yoruba-radio.mp3', 'yoruba.mp3'],
  ['nigeria.mp3'],
  ['ruffneck.mp3'],
  ['ruffneck-2.mp3'],
  // Every other recording in the folder that is not a station of its own goes on the next RuffNeck station.
  ['Muhuyi_Magaji_Rimin_gado_daba.mp3'], // RuffNeck Radio 3 (5 min 26 s)
  ['Muhuyi_Magaji_Rimin_gado_koyi.mp3'], // RuffNeck Radio 4 (7 min 35 s)
  ['Muhuyi_Magaji_Rimin_gado_kwaya.mp3'], // RuffNeck Radio 5 (4 min 42 s)
  ['Muhuyi_Magaji_Rimin_gado_tauri.mp3'], // RuffNeck Radio 6 (15 min 17 s)
  ['keke_argument.aac'], // RuffNeck Radio 7 (7 min 31 s). The game also plays it during a fare argument.
];
const KNOWN_RADIO_FILES = new Set(RADIO_FILES.flat());

// If none of a station's own files can be played, these recordings of yours stand in for it, so the radio is never silent.
// (Only your own files: nothing is synthesised.)
const RADIO_FALLBACK_FILES = ['radio-kano.mp3', 'ruffneck.mp3'];

// Taps and key presses that browsers accept as "the player asked for sound". A station the browser blocked is started
// again from the next one of these, inside the tap itself.
const GESTURE_EVENTS = ['pointerup', 'touchend', 'click', 'keydown'];

const radioLogged = new Set();
/** Console line for the radio. Each distinct message is printed once, so a failing station cannot flood the console. */
function radioLog(level, key, message) {
  const id = `${level}:${key}`;
  if (radioLogged.has(id)) return;
  radioLogged.add(id);
  try { (console[level] || console.log).call(console, `[Kano Radio] ${message}`); } catch { /* no console */ }
}
function mediaErrorText(player) {
  const error = player?.error;
  if (!error) return 'no error detail from the browser';
  const names = { 1: 'loading was stopped', 2: 'network error', 3: 'the file could not be decoded', 4: 'file not found or format not supported' };
  return `${names[error.code] || 'media error'} (code ${error.code}${error.message ? `: ${error.message}` : ''})`;
}
const fileOf = (url) => { try { return decodeURIComponent(String(url || '').split('?')[0].split('/').pop()); } catch { return String(url || ''); } };

// The station files were recorded at very different loudness (Nigeria Radio is 18 dB louder than Rahama). Every station is
// brought to the same level, about -17 LUFS, which is a normal phone-media level (it was -24.5, a quiet TV level that the
// engine and the street drowned out): volume = 10^((-17 - LUFS) / 20), at most 0.95. Loud masters get a low volume. Quiet
// ones (rahama, arewa, yoruba, yoruba-radio, cool, wazobia, freedom) were raised inside the file with a peak limiter,
// because an <audio> element cannot go above volume 1. LUFS measured with ffmpeg ebur128 on the file as shipped; the opus
// and mp3 copies of a station measure within 1 dB of each other, so one value covers both.
export const RADIO_VOLUME = Object.freeze({
  'radio-kano.mp3': 0.89, // -16.0 LUFS
  'rahama.mp3': 0.95, // -16.8 LUFS
  'freedom.mp3': 0.95, // -16.8 LUFS
  'cool.mp3': 0.95, // -17.4 LUFS
  'arewa.mp3': 0.95, // -16.6 LUFS
  'hausa-radio.mp3': 0.58, // -12.2 LUFS
  'wazobia.mp3': 0.95, // -17.0 LUFS
  'kano-radio.mp3': 0.35, // -7.8 LUFS
  'kwankwasiyya-radio.mp3': 0.41, // -9.2 LUFS
  'igbo-radio.mp3': 0.4, // -9.0 LUFS
  'Igbo.mp3': 0.81, // -15.2 LUFS
  'nigeria.mp3': 0.32, // -7.2 LUFS
  'ruffneck.mp3': 0.56, // -11.9 LUFS
  'ruffneck-2.mp3': 0.95, // -17.4 LUFS
  'Muhuyi_Magaji_Rimin_gado_daba.mp3': 0.63, // -13.0 LUFS
  'Muhuyi_Magaji_Rimin_gado_koyi.mp3': 0.66, // -13.4 LUFS
  'Muhuyi_Magaji_Rimin_gado_kwaya.mp3': 0.66, // -13.4 LUFS
  'Muhuyi_Magaji_Rimin_gado_tauri.mp3': 0.51, // -11.1 LUFS
  'keke_argument.aac': 0.56, // -12.0 LUFS
  'yoruba.mp3': 0.95, // -17.1 LUFS
  'yoruba-radio.mp3': 0.95, // -16.8 LUFS
});
const RADIO_VOLUME_DEFAULT = 0.5;
export function radioVolumeFor(filename) {
  const v = RADIO_VOLUME[filename];
  return Number.isFinite(v) ? v : RADIO_VOLUME_DEFAULT;
}

/**
 * Kano Life AudioManager
 * Keeps the public interface used by Game, UI and the radio controller.
 * The engine recording is pitch/volume modulated by speed and rev changes;
 * a quiet synthesised harmonic layer adds RPM response without replacing MP3.
 */
export class AudioManager {
  constructor() {
    this.ctx = null;
    this.enabled = !Boolean(save?.muted);
    this.disposed = false;
    this.started = false;

    this.hornOffset = null;
    this.hornPendingAt = 0;
    this.whistleBuffer = null;
    this.whistleLoading = false;
    this.osc = null;
    this.gain = null;
    this.harmonicOsc = null;
    this.harmonicGain = null;
    this.engineFilter = null;
    this.roadNoiseSource = null;
    this.roadNoiseFilter = null;
    this.roadNoiseGain = null;
    this.synthStarted = false;

    this.engineAudio = null;
    this.hornAudio = null;
    this.engineAudioFailed = false;
    this.hornAudioFailed = false;
    this.enginePlayBlocked = false;

    this.lastSignedSpeed = 0;
    this.lastAbsSpeed = 0;
    this.lastEngineSampleAt = 0;
    this.acceleration = 0;
    this.radioAudio = null;
    this.radioEnabled = save?.radioEnabled !== false;
    this.radioIndex = -1;
    this.radioRequestIndex = -1;
    this.radioSyncVersion = 0;
    this.radioResolveCache = new Map();
    this.opusSupported = null;
    this.radioWarned = false;
    this.radioRetryTimer = null;
    this.radioBlocked = false; // the browser refused to start the station; the next tap starts it
    this.radioFallbackUsed = false;
    this.gestureHandler = null;
    this.activeEffects = new Set();

    // Radio UI shares this instance; never create a second manager/player.
    if (typeof window !== 'undefined') {
      window.__KANO_AUDIO_MANAGER__ = this;
      window.kanoAudioManager = this;
    }
    this.installGestureUnlock();
  }

  /**
   * Browsers only let sound begin from a tap. This listens (without changing any game control) for the player's taps
   * and key presses: it wakes the Web Audio context inside the tap, and starts the radio again if the browser refused
   * it earlier (for example when it was due to start by itself after the keke finished downloading).
   */
  installGestureUnlock() {
    if (typeof document === 'undefined' || this.gestureHandler) return;
    this.gestureHandler = (event) => {
      if (event && event.isTrusted === false) return; // a script-made click does not count as a tap
      this.onUserGesture();
    };
    for (const type of GESTURE_EVENTS) document.addEventListener(type, this.gestureHandler, { capture: true, passive: true });
  }

  removeGestureUnlock() {
    if (typeof document === 'undefined' || !this.gestureHandler) return;
    for (const type of GESTURE_EVENTS) document.removeEventListener(type, this.gestureHandler, { capture: true });
    this.gestureHandler = null;
  }

  onUserGesture() {
    if (this.disposed || !this.enabled) return;
    this.ensureContext();
    if (this.enginePlayBlocked && this.started) {
      this.enginePlayBlocked = false;
      this.playEngineMedia();
    }
    if (this.radioBlocked && this.radioEnabled && this.started) {
      this.radioBlocked = false;
      radioLog('info', 'tap-retry', 'Tap received: starting the radio now.');
      void this.syncRadioStation(true);
    }
  }

  ensure() {
    return this.ensureContext();
  }

  ensureContext() {
    if (this.disposed || typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return null;
      try {
        this.ctx = new AudioContextClass();
      } catch (error) {
        console.warn('[Kano Life] Web Audio is unavailable:', error);
        return null;
      }
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  supportsOpus() {
    if (this.opusSupported !== null) return this.opusSupported;
    try {
      const probe = typeof window !== 'undefined' && typeof window.Audio === 'function'
        ? new window.Audio()
        : null;
      this.opusSupported = supportsOpusAudio(probe);
    } catch {
      this.opusSupported = false;
    }
    return this.opusSupported;
  }

  prepareAudioSource(player, filename) {
    const asset = resolveAudioAsset(filename, AUDIO_VARIANTS, this.supportsOpus(), RADIO_ROOT);
    if (!asset) throw new Error(`Unsafe audio asset filename: ${filename}`);
    player.__kanoAudioFallbackUrl = asset.fallbackUrl;
    player.__kanoAudioFallbackUsed = false;
    player.__kanoAudioUsingMp3Fallback = false;
    return asset.url;
  }

  ensureMediaAudio() {
    if (typeof window === 'undefined' || typeof window.Audio !== 'function') return;

    if (!this.engineAudio && !this.engineAudioFailed) {
      try {
        const player = new window.Audio();
        const primaryUrl = this.prepareAudioSource(player, ENGINE_AUDIO_FILE);
        player.preload = 'auto';
        player.loop = true;
        player.volume = 0.24;
        player.playbackRate = 0.78;
        player.setAttribute('playsinline', '');
        player.addEventListener('error', () => {
          if (switchToMp3Fallback(player)) {
            if (this.enabled && !this.disposed && this.started) {
              const retry = player.play();
              retry?.catch?.(() => {});
            }
            return;
          }
          this.engineAudioFailed = true;
          if (this.enabled && !this.disposed && this.started) this.startSynthEngine();
        });
        this.engineAudio = player;
        player.src = primaryUrl;
      } catch (error) {
        this.engineAudioFailed = true;
        console.warn('[Kano Life] Could not create engine audio player:', error);
      }
    }

    if (!this.hornAudio && !this.hornAudioFailed) {
      try {
        const player = new window.Audio();
        const primaryUrl = this.prepareAudioSource(player, HORN_AUDIO_FILE);
        player.preload = 'auto';
        player.loop = false;
        player.volume = 0.92;
        player.setAttribute('playsinline', '');
        player.addEventListener('error', () => {
          if (switchToMp3Fallback(player)) return;
          this.hornAudioFailed = true;
        });
        this.hornAudio = player;
        player.src = primaryUrl;
      } catch (error) {
        this.hornAudioFailed = true;
        console.warn('[Kano Life] Could not create horn audio player:', error);
      }
    }
    this.loadHornBuffer();
  }

  start() {
    if (this.disposed) return false;
    if (!this.enabled) {
      radioLog('info', 'muted', 'Sound is set to Muted, so the radio and engine stay silent. Set Sound to On in Settings.');
      return false;
    }

    this.ensureContext(); // inside START DRIVING's tap
    this.ensureMediaAudio();
    this.enginePlayBlocked = false;
    this.started = true;

    let mediaStarted = false;
    if (this.engineAudio && !this.engineAudioFailed) {
      mediaStarted = this.playEngineMedia();
    }

    // Start the RPM tone layer as well as the recording. This is what makes
    // the engine respond to changes in vehicle load rather than just playback rate.
    this.startSynthEngine();
    this.syncRadioStation(false);
    this.engine(this.lastSignedSpeed);
    return Boolean(mediaStarted || this.synthStarted || this.engineAudio);
  }

  playEngineMedia() {
    if (!this.enabled || this.disposed || !this.engineAudio || this.engineAudioFailed || this.enginePlayBlocked) {
      return false;
    }
    try {
      if (this.engineAudio.paused || this.engineAudio.ended) {
        const result = this.engineAudio.play();
        if (result && typeof result.catch === 'function') {
          result.catch((error) => {
            if (this.disposed || !this.enabled) return;
            if (error?.name === 'NotAllowedError') {
              this.enginePlayBlocked = true;
              return;
            }
            if (switchToMp3Fallback(this.engineAudio)) return;
            if (this.engineAudio?.__kanoAudioUsingMp3Fallback) return;
            this.engineAudioFailed = true;
            this.startSynthEngine();
          });
        }
      }
      return true;
    } catch (error) {
      if (switchToMp3Fallback(this.engineAudio) || this.engineAudio?.__kanoAudioUsingMp3Fallback) return false;
      this.engineAudioFailed = true;
      this.startSynthEngine();
      return false;
    }
  }

  // The engine is the player's own engine.mp3 and nothing else. The oscillator "RPM layer" that used to sit under it
  // (and take over if the file failed) is gone: no synthetic sound is played anywhere in the game.
  startSynthEngine() {
    return false;
  }

  engine(signedSpeed = 0, input = {}) {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const raw = Number(signedSpeed);
    const safeSpeed = Number.isFinite(raw) ? raw : 0;
    const speed = Math.abs(safeSpeed);
    const reversing = safeSpeed < -0.05;
    const elapsed = this.lastEngineSampleAt > 0
      ? Math.max(0.02, (nowMs - this.lastEngineSampleAt) / 1000)
      : 0.05;

    this.acceleration = clamp((speed - this.lastAbsSpeed) / elapsed, -70, 70);
    this.lastAbsSpeed = speed;
    this.lastEngineSampleAt = nowMs;
    this.lastSignedSpeed = safeSpeed;
    this.syncRadioStation(false);

    if (!this.enabled || this.disposed) {
      this.fadeEngineToSilence();
      try { this.engineAudio?.pause(); } catch {}
      return;
    }

    this.ensureMediaAudio();
    if (!this.started) this.started = true;

    const throttle = clamp(input.throttle ?? (this.acceleration > 0 ? this.acceleration / 22 : 0), 0, 1);
    const braking = clamp(input.braking ?? 0, 0, 1);
    // Passenger weight (game.js loadFactor): a loaded keke labours, with more strain and a lower note.
    const loadShare = clamp(1 - (Number(typeof window !== 'undefined' ? window.kanoGame?.s?.loadFactor : 1) || 1), 0, 0.3);
    const revLoad = clamp(throttle * (0.55 + loadShare * 1.2) + Math.max(0, this.acceleration) / 48, 0, 1);

    // Stronger speed curve plus a transient RPM rise under acceleration.
    // At zero speed the engine remains at a lower idle pitch, not silent.
    const baseRate = 0.76 + Math.min(speed, 72) * 0.0102;
    const revBoost = revLoad * (speed < 14 ? 0.20 : 0.13);
    const targetRate = clamp(baseRate + revBoost - braking * 0.035 - loadShare * 0.22, 0.74, 1.72);
    const targetVolume = clamp(
      0.23 + Math.min(speed, 90) * 0.0030 + revLoad * 0.065,
      0.23,
      0.60,
    );

    if (this.engineAudio && !this.engineAudioFailed) {
      try {
        this.engineAudio.volume = targetVolume;
        this.engineAudio.playbackRate = reversing
          ? clamp(targetRate * 0.87, 0.72, 1.48)
          : targetRate;
      } catch {
        // Some browsers restrict playback-rate updates.
      }
      this.playEngineMedia();
    }

    // Blend a quiet mechanical RPM harmonic on top of engine.mp3. The pulse
    // follows speed, acceleration and reverse gear so the sound feels coupled
    // to the keke's movement instead of being a fixed loop.
    if (!this.synthStarted) this.startSynthEngine();
    if (!this.ctx || !this.osc || !this.gain) return;

    const ctx = this.ctx;
    const time = ctx.currentTime;
    const accelRise = Math.max(0, this.acceleration);
    const engineBase = reversing ? 42 : 48;
    const speedPitch = reversing ? 0.72 : 0.94;
    const pulseHz = 5.2 + speed * 0.085 + revLoad * 4.5;
    const rpmPulse = Math.sin(time * pulseHz) * (0.8 + revLoad * 2.8);
    const frequency = clamp(engineBase + speed * speedPitch + revLoad * 13 + rpmPulse, 38, 175);
    const mediaAvailable = this.engineAudio && !this.engineAudioFailed;
    const harmonicGain = mediaAvailable
      ? clamp(0.004 + speed * 0.000075 + accelRise * 0.00020 + revLoad * 0.006, 0.004, 0.026)
      : clamp(0.026 + speed * 0.00055 + revLoad * 0.018, 0.026, 0.095);
    const roadNoise = clamp(speed * 0.00011, 0.0001, 0.012);
    const cutoff = clamp(330 + speed * 6.5 + revLoad * 170, 330, 1300);

    try {
      this.osc.frequency.setTargetAtTime(frequency, time, 0.055);
      if (this.harmonicOsc) this.harmonicOsc.frequency.setTargetAtTime(frequency * 2.03, time, 0.065);
      this.gain.gain.setTargetAtTime(harmonicGain, time, 0.065);
      this.engineFilter?.frequency.setTargetAtTime(cutoff, time, 0.075);
      this.roadNoiseGain?.gain.setTargetAtTime(mediaAvailable ? roadNoise * 0.55 : roadNoise, time, 0.1);
      this.roadNoiseFilter?.frequency.setTargetAtTime(clamp(300 + speed * 8, 300, 1450), time, 0.1);
    } catch {
      // The audio context may be closing during navigation.
    }
  }

  fadeEngineToSilence() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    try {
      this.gain?.gain.setTargetAtTime(0.0001, now, 0.06);
      this.roadNoiseGain?.gain.setTargetAtTime(0.0001, now, 0.06);
    } catch {}
  }

  // Kept so callers do not break, but it never makes a sound: every sound in the game comes from the player's files.
  playTone() {
    return false;
  }

  beep(frequency = 440, duration = 0.09, volume = 0.045) {
    return this.playTone({ frequency, duration, volume, type: 'sine', filterFrequency: 3200 });
  }

  // Decode horn.mp3 once so every press starts exactly on the horn (an <audio> seek past the leading silence is unreliable on phones).
  loadHornBuffer() {
    if (this.hornBuffer || this.hornBufferLoading || this.disposed) return;
    const ctx = this.ensureContext();
    if (!ctx || typeof fetch !== 'function') return;
    this.hornBufferLoading = true;
    fetch(`${RADIO_ROOT}${HORN_AUDIO_FILE}`)
      .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error('horn fetch'))))
      .then((data) => new Promise((resolve, reject) => { const r = ctx.decodeAudioData(data, resolve, reject); r?.then?.(resolve, reject); }))
      .then((buffer) => {
        this.hornBuffer = buffer;
        this.hornOffset = firstSoundOffset(buffer);
        // A horn pressed while the file was still decoding sounds the moment it is ready (if that is still soon enough).
        if (this.hornPendingAt && performance.now() - this.hornPendingAt < 700) this.playHornBuffer();
        this.hornPendingAt = 0;
      })
      .catch(() => { /* the <audio> path below still plays the same file */ })
      .finally(() => { this.hornBufferLoading = false; });
  }

  playHornBuffer() {
    const ctx = this.ensureContext();
    if (!ctx || !this.hornBuffer) return false;
    try {
      if (ctx.state === 'suspended') ctx.resume?.();
      const source = ctx.createBufferSource();
      source.buffer = this.hornBuffer;
      const gain = ctx.createGain();
      gain.gain.value = 1.9; // horn.mp3 peaks near 0.45, so lift it to a clearly audible level without clipping
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(0, this.hornOffset ?? HORN_START_OFFSET);
      return true;
    } catch { return false; }
  }

  // Other drivers answer your horn with the same recording, quieter and at a slightly different pitch.
  distantHorn() {
    const ctx = this.ensureContext();
    if (!this.enabled || this.disposed || !ctx || !this.hornBuffer) return false;
    try {
      const source = ctx.createBufferSource();
      source.buffer = this.hornBuffer;
      source.playbackRate.value = 0.9 + Math.random() * 0.22;
      const gain = ctx.createGain();
      gain.gain.value = 0.5;
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(0, this.hornOffset ?? HORN_START_OFFSET, 0.7);
      return true;
    } catch { return false; }
  }

  // The horn is the player's own horn.mp3 and nothing else. If it cannot play yet, the press is simply late or silent;
  // it never turns into a made-up buzz.
  horn() {
    if (!this.enabled || this.disposed) return false;
    this.loadHornBuffer();
    if (this.playHornBuffer()) return true;
    this.ensureMediaAudio();
    if (this.hornAudio && !this.hornAudioFailed) {
      try {
        const hornPlayer = this.hornAudio;
        const startAt = this.hornOffset ?? HORN_START_OFFSET;
        try { hornPlayer.currentTime = startAt; } catch { /* metadata not loaded yet */ }
        hornPlayer.volume = 0.92;
        // On the first press the file may not be decoded yet, so the seek above is ignored and the player
        // would start in the leading silence. Seek again the moment it really starts playing.
        const seekIfEarly = () => {
          try { if (hornPlayer.currentTime < startAt - 0.05) hornPlayer.currentTime = startAt; } catch { /* ignore */ }
        };
        hornPlayer.addEventListener('playing', seekIfEarly, { once: true });
        hornPlayer.addEventListener('loadedmetadata', seekIfEarly, { once: true });
        const result = hornPlayer.play();
        if (result?.catch) {
          result.catch((error) => {
            if (this.disposed || !this.enabled || error?.name === 'NotAllowedError') return;
            if (switchToMp3Fallback(this.hornAudio)) {
              const retry = this.hornAudio.play();
              retry?.catch?.(() => {});
              return;
            }
            if (this.hornAudio?.__kanoAudioUsingMp3Fallback) return;
            this.hornAudioFailed = true;
          });
        }
        return true;
      } catch {
        this.hornAudioFailed = true;
      }
    }
    // No <audio> player to use: sound the horn as soon as the decoded file is ready.
    this.hornPendingAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return false;
  }

  // These had made-up tones. There is no file of yours for them, so they stay silent rather than beep.
  playSyntheticHorn() { return false; }
  pickup() { return false; }
  crash() { return false; }

  // whistle.mp3 is the player's own recording. It is KAROTA's whistle: the junction wardens blow it, and so do the officers
  // at a checkpoint and in a chase. Options: gain (default 1), duration in seconds (default: the whole blast), rate (pitch).
  loadWhistleBuffer() {
    if (this.whistleBuffer || this.whistleLoading || this.disposed || typeof fetch !== 'function') return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.whistleLoading = true;
    fetch(`${RADIO_ROOT}whistle.mp3`)
      .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error('whistle fetch'))))
      .then((data) => new Promise((resolve, reject) => { const r = ctx.decodeAudioData(data, resolve, reject); r?.then?.(resolve, reject); }))
      .then((buffer) => { this.whistleBuffer = buffer; })
      .catch(() => {})
      .finally(() => { this.whistleLoading = false; });
  }

  whistle(options = {}) {
    if (!this.enabled || this.disposed) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (!this.whistleBuffer) {
      this.loadWhistleBuffer(); // the first whistle is late rather than missing: it sounds the next time
      return false;
    }
    try {
      const source = ctx.createBufferSource();
      source.buffer = this.whistleBuffer;
      const rate = Number(options.rate);
      if (Number.isFinite(rate) && rate > 0 && source.playbackRate) source.playbackRate.value = clamp(rate, 0.5, 2);
      const gain = ctx.createGain();
      const level = Number(options.gain);
      gain.gain.value = Number.isFinite(level) ? clamp(level, 0, 2.5) : 1;
      source.connect(gain);
      gain.connect(ctx.destination);
      const offset = firstSoundOffset(this.whistleBuffer);
      const length = Number(options.duration);
      if (Number.isFinite(length) && length > 0) source.start(0, offset, length);
      else source.start(0, offset);
      return true;
    } catch { return false; }
  }

  currentRadioIndex() {
    const count = Math.max(1, RADIO?.length || RADIO_FILES.length);
    const raw = Number(save?.radioIndex);
    const index = Number.isFinite(raw) ? Math.floor(raw) : 0;
    return ((index % count) + count) % count;
  }

  async resolveLocalAudio(filename) {
    if (!filename || typeof window === 'undefined' || !KNOWN_RADIO_FILES.has(filename)) return null;
    if (this.radioResolveCache.has(filename)) return this.radioResolveCache.get(filename);

    // Resolve deterministically from the generated variants registry. No HEAD
    // probing: the chosen station remains lazy and only loads when selected.
    const asset = resolveAudioAsset(filename, AUDIO_VARIANTS, this.supportsOpus(), RADIO_ROOT);
    const lookup = Promise.resolve(asset);
    this.radioResolveCache.set(filename, lookup);
    return lookup;
  }

  // The same answer as resolveLocalAudio, but given at once: nothing waits between a tap and player.play().
  resolveLocalAudioNow(filename) {
    if (!filename || typeof window === 'undefined' || !KNOWN_RADIO_FILES.has(filename)) return null;
    return resolveAudioAsset(filename, AUDIO_VARIANTS, this.supportsOpus(), RADIO_ROOT);
  }

  stationLabel(index) {
    const station = RADIO?.[index];
    return station ? `${station.name}${station.freq ? ` ${station.freq}` : ''}` : `station ${index}`;
  }

  /** The radio is waiting for the keke to arrive (slow connection): look again every second, whatever screen the game is on. */
  scheduleRadioRetry() {
    if (this.radioRetryTimer || this.disposed || typeof setInterval !== 'function') return;
    radioLog('info', 'waiting', 'Slow connection: the radio starts as soon as the keke has arrived (at most 15 s).');
    this.radioRetryTimer = setInterval(() => {
      if (this.disposed || !this.enabled || !this.radioEnabled) { this.cancelRadioRetry(); return; }
      if (radioShouldWait()) return;
      this.cancelRadioRetry();
      void this.syncRadioStation(false);
    }, RADIO_RETRY_EVERY_MS);
  }

  cancelRadioRetry() {
    if (!this.radioRetryTimer) return;
    try { clearInterval(this.radioRetryTimer); } catch { /* no timers */ }
    this.radioRetryTimer = null;
  }

  async syncRadioStation(force = false) {
    if (this.disposed || !this.enabled || !this.radioEnabled) return false;
    // Armed before the keke arrives, so the scenery models that start the moment it lands do not take the radio's link.
    try { window.__kanoGlbHold?.(); } catch {}
    if (!force && radioShouldWait()) {
      this.scheduleRadioRetry();
      return false;
    }
    this.cancelRadioRetry();
    const index = this.currentRadioIndex();
    if (!force && index === this.radioIndex && this.radioAudio) return true;
    if (!force && index === this.radioRequestIndex) return false;

    const version = ++this.radioSyncVersion;
    this.radioRequestIndex = index;
    this.radioBlocked = false;
    this.radioFallbackUsed = false;
    this.stopRadio();
    // Nothing below waits before player.play(), so when this runs from a tap the browser still counts the sound as
    // started by that tap. (It used to wait for a lookup first, and some phones then refused to start the station.)
    let asset = null;
    let chosenName = '';
    for (const filename of RADIO_FILES[index] || []) {
      asset = this.resolveLocalAudioNow(filename);
      if (asset) { chosenName = filename; break; }
    }
    if (!asset) {
      this.radioIndex = index;
      radioLog('error', `nofile:${index}`, `${this.stationLabel(index)} has no audio file in the game, so it stays silent.`);
      return false;
    }
    try {
      const player = new window.Audio();
      player.preload = 'none';
      const programmes = RADIO_FILES[index] || [];
      // One file repeats; a station with two files plays them in turn (the 'ended' handler below).
      player.loop = programmes.length < 2;
      player.__kanoAltIndex = Math.max(0, programmes.indexOf(chosenName));
      player.__kanoTried = new Set([chosenName]);
      player.volume = radioVolumeFor(chosenName);
      player.setAttribute('playsinline', '');
      player.__kanoAudioFallbackUrl = asset.fallbackUrl;
      player.__kanoAudioFallbackUsed = false;
      player.__kanoAudioUsingMp3Fallback = false;
      player.addEventListener('error', () => this.onRadioError(player, index));
      player.addEventListener('ended', () => {
        if (this.radioAudio !== player || programmes.length < 2) return;
        const next = ((player.__kanoAltIndex || 0) + 1) % programmes.length;
        const nextName = programmes[next];
        const nextAsset = resolveAudioAsset(nextName, AUDIO_VARIANTS, this.supportsOpus(), RADIO_ROOT);
        if (!nextAsset?.url) return;
        player.__kanoAltIndex = next;
        player.volume = radioVolumeFor(nextName);
        player.__kanoAudioFallbackUrl = nextAsset.fallbackUrl;
        player.__kanoAudioFallbackUsed = false;
        player.__kanoAudioUsingMp3Fallback = false;
        player.src = nextAsset.url;
        this.playRadioPlayer(player);
      });
      // Give the station's first seconds the whole link (see window.__kanoGlbHold in ModelManager.js).
      const freeTheLink = () => { try { window.__kanoGlbRelease?.(); } catch {} };
      try { window.__kanoGlbHold?.(); } catch {}
      player.addEventListener('canplay', freeTheLink, { once: true });
      player.addEventListener('playing', freeTheLink, { once: true });
      player.addEventListener('error', freeTheLink, { once: true });
      this.radioAudio = player;
      this.radioIndex = index;
      player.src = asset.url;
      radioLog('info', `tune:${chosenName}:${asset.format}`, `Tuning ${this.stationLabel(index)}: ${asset.url}`);
      const started = await this.playRadioPlayer(player);
      if (version !== this.radioSyncVersion) return false;
      return started;
    } catch (error) {
      radioLog('error', `start:${index}`, `Could not start ${this.stationLabel(index)}: ${error?.name || 'error'}: ${error?.message || error}`);
      this.radioAudio = null;
      this.radioIndex = -1;
      return false;
    }
  }

  /** play() with the outcome handled in one place: blocked-until-tap is remembered, everything else is logged. */
  playRadioPlayer(player) {
    let result;
    try { result = player.play(); } catch (error) { return Promise.resolve(this.onRadioPlayRejected(player, error)); }
    return Promise.resolve(result).then(() => true, (error) => this.onRadioPlayRejected(player, error));
  }

  onRadioPlayRejected(player, error) {
    if (this.radioAudio !== player || this.disposed) return false; // the station was changed meanwhile
    if (error?.name === 'NotAllowedError') {
      this.radioBlocked = true;
      this.radioAudio = null;
      this.radioIndex = -1;
      try { player.pause(); player.removeAttribute('src'); player.load(); } catch {}
      try { window.__kanoGlbRelease?.(); } catch {}
      radioLog('warn', 'blocked', 'The browser will not start sound until the screen is tapped. The radio starts on the next tap.');
      return false;
    }
    if (error?.name === 'AbortError') return false; // a newer load replaced this one
    // A file that cannot load also ends up here; its 'error' event moves on to the backup file.
    radioLog('warn', `play:${fileOf(player.currentSrc || player.src)}`, `play() was refused: ${error?.name || 'error'}: ${error?.message || error}`);
    return false;
  }

  /** The current file failed (missing, blocked or undecodable): MP3 copy, then the station's other file, then your fallback recordings. */
  onRadioError(player, index) {
    if (this.radioAudio !== player || this.disposed) return;
    const failedUrl = player.currentSrc || player.src;
    if (switchToMp3Fallback(player)) {
      radioLog('warn', `opus:${failedUrl}`, `The compressed file ${fileOf(failedUrl)} did not play (${mediaErrorText(player)}). Trying its MP3 copy.`);
      this.playRadioPlayer(player);
      return;
    }
    radioLog('error', `fail:${failedUrl}`, `Radio file failed: ${failedUrl}: ${mediaErrorText(player)}.`);
    this.diagnoseRadioUrl(failedUrl);
    const ownFiles = RADIO_FILES[index] || [];
    const tried = player.__kanoTried || new Set();
    tried.add(fileOf(failedUrl).replace(/\.opus\.ogg$/i, '.mp3'));
    const candidates = [...ownFiles, ...RADIO_FALLBACK_FILES].filter((name, at, all) => all.indexOf(name) === at);
    const nextName = candidates.find((name) => !tried.has(name) && this.resolveLocalAudioNow(name));
    const next = nextName ? this.resolveLocalAudioNow(nextName) : null;
    if (!next) {
      this.radioAudio = null;
      this.radioIndex = -1;
      try { window.__kanoGlbRelease?.(); } catch {}
      radioLog('error', `silent:${index}`, `No file for ${this.stationLabel(index)} could be played, so the radio is silent. Check the files in /assets/models/audio/ on the site (HTTP status above).`);
      return;
    }
    tried.add(nextName);
    player.__kanoTried = tried;
    player.__kanoAltIndex = Math.max(0, ownFiles.indexOf(nextName));
    player.volume = radioVolumeFor(nextName);
    player.__kanoAudioFallbackUrl = next.fallbackUrl;
    player.__kanoAudioFallbackUsed = false;
    player.__kanoAudioUsingMp3Fallback = false;
    player.loop = !ownFiles.includes(nextName) || ownFiles.length < 2;
    if (!ownFiles.includes(nextName)) {
      this.radioFallbackUsed = true;
      radioLog('warn', `fallback:${index}:${nextName}`, `${this.stationLabel(index)} could not be played, so ${nextName} plays instead.`);
      try {
        window.dispatchEvent(new CustomEvent('kano:radio-fallback', { detail: { station: RADIO?.[index]?.name, playing: nextName } }));
      } catch { /* no events */ }
    }
    player.src = next.url;
    this.playRadioPlayer(player);
  }

  /** After a failure only: ask the server why (404, wrong type, blocked), so the console says more than "failed". */
  diagnoseRadioUrl(url) {
    if (typeof fetch !== 'function' || !url) return;
    try {
      Promise.resolve(fetch(url, { method: 'HEAD', cache: 'no-store' })).then(
        (response) => radioLog('error', `http:${url}`,
          `${fileOf(url)}: the server answered HTTP ${response?.status ?? '?'}${response?.ok === false ? ' (file missing or blocked)' : ''}, type ${response?.headers?.get?.('content-type') || 'unknown'}.`),
        (error) => radioLog('error', `net:${url}`, `${fileOf(url)} could not be reached: ${error?.message || error}`),
      );
    } catch { /* no network API */ }
  }

  /** What the radio is doing right now. In the browser console: kanoAudioManager.radioStatus() */
  radioStatus() {
    const player = this.radioAudio;
    const index = this.currentRadioIndex();
    return {
      station: this.stationLabel(index),
      sound: this.enabled ? 'on' : 'muted',
      radio: this.radioEnabled ? 'on' : 'off',
      file: player ? fileOf(player.currentSrc || player.src) : null,
      playing: Boolean(player && !player.paused && !player.ended),
      time: player ? Number(Number(player.currentTime || 0).toFixed(1)) : null,
      volume: player ? player.volume : null,
      blockedUntilTap: this.radioBlocked,
      usingFallback: this.radioFallbackUsed,
      audioContext: this.ctx ? this.ctx.state : null,
      error: player?.error ? mediaErrorText(player) : null,
    };
  }

  stopRadio() {
    const player = this.radioAudio;
    this.radioAudio = null;
    if (!player) return;
    try {
      player.pause();
      player.removeAttribute('src');
      player.load();
    } catch {}
  }

  // Compatibility for js/radio.js. This manages only the radio track;
  // it does not start a second engine recording.
  startRadioBed() {
    if (this.disposed) return false;
    this.radioEnabled = true;
    save.radioEnabled = true;
    try { persist(); } catch {}
    if (!this.enabled) return false;
    return this.syncRadioStation(true);
  }

  stopRadioBed() {
    this.radioEnabled = false;
    save.radioEnabled = false;
    try { persist(); } catch {}
    this.radioSyncVersion += 1;
    this.radioRequestIndex = -1;
    this.cancelRadioRetry();
    this.stopRadio();
    return true;
  }

  radioTune(stationName) {
    const requested = String(stationName || '').trim().toLowerCase();
    const index = (RADIO || []).findIndex((station) => String(station.name).toLowerCase() === requested);
    if (index < 0) return false;
    save.radioIndex = index;
    try { persist(); } catch {}
    this.radioIndex = -1;
    this.radioRequestIndex = -1;
    return this.syncRadioStation(true);
  }

  // A computer voice is a made-up sound too, so nothing is spoken. (Nothing calls this today.)
  speak() {
    return false;
  }

  toggle() {
    if (this.disposed) return this.enabled;
    this.enabled = !this.enabled;
    save.muted = !this.enabled;
    try { persist(); } catch (error) { console.warn('[Kano Life] Could not save audio preference:', error); }
    if (this.enabled) {
      this.enginePlayBlocked = false;
      this.start();
      this.syncRadioStation(true);
    } else {
      this.radioSyncVersion += 1;
      this.radioRequestIndex = -1;
      this.cancelRadioRetry();
      this.fadeEngineToSilence();
      try { this.engineAudio?.pause(); } catch {}
      try { this.hornAudio?.pause(); } catch {}
      this.stopRadio();
      try { window.speechSynthesis?.cancel?.(); } catch {}
      for (const effect of this.activeEffects) {
        try { effect.oscillator.stop(); } catch {}
      }
    }
    return this.enabled;
  }

  cleanupEngineLayers() {
    for (const source of [this.osc, this.harmonicOsc, this.roadNoiseSource]) {
      try { source?.stop(); } catch {}
      try { source?.disconnect(); } catch {}
    }
    for (const node of [this.engineFilter, this.gain, this.harmonicGain, this.roadNoiseFilter, this.roadNoiseGain]) {
      try { node?.disconnect(); } catch {}
    }
    this.osc = null;
    this.gain = null;
    this.harmonicOsc = null;
    this.harmonicGain = null;
    this.engineFilter = null;
    this.roadNoiseSource = null;
    this.roadNoiseFilter = null;
    this.roadNoiseGain = null;
    this.synthStarted = false;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelRadioRetry();
    this.removeGestureUnlock();
    this.radioSyncVersion += 1;
    this.stopRadio();
    for (const player of [this.engineAudio, this.hornAudio]) {
      if (!player) continue;
      try { player.pause(); player.removeAttribute('src'); player.load(); } catch {}
    }
    this.engineAudio = null;
    this.hornAudio = null;
    for (const effect of this.activeEffects) {
      try { effect.oscillator.stop(); } catch {}
      for (const node of [effect.oscillator, effect.filter, effect.envelope]) {
        try { node?.disconnect(); } catch {}
      }
    }
    this.activeEffects.clear();
    this.cleanupEngineLayers();
    if (this.ctx && this.ctx.state !== 'closed') this.ctx.close().catch(() => {});
    this.ctx = null;
    if (typeof window !== 'undefined') {
      if (window.__KANO_AUDIO_MANAGER__ === this) delete window.__KANO_AUDIO_MANAGER__;
      if (window.kanoAudioManager === this) delete window.kanoAudioManager;
    }
  }
}

export default AudioManager;
