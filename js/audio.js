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
// The wait always ends after 90 seconds, and pressing the radio button plays at once.
const RADIO_WAIT_MAX_MS = 90000;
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
];
const KNOWN_RADIO_FILES = new Set(RADIO_FILES.flat());

// The station files were recorded at very different loudness (Cool FM about 16 dB quieter than Radio Kano). One fixed
// volume of 0.16 left every station except Radio Kano below the engine hum, so most of them sounded silent on a phone.
// Each file gets the volume that lands it near -24 LUFS (measured with ffmpeg ebur128); cool.mp3 itself was raised 7.9 dB.
// The opus and mp3 copies of a station measure within 0.3 dB of each other, so one value covers both.
export const RADIO_VOLUME = Object.freeze({
  'radio-kano.mp3': 0.39,
  'rahama.mp3': 1,
  'freedom.mp3': 0.6,
  'cool.mp3': 1,
  'arewa.mp3': 1,
  'hausa-radio.mp3': 0.25,
  'wazobia.mp3': 0.84,
  // These masters are loud (-7 to -15 LUFS), so they get a low volume: the same loudness as the others on the phone.
  'kano-radio.mp3': 0.15,
  'kwankwasiyya-radio.mp3': 0.18,
  'igbo-radio.mp3': 0.18,
  'Igbo.mp3': 0.36,
  'nigeria.mp3': 0.14,
  'ruffneck.mp3': 0.25,
  'ruffneck-2.mp3': 0.47,
  'yoruba.mp3': 1,
  'yoruba-radio.mp3': 1, // raised 3.9 dB in the file (it was -27.9 LUFS), now -24.5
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
    this.activeEffects = new Set();

    // Radio UI shares this instance; never create a second manager/player.
    if (typeof window !== 'undefined') {
      window.__KANO_AUDIO_MANAGER__ = this;
      window.kanoAudioManager = this;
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
    if (!this.enabled || this.disposed) return false;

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

  // whistle.mp3 is the player's own recording.
  whistle() {
    if (!this.enabled || this.disposed) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (!this.whistleBuffer) {
      if (!this.whistleLoading && typeof fetch === 'function') {
        this.whistleLoading = true;
        fetch(`${RADIO_ROOT}whistle.mp3`)
          .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error('whistle fetch'))))
          .then((data) => new Promise((resolve, reject) => { const r = ctx.decodeAudioData(data, resolve, reject); r?.then?.(resolve, reject); }))
          .then((buffer) => { this.whistleBuffer = buffer; })
          .catch(() => {})
          .finally(() => { this.whistleLoading = false; });
      }
      return false;
    }
    try {
      const source = ctx.createBufferSource();
      source.buffer = this.whistleBuffer;
      const gain = ctx.createGain();
      gain.gain.value = 1;
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(0, firstSoundOffset(this.whistleBuffer));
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

  async syncRadioStation(force = false) {
    if (this.disposed || !this.enabled || !this.radioEnabled) return false;
    // Armed before the keke arrives, so the scenery models that start the moment it lands do not take the radio's link.
    try { window.__kanoGlbHold?.(); } catch {}
    if (!force && radioShouldWait()) return false;
    const index = this.currentRadioIndex();
    if (!force && index === this.radioIndex && this.radioAudio) return true;
    if (!force && index === this.radioRequestIndex) return false;

    const version = ++this.radioSyncVersion;
    this.radioRequestIndex = index;
    this.stopRadio();
    let asset = null;
    let chosenName = '';
    for (const filename of RADIO_FILES[index] || []) {
      asset = await this.resolveLocalAudio(filename);
      if (asset) { chosenName = filename; break; }
    }
    if (this.disposed || !this.enabled || version !== this.radioSyncVersion || index !== this.currentRadioIndex()) return false;
    if (!asset) {
      this.radioIndex = index;
      if (!this.radioWarned) {
        console.info('[Kano Life] No local radio programme file was found; radio music remains silent while engine sound stays available.');
        this.radioWarned = true;
      }
      return false;
    }
    try {
      const player = new window.Audio();
      player.preload = 'none';
      const programmes = RADIO_FILES[index] || [];
      // One file repeats; a station with two files plays them in turn (the 'ended' handler below).
      player.loop = programmes.length < 2;
      player.__kanoAltIndex = Math.max(0, programmes.indexOf(chosenName));
      player.volume = radioVolumeFor(chosenName);
      player.setAttribute('playsinline', '');
      player.__kanoAudioFallbackUrl = asset.fallbackUrl;
      player.__kanoAudioFallbackUsed = false;
      player.__kanoAudioUsingMp3Fallback = false;
      player.addEventListener('error', () => {
        if (this.radioAudio !== player) return;
        if (switchToMp3Fallback(player)) {
          // Retry on the same media element so the MP3 fallback remains lazy.
          const retry = player.play();
          retry?.catch?.(() => {});
          return;
        }
        // The station's own file failed (missing, blocked or corrupt on this host): try its
        // backup programme on the same element before giving up, so the radio is never silent.
        const alternates = RADIO_FILES[index] || [];
        const nextName = alternates[(player.__kanoAltIndex || 0) + 1];
        if (nextName) {
          player.__kanoAltIndex = (player.__kanoAltIndex || 0) + 1;
          const backup = resolveAudioAsset(nextName, AUDIO_VARIANTS, this.supportsOpus(), RADIO_ROOT);
          if (backup?.url) {
            player.volume = radioVolumeFor(nextName);
            player.__kanoAudioFallbackUrl = backup.fallbackUrl;
            player.__kanoAudioFallbackUsed = false;
            player.__kanoAudioUsingMp3Fallback = false;
            player.src = backup.url;
            player.play()?.catch?.(() => {});
            return;
          }
        }
        this.radioAudio = null;
        this.radioIndex = -1;
        if (!this.radioWarned) {
          console.warn(`[Kano Life] Radio track failed to load: ${asset.url}`);
          this.radioWarned = true;
        }
      });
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
        player.play()?.catch?.(() => {});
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
      await player.play();
      return true;
    } catch (error) {
      if (error?.name === 'NotAllowedError') { try { window.__kanoGlbRelease?.(); } catch {} }
      const player = this.radioAudio;
      if (player && switchToMp3Fallback(player)) {
        try {
          await player.play();
          return true;
        } catch {}
      }
      // The HTMLMediaElement error handler can change to MP3 before the
      // original Opus play promise rejects; don't mark that race as a failure.
      if (player?.__kanoAudioUsingMp3Fallback && error?.name !== 'NotAllowedError') return false;
      this.radioAudio = null;
      this.radioIndex = error?.name === 'NotAllowedError' ? -1 : index;
      return false;
    }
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
