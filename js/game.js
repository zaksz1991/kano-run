import {
  ROUTES,
  DRIVERS,
  RADIO,
  DIALECT,
  MODES,
  MISSION_POOL,
  DAILY_MISSION_POOL,
  ACHIEVEMENTS,
  SAFE_SPEED_MISSION_KMH,
} from './config.js';

import {
  save,
  persist,
  bankRun,
  submitTribe,
  tribeStanding,
  updateBestTime,
  unlockAchievement,
  dailyLoginStatus,
  addDailyMissionProgress,
} from './storage.js';
import { applyClass, ensureProgression } from './KanoStreak.mjs';

import {
  createDriveState,
  stepSpeed,
  stepSteer,
  stepBody,
  applyBump,
  surfaceOf,
} from './KanoDrivingModel.mjs';

// Real Kano keke stops / junction names (replaces the old generic title).
// A drop-off stop closer than this (about 40 m) is already on screen, so it is left alone rather than swapped in view.
const EMPTY_DROP_RETARGET_DEPTH = 0.45;
const KANO_KEKE_STOP_NAMES = ['Kofar Mata','Sabon Gari','Kantin Kwari','Yankaba','Sharada','Rimin Gado','Zoo Road','Murtala Mohammed Way','Gwarzo Road','Kofar Ruwa','Dakata','Tarauni'];

const randomBetween = (min, max) =>
  min + Math.random() * (max - min);

const choose = (items) =>
  items[Math.floor(Math.random() * items.length)];

const clamp = (value, min, max) =>
  Math.max(min, Math.min(max, value));

const VALID_MODES = new Set([
  'career',
  'timeAttack',
  'fuel',
  'matchDrop',
  'potholes',
  'freeRoam',
]);

const ADDITIVE_MISSION_KEYS = new Set([
  'drops',
  'boards',
  'fares',
  'matchedDrops',
  'nearMisses',
  'checkpoints',
  'refills',
  'vip',
  'aishat',
  'horns',
  'richDramas',
]);

const REVERSE_MAX_SPEED = 20;
const REVERSE_ENGAGE_SPEED = 1.5;

// Pothole contact threshold and swept collision range.
const POTHOLE_IMPACT_DEPTH = 0.005;
const POTHOLE_CONTACT_MIN = -0.025;
const POTHOLE_CONTACT_MAX = 0.012;

// Road-object depth uses a consistent scale throughout the game.
const ROAD_DEPTH_SCALE = 316.8;

// Approximate half-lengths of the traffic models in world units. The player
// keke's center is at z=2 and traffic is projected from depth using 88 units.
const PLAYER_KEKE_HALF_LENGTH = 1.15;
const PLAYER_KEKE_HALF_WIDTH = 0.62;
const TRAFFIC_COLLISION_LENGTH = Object.freeze({
  motorcycle: 0.78,
  keke: 1.18,
  car: 1.78,
  taxi: 1.72,
  suv: 1.9,
  police: 1.78,
  karota: 1.7,
  ambulance: 2.18,
  truck: 2.72,
  bus: 3.0,
});
const TRAFFIC_COLLISION_WIDTH = Object.freeze({
  motorcycle: 0.35,
  keke: 0.62,
  car: 0.9,
  taxi: 0.9,
  suv: 0.98,
  police: 0.9,
  karota: 0.82,
  ambulance: 0.92,
  truck: 1.08,
  bus: 1.12,
});

// ==========================================================
// COLLISION VISUAL FEEDBACK
// ==========================================================

function showCollisionFlash(type, severity = 0.4, side = 0) {
  if (typeof document === 'undefined') return;

  const id = 'kano-collision-flash';
  let overlay = document.getElementById(id);

  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = id;
    overlay.setAttribute('aria-hidden', 'true');
    Object.assign(overlay.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '9998',
      pointerEvents: 'none',
      opacity: '0',
      transition: 'opacity 90ms ease-out',
      background: 'transparent',
      boxSizing: 'border-box',
    });
    document.body.appendChild(overlay);
  }

  const strength = Math.max(0.18, Math.min(1, Number(severity) || 0.4));
  const pothole = type === 'pothole';

  overlay.style.boxShadow = pothole
    ? `inset 0 0 ${18 + 42 * strength}px ${4 + 12 * strength}px rgba(255, 190, 40, ${0.14 + 0.3 * strength})`
    : `inset 0 0 ${28 + 68 * strength}px ${6 + 18 * strength}px rgba(255, 45, 35, ${0.16 + 0.38 * strength})`;

  overlay.style.border = pothole
    ? `3px solid rgba(255, 195, 55, ${0.2 + 0.45 * strength})`
    : `4px solid rgba(255, 55, 45, ${0.22 + 0.52 * strength})`;

  if (!pothole && side !== 0) {
    const edge = side < 0 ? 'left' : 'right';
    overlay.style.background = `linear-gradient(to ${edge}, rgba(255, 55, 45, ${0.1 + 0.2 * strength}), transparent 38%)`;
  } else {
    overlay.style.background = 'transparent';
  }

  overlay.style.opacity = String(0.72 + 0.25 * strength);

  if (overlay._collisionTimer) clearTimeout(overlay._collisionTimer);

  overlay._collisionTimer = setTimeout(() => {
    overlay.style.opacity = '0';
    overlay._collisionTimer = setTimeout(() => {
      overlay.style.boxShadow = 'none';
      overlay.style.border = '0';
      overlay.style.background = 'transparent';
    }, 180);
  }, pothole ? 110 : 145);
}

export class Game {
  constructor(ui, audio, { mobile = false } = {}) {
    this.ui = ui;
    this.audio = audio;
    this.mobile = mobile;
    // Optional adapter; main.js will attach the live cycle during the life-simulation integration.
    this.dayCycle = null;
    this.pendingBreak = null;

    // 'arcade' = the driving model; ?drive=classic (or kanoGame.driveModel = 'classic') brings back the old straight-line feel.
    this.driveModel = /[?&]drive=classic\b/.test(typeof location !== 'undefined' ? location.search : '') ? 'classic' : 'arcade';

    this.state = 'INTRO';
    this.mode = 'career';
    this.route = ROUTES[0];

    this.driver =
      DRIVERS.find((item) => item.id === save.driverId) ||
      DRIVERS[0];
    this.driver = applyClass(this.driver, ensureProgression(save).classId);

    this.resetRun();
    this.ui.bind(this);
  }

  // ==========================================================
  // RUN RESET
  // ==========================================================

  resetRun() {
    const capacity = Math.max(
      3,
      5 + (this.driver.capacityMod || 0),
    );

    this.s = {
      score: 0,
      fares: 0,

      breakfastEaten: null,
      breakfastCost: 0,

      morale: 75,
      fareMood: 1,
      guardedOvernight: false,

      // Forward journey distance only.
      distance: 0,

      // Speedometer magnitude is always non-negative.
      // signedSpeed determines the direction of travel.
      speed: 0,
      signedSpeed: 0,

      reverse: false,
      reverseSpeed: REVERSE_MAX_SPEED,

      fuel: this.mode === 'fuel' ? 42 : 100,
      condition: 100,
      engine: 100,
      tyres: 100,
      engineTemp: 45,

      passengers: [],
      capacity,

      drops: 0,
      boards: 0,
      nearMisses: 0,
      matchedDrops: 0,
      checkpoints: 0,
      refills: 0,
      vip: 0,
      aishat: 0,

      combo: 0,
      streak: 0,
      safeTripStreak: 0,
      passengerTrust: 50,
      horns: 0,
      richDramas: 0,

      collisions: 0,
      cleanDistance: 0,
      safeSpeedSeconds: 0,
      heat: 0,

      lives: 3,
      continues: 0,
      paidContinueCost: 1200,

      potholeHits: 0,

      elapsed: 0,
      time: 0,

      steer: 0,
      targetLane: 0,

      // Driving model: engine, brakes, grip and the body's suspension (see KanoDrivingModel.mjs).
      drive: createDriveState(),

      gas: false,
      brake: false,

      night: false,
      camber: 0,
      mode: this.mode,

      zones: [],
      traffic: [],

      missionProgress: {},
      missions: [],
      event: null,

      invuln: 0,
      runEnded: false,

      radio: RADIO[save.radioIndex % RADIO.length] || RADIO[0],

      dialect: DIALECT[save.dialect]
        ? save.dialect
        : 'hausa',

      camera: save.camera || 'chase',
      paint: save.paint || '#f5c542',

      driver: this.driver.name,
      route: this.route.name,

      level: 1,
      comboTimer: 0,
      refillCooldown: 0,
      toastCooldown: 0,

      karotaTimer: randomBetween(92, 115),
      lifeEventTimer: randomBetween(45, 75),
      eventCooldown: 0,

      lifeActivityTimer: randomBetween(105, 145),
      lastLifeActivity: '',

      pullOverSide: 0,
      crashShake: 0,

      environment: 'clear',
      environmentDuration: 0,

      roadMode: save.roadMode || 'oneway',

      runStartedAt: 0,
      lastDailyDistance: 0,
      lastDailyCombo: 0,
    };

    this.pendingBreak = null;
    this.spawnInitial();
    this.chooseMissions();
  }

  // ==========================================================
  // REVERSE GEAR
  // ==========================================================

  /**
   * Engage or disengage reverse.
   *
   * A gear change is permitted only when the vehicle is nearly
   * stationary. Forward speed is positive; reverse speed is
   * represented by a negative signedSpeed.
   */
  setReverse(value) {
    if (this.state !== 'PLAY' || this.s.event) {
      return false;
    }

    const s = this.s;
    const engage = Boolean(value);

    if (engage === s.reverse) {
      return true;
    }

    if (s.speed > REVERSE_ENGAGE_SPEED) {
      this.ui.toast(
        engage
          ? 'Slow down and stop before engaging reverse'
          : 'Stop reversing before selecting forward gear',
      );

      return false;
    }

    s.speed = 0;
    s.signedSpeed = 0;

    s.gas = false;
    s.brake = false;

    s.reverse = engage;
    s.pullOverSide = 0;

    this.ui.toast(
      engage
        ? 'REVERSE GEAR · Hold GAS or BRAKE to back up · tap REVERSE for forward'
        : 'FORWARD GEAR · Press GAS to move forward',
    );

    this.ui.update(s, this.route, this.driver);

    return true;
  }

  toggleReverse() {
    return this.setReverse(!this.s.reverse);
  }

  /**
   * Synchronise the speedometer magnitude with direction.
   */
  syncSignedSpeed() {
    const s = this.s;

    s.speed = Math.max(
      0,
      Number(s.speed) || 0,
    );

    s.signedSpeed = s.reverse
      ? -s.speed
      : s.speed;

    return s.signedSpeed;
  }

  // ==========================================================
  // INITIAL ROAD OBJECTS
  // ==========================================================

  spawnInitial() {
    for (let index = 0; index < 5; index += 1) {
      this.spawnZone(index);
    }

    const trafficCount = this.mobile ? 7 : 8;

    for (let index = 0; index < trafficCount; index += 1) {
      this.spawnTraffic(index);
    }
  }

  spawnZone(initialIndex = null, opts = null) {
    const roll = Math.random();

    let type;

    if (
      (
        this.s.environment === 'market' ||
        this.s.environment === 'schoolGate'
      ) &&
      roll < 0.62
    ) {
      type = 'pickup';
    } else if (
      this.s.environment === 'rainPuddles' &&
      roll < 0.06
    ) {
      type = 'pothole';
    } else if (this.s.environment === 'fuelQueue') {
      type =
        roll < 0.42
          ? 'pickup'
          : roll < 0.70
            ? 'drop'
            : roll < 0.96
              ? 'fuel'
              : 'pothole';
    } else {
      // Potholes were ~24% of everything spawned, so the road felt like an
      // obstacle course. They are now ~8%; the "BAD ROAD" event still adds more.
      // Fuel stops were 22% of every spawn, so three stations passed within 100 m. They now follow the tank:
      // rare with a full tank, common when it is low.
      const fuelNow = Number(this.s.fuel);
      const fuelCut = !Number.isFinite(fuelNow) || fuelNow < 35 ? 0.94 : fuelNow < 60 ? 0.82 : 0.78;
      type =
        roll < 0.42
          ? 'pickup'
          : roll < 0.76
            ? 'drop'
            : roll < fuelCut
              ? 'fuel'
              : roll < 0.99
                ? 'pickup'
                : 'pothole';
    }

    // One bad patch at a time: never queue a pothole while another is still ahead.
    if (type === 'pothole' && this.s.zones.some((z) => z.type === 'pothole')) type = 'pickup';

    if (
      type !== 'drop' &&
      this.s.passengers.length &&
      !this.s.zones.some((z) => z.type === 'drop' && this.s.passengers.some((p) => p.dest === z.dest)) &&
      Math.random() < 0.6
    ) {
      type = 'drop';
    } else if (type === 'pickup' && this.s.fuel < 30 && Math.random() < 0.45) {
      type = 'fuel';
    }

    // A drop-off needs someone to drop. With nobody aboard the stop would be a dead end
    // ("No passengers onboard"), so the road offers a pick-up instead.
    if (type === 'drop' && !this.s.passengers.length) type = 'pickup';
    // A stop re-made in place (retargetStaleDropZones) is forced: a 1% roll for a pothole must not leave the passenger without one.
    if (opts && opts.type === 'pickup' && (opts.force || type !== 'pothole')) type = 'pickup';
    if (opts && opts.type === 'drop' && this.s.passengers.length && (opts.force || type !== 'pothole')) type = 'drop';

    const side = opts && (opts.side === -1 || opts.side === 1)
      ? opts.side
      : Math.random() < 0.5 ? -1 : 1;

    const hub =
      type === 'pickup' &&
      Math.random() < 0.32;

    const lane = type === 'pothole'
      ? Math.floor(randomBetween(0, 3))
      : side < 0
        ? 0
        : 2;

    const dest = type === 'drop' && opts && opts.dest
      ? opts.dest
      : this.chooseZoneDestination(type);

    const seats = type === 'pickup'
      ? hub
        ? Math.floor(randomBetween(2, 5))
        : 1
      : 0;

    const depth = opts && Number.isFinite(opts.depth)
      ? opts.depth
      : Number.isInteger(initialIndex)
        ? 0.52 + initialIndex * 0.15
        : randomBetween(1.05, 1.30);

    const stopName = (hub || type === 'pickup')
      ? KANO_KEKE_STOP_NAMES[Math.floor(Math.random() * KANO_KEKE_STOP_NAMES.length)]
      : '';
    const label = hub
      ? `${stopName.toUpperCase()} KEKE STOP · ${dest}`
      : type === 'pickup'
        ? `PICK UP · ${stopName} → ${dest}`
        : type === 'drop'
          ? `DROP OFF · ${dest}`
          : type === 'fuel'
            ? 'FUEL STATION · NNPC / MRS'
            : 'BAD ROAD';

    this.s.zones.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,

      type,
      lane,
      side,

      roadside: type !== 'pothole',

      depth,
      dest,
      seats,
      hub,
      stopName,
      label,

      warned: false,
      retryAt: 0,
    });
  }

  // A drop-off far ahead that nobody aboard asked for is a dead end ("Ba nan ba!" or "No passengers
  // onboard"). It happens when the passenger it was made for has already got out. Such a stop is
  // re-made for a passenger who still needs one, or becomes a pick-up. The replacement gets a new id,
  // so the renderer builds the right sign and waiting people.
  retargetStaleDropZones() {
    const s = this.s;
    if (!s || !Array.isArray(s.zones)) return;
    const wanted = new Set(s.passengers.map((p) => p.dest));
    if (!s.zones.some((z) => z.type === 'drop' && z.depth >= EMPTY_DROP_RETARGET_DEPTH && !wanted.has(z.dest))) return;
    const covered = new Set(
      s.zones.filter((z) => z.type === 'drop' && wanted.has(z.dest)).map((z) => z.dest),
    );
    const stale = s.zones
      .filter((z) => z.type === 'drop' && z.depth >= EMPTY_DROP_RETARGET_DEPTH && !wanted.has(z.dest))
      .sort((a, b) => a.depth - b.depth); // the nearest stop is the one a waiting passenger gets
    for (const zone of stale) s.zones.splice(s.zones.indexOf(zone), 1); // in place: other code may hold this array
    for (const zone of stale) {
      const needsStop = s.passengers.find((p) => !covered.has(p.dest));
      if (needsStop) {
        covered.add(needsStop.dest);
        this.spawnZone(null, { depth: zone.depth, side: zone.side, type: 'drop', dest: needsStop.dest, force: true });
      } else {
        this.spawnZone(null, { depth: zone.depth, side: zone.side, type: 'pickup', force: true });
      }
    }
  }

  chooseZoneDestination(type) {
    if (
      type === 'drop' &&
      this.s.passengers.length
    ) {
      const matchChance = 1;

      if (Math.random() < matchChance) {
        return choose(this.s.passengers).dest;
      }
    }

    if (
      type === 'drop' &&
      Math.random() < 0.58
    ) {
      return this.route.name;
    }

    return choose(ROUTES).name;
  }

  spawnTraffic(initialIndex = null) {
    const types = [
      'keke',
      'car',
      'taxi',
      'suv',
      'motorcycle',
      'keke',
      'car',
    ];

    types.push('truck', 'bus');
    if (!this.mobile) {
      types.push(
        'police',
        'karota',
      );
    }

    const type = choose(types);

    const lane = Math.floor(
      randomBetween(0, 3),
    );

    const direction =
      this.s.roadMode === 'twoway' && lane === 0
        ? -1
        : 1;

    const depth = Number.isInteger(initialIndex)
      ? 0.68 + initialIndex * 0.12
      : randomBetween(1.02, 1.34);

    const speedKmh = direction === -1
      ? randomBetween(24, 43)
      : randomBetween(16, 34);

    this.s.traffic.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,

      type,
      lane,
      direction,
      depth,
      speedKmh,

      color: choose([
        '#e4c24e',
        '#d7e1e9',
        '#bd5142',
        '#3983b9',
        '#36404d',
        '#f2f2f2',
      ]),

      passed: false,
      speed: randomBetween(0.92, 1.08),
    });
  }

  // ==========================================================
  // MISSIONS
  // ==========================================================

  chooseMissions() {
    this.s.missions = this.mode === 'career'
      ? [...MISSION_POOL]
        .sort(() => Math.random() - 0.5)
        .slice(0, 3)
        .map((mission) => ({
          ...mission,
          done: false,
        }))
      : [];

    for (const mission of this.s.missions) {
      this.s.missionProgress[mission.id] = 0;
    }
  }

  // ==========================================================
  // START AND MODES
  // ==========================================================

  start(mode = this.mode) {
    if (!VALID_MODES.has(mode)) {
      mode = 'career';
    }

    this.mode = mode;

    this.route =
      ROUTES.find((route) => route.id === save.routeId) ||
      this.route ||
      ROUTES[0];

    this.driver =
      DRIVERS.find((driver) => driver.id === save.driverId) ||
      this.driver ||
      DRIVERS[0];
    // The keke class chosen in the Garage (Phase 7) folds its fare and damage numbers into the driver for this run.
    this.driver = applyClass(this.driver, ensureProgression(save).classId);

    this.resetRun();
    this.loadEconomy();

    this.state = 'PLAY';
    this.s.runStartedAt = Date.now();

    this.audio.start();
    this.ui.startPlay();

    this.ui.toast(
      `${DIALECT[this.s.dialect].greet} ${this.route.name} — ka tafi!`,
    );

    this.checkDaily();
  }

  // ==========================================================
  // RIDE ECONOMY (ratings, reputation, day ledger, fleet income)
  // ==========================================================

  loadEconomy() {
    // The rules live in KanoRideEconomy.mjs, fetched after the first screen so the start-up download stays small.
    this.econ = null;
    this.econToken = (this.econToken || 0) + 1;
    const token = this.econToken;
    this.econReady = import('./KanoRideEconomy.mjs').then((module) => {
      if (token !== this.econToken) return null;
      const economy = new module.RideEconomy(save.economy);
      economy.openDay(this.currentWorldDay());
      this.econ = economy;
      return economy;
    }).catch((error) => {
      console.warn('[Kano] Ride economy unavailable; the game plays without ratings.', error);
      return null;
    });
  }

  currentWorldDay() {
    const day = Math.floor(Number(
      this.dayCycle?.state?.day
      ?? (typeof window !== 'undefined' ? window.kanoDayCycle?.state?.day : undefined)
      ?? save.lifestyle?.worldDayNumber,
    ));
    return Number.isFinite(day) && day >= 1 ? day : 1;
  }

  economyTick(dt) {
    const economy = this.econ;
    if (!economy) return;
    const s = this.s;
    for (const passenger of s.passengers) {
      passenger.kq ||= {};
      economy.watch(passenger.kq, dt, s.speed, s.steer);
    }
    economy.observeCash(
      s.elapsed,
      Number(s.score) || 0,
      Number(s.fuel) || 0,
      (Number(s.tyres) || 0) + (Number(s.engine) || 0) + (Number(s.condition) || 0),
    );
    economy.accrueFleet(dt * (Number(this.dayCycle?.rate) || 1.1));
    const day = this.currentWorldDay();
    if (day > economy.day.day) this.closeEconomyDay(day, 'new-day');
  }

  closeEconomyDay(nextDay, reason) {
    const economy = this.econ;
    if (!economy) return null;
    economy.flushCash(this.s.elapsed);
    const summary = economy.closeDay(nextDay);
    if (summary.fleetPaid > 0) {
      save.money = (Math.floor(Number(save.money)) || 0) + summary.fleetPaid;
    }
    save.economy = economy.toJSON();
    persist();
    try {
      window.dispatchEvent(new CustomEvent('kano:day-closed', {
        detail: { summary, reason, tier: economy.tier, rating: economy.rating, business: economy.business },
      }));
    } catch { /* the card is cosmetic */ }
    return summary;
  }

  checkDaily() {
    dailyLoginStatus();

    this.ui.refreshDailyLogin?.();
    this.ui.refreshDailyMissions?.();
  }

  dailyAdd(key, amount) {
    // Only a run that started a sponsored challenge has `s.sponsored`; the code that handles it loads when CHALLENGES is opened.
    if (this.s?.sponsored) window.kanoSponsored?.add(this, key, amount);
    // Weekly challenges count the same things the daily missions do. The code that handles them loads after the keke arrives.
    window.kanoProgression?.add(key, amount);

    const newlyReady = addDailyMissionProgress(
      key,
      amount,
      DAILY_MISSION_POOL,
    );

    for (const mission of newlyReady) {
      this.ui.toast(
        `DAILY MISSION READY · ${mission.text} · claim ₦${mission.reward.toLocaleString()} in the menu`,
      );
    }

    if (newlyReady.length) {
      this.ui.refreshDailyMissions?.();
    }
  }

  setMode(mode) {
    if (!VALID_MODES.has(mode)) return;

    this.start(mode);

    this.ui.toast(
      `${MODES[mode]?.label || 'Free roam'} started`,
    );
  }

  // ==========================================================
  // STEERING AND PEDALS
  // ==========================================================

  lane(direction) {
    if (this.state !== 'PLAY' || this.s.event) {
      return;
    }

    this.s.targetLane = clamp(
      this.s.targetLane + Math.sign(direction),
      -1,
      1,
    );
  }

  gas(value) {
    if (this.state !== 'PLAY' || this.s.event) {
      return;
    }

    const s = this.s;
    const applyingThrottle = Boolean(value);

    if (s.reverse) {
      // In reverse gear GAS is the reverse pedal. Tap REVERSE again to go back to forward.
      s.gas = false;
      s.brake = applyingThrottle;
      s.reverseThrottle = applyingThrottle;
      return;
    }

    s.gas = applyingThrottle;

    if (applyingThrottle) {
      s.brake = false;
    }
  }

  brake(value) {
    if (this.state !== 'PLAY' || this.s.event) {
      return;
    }

    const s = this.s;

    s.brake = Boolean(value);

    if (s.brake) {
      s.gas = false;
    }

    // Forward gear: BRAKE slows the keke.
    // Reverse gear: BRAKE is the reverse accelerator.
  }

  // Light rain effect for the flood situation: a CSS overlay (no extra 3D cost on phones).
  showRain(seconds = 22) {
    try {
      let el = document.getElementById('kano-rain');
      if (!el) {
        const style = document.createElement('style');
        // The streaks live on an oversized layer that only slides with a transform, so the phone's
        // GPU moves it and the screen is not repainted every frame (sliding the background itself did).
        style.textContent = '@keyframes kanoRain{from{transform:translate3d(0,0,0)}to{transform:translate3d(60px,240px,0)}}#kano-rain{position:fixed;inset:0;z-index:5;pointer-events:none;opacity:0;transition:opacity .8s;overflow:hidden;contain:strict}#kano-rain.on{opacity:.55}#kano-rain::before{content:"";position:absolute;left:-60px;top:-240px;right:0;bottom:0;background:repeating-linear-gradient(105deg,rgba(210,225,245,0) 0 14px,rgba(210,225,245,.28) 15px 16px,rgba(210,225,245,0) 17px 30px);background-size:60px 240px;will-change:transform;animation:kanoRain .35s linear infinite}#kano-rain:not(.on)::before{animation-play-state:paused}';
        document.head.appendChild(style);
        el = document.createElement('div');
        el.id = 'kano-rain';
        document.body.appendChild(el);
      }
      el.classList.add('on');
      clearTimeout(this.__rainTimer);
      this.__rainTimer = setTimeout(() => el.classList.remove('on'), seconds * 1000);
    } catch { /* decorative only */ }
  }

  // Family and friends are remembered between sessions.
  rememberPeople() {
    try {
      save.lifestyle = save.lifestyle || {};
      save.lifestyle.family = { ...(this.s.family || { girlfriend: 0, home: 0, kin: 0 }) };
      save.lifestyle.friends = this.s.friends || save.lifestyle.friends || 0;
      persist();
    } catch { /* optional */ }
  }

  horn() {
    if (this.state !== 'PLAY' || this.s.event) {
      return;
    }

    this.audio.horn();

    const close = this.s.traffic.some((vehicle) => (
      vehicle.depth > 0.72 &&
      Math.abs(
        vehicle.lane - (this.s.targetLane + 1),
      ) <= 1
    ));

    // Drivers ahead in your lane react to the horn: they speed up to clear
    // your way (once each, capped), the way Kano drivers do when hooted.
    for (const vehicle of this.s.traffic) {
      if (
        vehicle.direction !== -1 &&
        !vehicle.hornBoosted &&
        vehicle.depth > 0.6 &&
        vehicle.depth < 1 &&
        Math.abs(vehicle.lane - (this.s.targetLane + 1)) < 0.5
      ) {
        vehicle.hornBoosted = true;
        if (Math.random() < 0.5) setTimeout(() => this.audio?.distantHorn?.(), 400 + Math.random() * 500);
        vehicle.speedKmh = Math.min(52, vehicle.speedKmh * 1.35 + 3);
      }
    }

    if (close) {
      this.s.horns += 1;

      this.ui.toast(
        this.s.dialect === 'hausa'
          ? 'Peeep! Ka ji ƙaho!'
          : 'Horn sounded!',
      );

      this.missionAdd('horns', 1);
    }
  }

  menu() {
    if (this.state === 'PLAY') {
      this.state = 'MENU';

      this.s.gas = false;
      this.s.brake = false;

      // Keep the existing speed magnitude for the resume action,
      // but freeze the renderer while the game is paused.
      this.s.signedSpeed = 0;

      this.audio.engine(0);

      this.ui.refreshDailyLogin?.();
      this.ui.refreshDailyMissions?.();

      this.ui.show('menu-screen');
    } else if (this.state === 'MENU') {
      this.state = 'PLAY';

      this.syncSignedSpeed();

      this.ui.hide('menu-screen');
    }
  }

  // ==========================================================
  // MAIN SIMULATION LOOP
  // ==========================================================

  tick(deltaSeconds) {
    if (
      this.state !== 'PLAY' ||
      this.s.event
    ) {
      return;
    }

    const dt = clamp(
      Number(deltaSeconds) || 0,
      0,
      0.045,
    );

    const s = this.s;

    s.elapsed += dt;
    s.time += dt;

    this.economyTick(dt);

    s.invuln = Math.max(0, s.invuln - dt);
    s.refillCooldown = Math.max(0, s.refillCooldown - dt);
    s.toastCooldown = Math.max(0, s.toastCooldown - dt);
    s.eventCooldown = Math.max(0, s.eventCooldown - dt);
    s.comboTimer = Math.max(0, s.comboTimer - dt);

    if (s.comboTimer === 0) {
      s.combo = 0;
    }

    const modeSpeed =
      this.mode === 'timeAttack'
        ? 150
        : this.mode === 'freeRoam'
          ? 125
          : 118;

    // Mechanical wear now has a practical effect on road performance.
    // A damaged engine reduces top speed; poor overall condition adds a
    // smaller penalty without making the keke unusable too early.
    const engineHealth = clamp((s.engine ?? 100) / 100, 0, 1);
    const vehicleCondition = clamp((s.condition ?? 100) / 100, 0, 1);
    const mechanicalPower =
      0.58 + 0.42 * engineHealth;
    const conditionPower =
      0.82 + 0.18 * vehicleCondition;

    // Worn tyres can puncture at speed. A flat tyre caps the keke to a crawl
    // and pulls it to one side until a vulcanizer repairs it.
    if (!s.flatTyre && (s.tyres ?? 100) < 30 && s.speed > 25) {
      const risk = (30 - (s.tyres ?? 30)) / 30 * 0.02 * (s.environment === 'rainPuddles' ? 1.6 : 1);
      if (Math.random() < risk * dt) {
        s.flatTyre = true;
        s.flatSide = Math.random() < 0.5 ? -1 : 1;
        s.crashShake = Math.max(s.crashShake || 0, 0.5);
        this.ui?.toast?.('PUNCTURE! A vulcanizer is coming up. Slow down and pull in.');
      }
    }
    if (s.flatTyre) s.steer += (s.flatSide || 1) * 1.8 * dt;

    // Engine temperature: throttle, speed and a full load heat it; airflow cools it.
    // A healthy keke settles around 90 even flat out. A worn engine overheats.
    {
      const sp = clamp((s.speed || 0) / 118, 0, 1);
      const seats = Math.min(4, (s.passengers || []).reduce((t, p) => t + (Number(p?.seats) || 1), 0));
      const wear = 1 + (1 - clamp((s.engine ?? 100) / 100, 0, 1)) * 0.8;
      const heatIn = 0.95 * (s.gas && s.fuel > 0 ? 1 : 0.3) * (0.4 + 0.6 * sp) * (1 + 0.12 * seats) * wear;
      const cooling = 0.02 * ((s.engineTemp ?? 45) - 35) * (0.5 + 0.9 * sp) * (s.environment === 'rainPuddles' ? 1.25 : 1);
      s.engineTemp = clamp((s.engineTemp ?? 45) + (heatIn - cooling) * dt, 35, 140);
      if (s.engineTemp >= 105 && !s.overheatWarned) {
        s.overheatWarned = true;
        this.ui?.toast?.('Engine is overheating! Ease off the throttle and let it cool.');
      } else if (s.engineTemp < 92) {
        s.overheatWarned = false;
      }
      if (s.engineTemp >= 115) {
        s.engine = Math.max(0, (s.engine ?? 100) - 0.6 * dt);
      }
    }

    const maxSpeed =
      modeSpeed *
      (this.driver.speedMod || 1) *
      mechanicalPower *
      conditionPower *
      (s.flatTyre ? 0.35 : 1) *
      ((s.engineTemp ?? 45) >= 105 ? 0.85 : 1);

    // Why the keke is slower than the throttle suggests (shown by the status chip).
    {
      const reasons = [];
      if (s.flatTyre) reasons.push('Flat tyre');
      if ((s.engineTemp ?? 45) >= 105) reasons.push('Engine overheating');
      if (engineHealth < 0.85) reasons.push(`Worn engine ${Math.round(engineHealth * 100)}%`);
      if (vehicleCondition < 0.6) reasons.push(`Body damage ${Math.round(vehicleCondition * 100)}%`);
      if ((s.loadFactor ?? 1) < 0.9) reasons.push('Heavy load');
      if ((s.fuel ?? 100) <= 0) reasons.push('No fuel');
      else if ((s.fuel ?? 100) < 8) reasons.push('Fuel nearly empty');
      if (s.environment === 'rainPuddles') reasons.push('Wet road');
      s.slowReasons = reasons;
    }

    if (s.reverseToForward) {
      if (!s.reverse) {
        s.reverseToForward = false;
      } else {
        s.speed = Math.max(0, s.speed - 45 * dt);
        s.signedSpeed = -s.speed;
        if (s.speed <= REVERSE_ENGAGE_SPEED) {
          s.speed = 0;
          s.signedSpeed = 0;
          s.reverse = false;
          s.reverseToForward = false;
          s.gas = true;
        }
      }
    }

    // BRAKE is also the reverse pedal: hold it at a standstill and the keke
    // engages reverse by itself. GAS brings it back to forward.
    if (!s.reverse && s.brake && !s.gas && s.speed <= REVERSE_ENGAGE_SPEED) {
      s.brakeHold = (s.brakeHold || 0) + dt;
      if (s.brakeHold >= 0.3 && !s.event) {
        s.reverse = true;
        s.speed = 0;
        s.signedSpeed = 0;
        s.pullOverSide = 0;
        s.brakeHold = 0;
      }
    } else {
      s.brakeHold = 0;
    }

    const reverseMax = Math.min(
      (s.reverseSpeed || REVERSE_MAX_SPEED) *
        (0.75 + 0.25 * engineHealth),
      REVERSE_MAX_SPEED,
    );

    // ----------------------------------------------------------
    // SPEED
    // ----------------------------------------------------------

    if (s.reverse) {
      // The driving model's forward-gear step is not running: let its weight-transfer reading fade out.
      if (s.drive) s.drive.longG += (0 - s.drive.longG) * Math.min(1, dt * 6);
      // Reverse accelerates only while the brake is held.
      if (s.fuel > 0 && s.brake) {
        s.speed +=
          (reverseMax - s.speed) *
          Math.min(1, 4.2 * dt);
      } else {
        // Coasting in reverse steadily reduces reverse speed.
        s.speed = Math.max(
          0,
          s.speed - 8.5 * dt,
        );
      }

      s.speed = Math.min(
        s.speed,
        reverseMax,
      );
    } else {
      const desiredSpeed =
        s.gas && s.fuel > 0
          ? maxSpeed
          : 0;

      const acceleration = s.brake
        ? 5.8
        : s.gas && s.fuel > 0
          ? this.mode === 'timeAttack'
            ? 1.8
            : 2.5
          : 1.6;

      // Passenger weight: a full keke pulls away slower and needs more road to
      // stop. Top speed is unchanged; only response changes (about -22% pull and
      // -14% braking with 4 seats full).
      const seatsLoaded = Math.min(
        4,
        (s.passengers || []).reduce((t, p) => t + (Number(p?.seats) || 1), 0),
      );
      const loadPull = 1 - 0.055 * seatsLoaded;
      const loadBrake = 1 / (1 + 0.04 * seatsLoaded);
      s.loadFactor = 1 - 0.055 * seatsLoaded;

      const engineResponse = 0.62 + 0.38 * engineHealth;
      const arcadeDrive = this.driveModel !== 'classic' && s.drive;
      if (arcadeDrive) {
        // Engine torque curve with gears, progressive brakes, engine braking, and grip from the road surface.
        s.speed = stepSpeed(s.drive, {
          speed: s.speed,
          vmax: maxSpeed,
          gas: Boolean(s.gas && s.fuel > 0),
          brake: Boolean(s.brake),
          grip: surfaceOf(s.environment).grip,
          seats: seatsLoaded,
          power: engineHealth,
          paceScale: this.mode === 'timeAttack' ? 0.72 : 1,
        }, dt);
      } else {
        s.speed +=
          (desiredSpeed - s.speed) *
          Math.min(1, acceleration * engineResponse * loadPull * dt);
      }

      if (s.brake) {
        // Slamming the brakes at speed throws passengers forward. Each rider
        // keeps their own tally; enough of it ends the gratitude tip.
        if (s.speed > 60) {
          for (const rider of s.passengers || []) {
            if (!rider) continue;
            rider.roughBraking = (rider.roughBraking || 0) + dt;
            if (rider.roughBraking >= 1.4 && !rider.complainedBraking) {
              rider.complainedBraking = true;
              this.ui?.toast?.('Passenger: "Driver, easy on the brake! You want to throw us out?"');
            }
          }
        }
        if (!arcadeDrive) {
          s.speed = Math.max(
            0,
            s.speed - 31 * loadBrake * dt,
          );
        }
      }
    }

    // ----------------------------------------------------------
    // STEERING
    // ----------------------------------------------------------

    const tyreHandling =
      0.48 + 0.52 * clamp((s.tyres ?? 100) / 100, 0, 1);

    let steeringResponse = 1;
    try {
      const requestedResponse = Number(this.dayCycle?.modifiers?.()?.steeringResponse);
      if (Number.isFinite(requestedResponse) && requestedResponse > 0) {
        steeringResponse = clamp(requestedResponse, 0.7, 1);
      }
    } catch { /* Ignore a failing optional day-cycle adapter. */ }

    const steeringRate = (
      s.environment === 'muddy'
        ? 4.1
        : s.environment === 'rainPuddles'
          ? 5.2 // wet road: the keke is slower to answer the wheel
          : 6.6
    ) * tyreHandling * steeringResponse;

    const seatsNow = Math.min(
      4,
      (s.passengers || []).reduce((t, p) => t + (Number(p?.seats) || 1), 0),
    );
    if (this.driveModel !== 'classic' && s.drive) {
      // A damped spring towards the chosen lane, eased in and capped, less agile at speed / on a slippery road / loaded.
      s.steer = stepSteer(s.drive, {
        steer: s.steer,
        target: s.targetLane,
        speed: s.speed,
        vmax: maxSpeed,
        grip: surfaceOf(s.environment).grip,
        seats: seatsNow,
        handling: tyreHandling * steeringResponse,
      }, dt);
    } else {
      s.steer +=
        (s.targetLane - s.steer) *
        Math.min(1, dt * steeringRate);
    }

    // Microsleep: an exhausted driver drifts toward the lane edge for about a
    // second, with a rumble-strip shake, then the normal steering pulls back.
    try {
      const tired = Number(this.dayCycle?.state?.fatigue) || 0;
      if (tired >= 85 && s.speed > 8) {
        s.microsleepTimer = (s.microsleepTimer ?? (7 + Math.random() * 6)) - dt;
        if (s.microsleepTimer <= 0 && !(s.microsleepLeft > 0)) {
          s.microsleepLeft = 0.9;
          s.microsleepDir = Math.random() < 0.5 ? -1 : 1;
          s.microsleepTimer = 9 + Math.random() * 7 - (tired - 85) * 0.25;
          this.ui?.toast?.('You dozed off! Steer back into your lane.');
        }
        if (s.microsleepLeft > 0) {
          s.microsleepLeft -= dt;
          s.steer += s.microsleepDir * 0.5 * dt;
          s.crashShake = Math.max(s.crashShake || 0, 0.12);
        }
      } else {
        s.microsleepLeft = 0;
      }
      // Hunger: a starving driver loses strength, so top speed sags until he eats.
      const hungry = Number(this.dayCycle?.state?.hunger) || 0;
      if (hungry >= 90 && s.speed > 24) {
        s.speed = Math.max(24, s.speed - dt * 3.2);
        s.hungerToastAt = (s.hungerToastAt ?? 0) - dt;
        if (s.hungerToastAt <= 0) { s.hungerToastAt = 45; this.ui?.toast?.('You are starving and growing weak. Stop and eat a meal.'); }
      }
    } catch { /* optional day-cycle adapter */ }

    s.crashShake = Math.max(
      0,
      s.crashShake - dt * 2.5,
    );

    if (
      s.speed > 7.5 ||
      Math.abs(s.steer - s.targetLane) > 0.4
    ) {
      s.pullOverSide = 0;
    }

    // ----------------------------------------------------------
    // ENVIRONMENT SPEED LIMITS
    // ----------------------------------------------------------

    if (!s.reverse) {
      if (s.environment === 'muddy') {
        s.speed = Math.min(
          s.speed,
          36 * (this.driver.speedMod || 1),
        );
      }

      if (s.environment === 'rainPuddles') {
        s.speed = Math.min(
          s.speed,
          38 * (this.driver.speedMod || 1),
        );
      }

      if (
        s.environment === 'schoolGate' ||
        s.environment === 'mosqueJunction'
      ) {
        s.speed = Math.min(
          s.speed,
          28 * (this.driver.speedMod || 1),
        );
      }
    }

    this.syncSignedSpeed();

    // The body: weight transfer, suspension, rough road. Visual only, the renderer reads s.drive.
    s.driveArcade = this.driveModel !== 'classic' && Boolean(s.drive);
    if (s.driveArcade) {
      const surface = surfaceOf(s.environment);
      stepBody(s.drive, {
        speed: s.speed,
        distanceDelta: (s.speed / 3600) * dt,
        seats: seatsNow,
        rough: surface.rough,
        latLanesPerS2: s.drive.latAcc,
      }, dt);
    }

    // Reverse travel does not count as forward career distance.
    if (
      !s.reverse &&
      s.signedSpeed > 0
    ) {
      s.distance +=
        (s.signedSpeed / 3600) * dt;
    }

    // ----------------------------------------------------------
    // DAILY DISTANCE
    // ----------------------------------------------------------

    const distanceSteps =
      Math.floor(s.distance * 10) -
      Math.floor(s.lastDailyDistance * 10);

    if (distanceSteps > 0) {
      this.dailyAdd(
        'distance',
        distanceSteps / 10,
      );

      s.lastDailyDistance =
        Math.floor(s.distance * 10) / 10;
    }

    // ----------------------------------------------------------
    // TIME AND LEVEL
    // ----------------------------------------------------------

    s.gameClockMinutes =
      (408 + s.elapsed * 1.1) % 1440;

    s.night =
      s.gameClockMinutes < 360 ||
      s.gameClockMinutes >= 1140;

    s.level = 1 + Math.floor(s.distance / 1.5);

    const passengers = s.passengers.reduce(
      (total, passenger) =>
        total + passenger.seats,
      0,
    );

    // ----------------------------------------------------------
    // FUEL
    // ----------------------------------------------------------

    const fuelBase =
      this.mode === 'fuel'
        ? 0.045
        : 0.095;

    const fuelRate =
      fuelBase +
      s.speed / 1650 +
      passengers * 0.007 +
      (
        s.gas || (s.reverse && s.brake)
          ? 0.035
          : 0
      );

    s.fuel = Math.max(
      0,
      s.fuel - dt * fuelRate,
    );

    if (s.fuel <= 0) {
      s.speed = Math.max(
        0,
        s.speed - 28 * dt,
      );

      this.syncSignedSpeed();

      if (this.mode === 'fuel') {
        this.finishRun(
          'Fuel challenge failed · tank empty',
        );

        return;
      }

      if (s.toastCooldown <= 0) {
        this.ui.toast(DIALECT[s.dialect].fuel);
        s.toastCooldown = 3.5;
      }
    }

    // ----------------------------------------------------------
    // ENVIRONMENT EFFECTS
    // ----------------------------------------------------------

    if (s.environment !== 'clear') {
      s.environmentDuration = Math.max(
        0,
        s.environmentDuration - dt,
      );

      if (s.environmentDuration === 0) {
        s.environment = 'clear';
      }
    }

    if (
      s.condition <= 0 ||
      s.engine <= 0 ||
      s.tyres <= 0
    ) {
      this.endRun('Keke breakdown');
      return;
    }

    // ----------------------------------------------------------
    // ROAD OBJECTS AND TRAFFIC
    // ----------------------------------------------------------

    this.moveZones(dt);

    const collisionsBeforeTraffic = s.collisions;

    this.moveTraffic(dt);

    if (s.collisions === collisionsBeforeTraffic) {
      if (!s.reverse && s.signedSpeed > 0) {
        s.cleanDistance +=
          (s.signedSpeed / 3600) * dt;
      }

      s.safeSpeedSeconds =
        !s.reverse && s.speed >= SAFE_SPEED_MISSION_KMH
          ? s.safeSpeedSeconds + dt
          : 0;
    } else {
      s.cleanDistance = 0;
      s.safeSpeedSeconds = 0;
    }

    this.missionAdd(
      'noCollisionKm',
      s.cleanDistance,
    );

    this.missionAdd(
      'safeSpeedSeconds',
      s.safeSpeedSeconds,
    );

    if (this.state !== 'PLAY') return;

    // ----------------------------------------------------------
    // PROGRESSION AND UI
    // ----------------------------------------------------------

    this.updateEnvironment(dt);
    this.checkProgress(dt);
    this.missionUpdate();

    this.audio.engine(s.signedSpeed);

    this.ui.update(
      s,
      this.route,
      this.driver,
    );

    if (
      this.mode === 'timeAttack' &&
      s.distance >= 3.5
    ) {
      const medal = s.elapsed <= 95
        ? 'Gold'
        : s.elapsed <= 125
          ? 'Silver'
          : 'Bronze';

      updateBestTime(
        this.route.id,
        s.elapsed,
      );

      if (medal === 'Gold') {
        save.goldTimes =
          (save.goldTimes || 0) + 1;
      }

      this.finishRun(
        `${medal} medal · Time Attack complete`,
      );

      return;
    }

    if (
      this.mode === 'fuel' &&
      s.distance >= 4
    ) {
      s.score += Math.floor(s.fuel * 35);

      this.finishRun(
        'Fuel challenge complete',
      );

      return;
    }

    if (
      this.mode === 'potholes' &&
      s.distance >= 3
    ) {
      this.finishRun(
        s.potholeHits < 8
          ? 'Road survived · Potholes Challenge'
          : 'Too many potholes',
      );
    }
  }

  // ==========================================================
  // ROAD OBJECTS — DIRECTION-AWARE MOVEMENT
  // ==========================================================

  moveZones(dt) {
    const s = this.s;

    const movingForward =
      !s.reverse &&
      s.signedSpeed > 0.05;

    // Forward speed decreases depth.
    // Reverse speed increases depth.
    const signedScroll =
      dt * (s.signedSpeed / ROAD_DEPTH_SCALE);

    this.retargetStaleDropZones();

    for (
      let index = s.zones.length - 1;
      index >= 0;
      index -= 1
    ) {
      const zone = s.zones[index];

      // Save the old depth to detect collisions that occur
      // between two simulation frames.
      const previousDepth = zone.depth;

      // Update depth before performing interaction checks.
      zone.depth -= signedScroll;

      const targetForZone = zone.lane - 1;

      const aligned =
        Math.abs(s.steer - targetForZone) <=
        (
          zone.type === 'pothole'
            ? 0.42
            : 0.48
        );

      const inRoadsideInteractionRange =
        zone.depth <= 0.19 &&
        zone.depth >= 0.055;

      const inApproachRange =
        zone.depth <= 0.34 &&
        zone.depth > 0.19;

      const permittedStopSpeed =
        zone.hub ? 6.5 : 12;

      // A drop-off with nobody aboard is only scenery: no warning, no pull-in, no stop.
      const idleDrop = zone.type === 'drop' && !s.passengers.length;

      // --------------------------------------------------------
      // ROADSIDE STOP WARNING
      // --------------------------------------------------------

      if (
        movingForward &&
        inApproachRange &&
        zone.type !== 'pothole' &&
        !idleDrop &&
        aligned &&
        s.speed > permittedStopSpeed &&
        !zone.warned &&
        (zone.retryAt || 0) <= s.elapsed
      ) {
        this.ui.toast(
          zone.hub
            ? `${zone.stopName || 'KEKE STOP'} AHEAD · brake and pull into the stop`
            : 'Roadside stop ahead · slow and pull to the shoulder',
        );

        zone.warned = true;
        zone.retryAt = s.elapsed + 3.2;
      }

      // --------------------------------------------------------
      // PULL-IN ASSIST
      //
      // A driver lining up with a stop eases off on the approach, like a real
      // keke pulling in to the kerb, so the stop never needs a hard brake.
      // --------------------------------------------------------

      if (
        movingForward &&
        aligned &&
        zone.type !== 'pothole' &&
        !idleDrop &&
        zone.depth <= 0.34 &&
        zone.depth >= 0.055 &&
        s.speed > 2
      ) {
        // Speed allowed at this distance: full speed far out, a gentle crawl once beside the stop.
        const crawl = permittedStopSpeed * 0.8;
        const allowed = zone.depth <= 0.19
          ? crawl
          : crawl + (zone.depth - 0.19) * ((120 - crawl) / 0.15);
        if (s.speed > allowed) {
          s.speed = Math.max(2, allowed);
          s.signedSpeed = s.speed;
        }
      }

      // --------------------------------------------------------
      // POTHOLE COLLISION
      //
      // A pothole remains visible as it approaches.
      // It causes damage only at the contact plane, not anywhere
      // inside the broad roadside interaction zone.
      //
      // Swept collision checks prevent fast vehicles from skipping
      // the contact plane between successive frames.
      // --------------------------------------------------------

      if (
        movingForward &&
        zone.type === 'pothole' &&
        aligned &&
        s.speed > 0.5
      ) {
        const crossedImpactPlane =
          previousDepth > POTHOLE_IMPACT_DEPTH &&
          zone.depth <= POTHOLE_IMPACT_DEPTH;

        const insideContactBand =
          zone.depth <= POTHOLE_CONTACT_MAX &&
          zone.depth >= POTHOLE_CONTACT_MIN;

        if (
          crossedImpactPlane ||
          insideContactBand
        ) {
          this.hitPothole(zone);

          s.zones.splice(index, 1);

          // A pothole that an event added is not replaced, or every event would leave the road with more stops for good.
          if (!zone.temporary) this.spawnZone();

          continue;
        }
      }

      // --------------------------------------------------------
      // PASSENGERS, FUEL, AND ROADSIDE INTERACTIONS
      //
      // These actions are available only while moving forward.
      // Reversing past an object must not automatically pick up
      // passengers, drop fares, or refuel.
      // --------------------------------------------------------

      if (
        movingForward &&
        zone.type !== 'pothole' &&
        !idleDrop &&
        aligned &&
        inRoadsideInteractionRange &&
        s.speed <= permittedStopSpeed
      ) {
        s.pullOverSide =
          zone.side ||
          (zone.lane === 0 ? -1 : 1);

        let handled = true;

        if (zone.type === 'pickup') {
          handled = this.pickup(zone);
        } else if (zone.type === 'drop') {
          handled = this.drop(zone) !== false;
        } else if (zone.type === 'fuel') {
          handled = this.refuel(zone);
        }

        if (handled) {
          s.zones.splice(index, 1);

          this.spawnZone();

          continue;
        }
      }

      // --------------------------------------------------------
      // REMOVE OBJECTS OUTSIDE THE ACTIVE WORLD
      // --------------------------------------------------------

      if (
        zone.depth < -0.08 ||
        zone.depth > 1.9
      ) {
        s.zones.splice(index, 1);

        if (!zone.temporary) this.spawnZone();
      }
    }
  }

  // ==========================================================
  // FUEL STATION
  // ==========================================================

  refuel() {
    const s = this.s;

    if (s.refillCooldown > 0) {
      return false;
    }

    if (s.fuel >= 98) {
      this.ui.toast('Tank is nearly full');
      return true;
    }

    s.fuel = Math.min(
      100,
      s.fuel + 42,
    );

    s.refills += 1;

    this.dailyAdd('refills', 1);

    s.refillCooldown = 3;

    this.missionAdd('refills', 1);

    this.ui.toast(
      'Fuel filled · Alhamdulillah',
    );

    this.audio.pickup();

    return true;
  }

  // ==========================================================
  // POTHOLE DAMAGE
  // ==========================================================

  hitPothole() {
    const s = this.s;

    s.potholeHits += 1;
    if (s.drive) applyBump(s.drive, s.environment === 'muddy' ? 1.1 : 0.9);

    const severity =
      s.environment === 'badRoad'
        ? 1.15
        : s.environment === 'muddy'
          ? 1.25
          : 1;

    const damageModifier =
      this.driver.damageTakenMod || 1;

    s.tyres = Math.max(
      0,
      s.tyres -
        7.5 *
        severity *
        damageModifier,
    );

    s.condition = Math.max(
      0,
      s.condition -
        2.2 *
        severity *
        damageModifier,
    );

    s.engine = Math.max(
      0,
      s.engine -
        0.8 *
        severity,
    );

    s.speed *= 0.86;

    this.syncSignedSpeed();

    s.crashShake = Math.max(
      s.crashShake || 0,
      0.24 * severity,
    );

    showCollisionFlash('pothole', severity);

    s.steer = clamp(
      s.steer +
        (Math.random() < 0.5 ? -0.055 : 0.055),
      -1,
      1,
    );

    this.audio.beep?.(105, 0.14);

    this.ui.toast(
      `POTHOLE! Tyres damaged · ${s.potholeHits} hit${s.potholeHits === 1 ? '' : 's'}`,
    );
  }

  // ==========================================================
  // TRAFFIC MOVEMENT AND COLLISIONS
  // ==========================================================

  moveTraffic(dt) {
    const s = this.s;

    // Use the actual rendered lateral position, including roadside pull-over.
    // The old lane-only comparison ignored pullOverSide and let side-by-side
    // GLB models visibly overlap without registering a collision.
    const playerWorldX = clamp(
      (Number(s.steer) || 0) * 3 + (Number(s.pullOverSide) || 0) * 2.35,
      -4.5,
      4.5,
    );

    for (
      let index = s.traffic.length - 1;
      index >= 0;
      index -= 1
    ) {
      const vehicle = s.traffic[index];

      const previousDepth = vehicle.depth;

      // Visual-only post-contact deflection makes an impact readable instead
      // of letting one GLB appear to slide straight through the player.
      if (Number(vehicle.collisionKickTime) > 0) {
        const duration = Number(vehicle.collisionKickDuration) || 0.44;
        vehicle.collisionKickTime = Math.max(0, Number(vehicle.collisionKickTime) - dt);
        const progress = clamp(1 - vehicle.collisionKickTime / duration, 0, 1);
        vehicle.visualOffsetX = (Number(vehicle.collisionKickSide) || 1) * 0.92 * Math.sin(Math.PI * progress);
        if (vehicle.collisionKickTime === 0) vehicle.visualOffsetX = 0;
      } else {
        vehicle.visualOffsetX = 0;
      }

      const trafficSpeed =
        Number.isFinite(vehicle.speedKmh)
          ? vehicle.speedKmh
          : vehicle.direction === -1
            ? 30
            : 22;

      const roadFactor =
        s.environment === 'juma'
          ? 0.78
          : s.environment === 'muddy'
            ? 0.84
            : 1;

      // Direction -1 represents oncoming traffic.
      const trafficSignedSpeed =
        vehicle.direction === -1
          ? -trafficSpeed
          : trafficSpeed;

      const closingSpeed =
        s.signedSpeed - trafficSignedSpeed;

      vehicle.depth -=
        (closingSpeed / ROAD_DEPTH_SCALE) *
        dt *
        roadFactor;

      const trafficHalfLength = TRAFFIC_COLLISION_LENGTH[vehicle.type] || 1.65;
      const trafficHalfWidth = TRAFFIC_COLLISION_WIDTH[vehicle.type] || 0.82;
      const combinedHalfLength = trafficHalfLength + PLAYER_KEKE_HALF_LENGTH;
      // Keep a named reference contact plane for debugging; unlike the old
      // plane-only test, the actual test below uses swept model dimensions.
      const impactDepth = clamp(
        (trafficHalfLength + PLAYER_KEKE_HALF_LENGTH - 2) / 88,
        0.004,
        0.027,
      );
      const crossedImpactPlane = closingSpeed > 0
        && previousDepth > impactDepth
        && vehicle.depth <= impactDepth;
      const previousLongitudinalSeparation = 2 + previousDepth * 88;
      const currentLongitudinalSeparation = 2 + vehicle.depth * 88;
      const sweptLongitudinalGap = previousLongitudinalSeparation * currentLongitudinalSeparation <= 0
        ? 0
        : Math.min(
            Math.abs(previousLongitudinalSeparation),
            Math.abs(currentLongitudinalSeparation),
          );
      const longitudinalOverlap = crossedImpactPlane || sweptLongitudinalGap <= combinedHalfLength;

      // Do not use `Number(lane) || 1`: lane 0 is a valid left lane, not the
      // centre lane. Match the rendered position, including visible deflection.
      const rawLane = Number(vehicle.lane);
      const trafficLane = Number.isFinite(rawLane) ? clamp(rawLane, 0, 2) : 1;
      const trafficWorldX =
        (trafficLane - 1) * 3 + (Number(vehicle.visualOffsetX) || 0);
      const lateralGap = Math.abs(trafficWorldX - playerWorldX);
      const collisionGap = PLAYER_KEKE_HALF_WIDTH + trafficHalfWidth + 0.12;
      const nearMissGap = collisionGap + 0.72;

      if (!vehicle.passed && longitudinalOverlap) {
        // Re-check every overlapping frame. This catches a player steering
        // sideways into a vehicle already beside them, even when both vehicles
        // have nearly identical speeds and neither crosses a narrow depth plane.
        vehicle.contactObserved = true;
        vehicle.contactMinLateralGap = Math.min(
          Number.isFinite(vehicle.contactMinLateralGap)
            ? vehicle.contactMinLateralGap
            : Infinity,
          lateralGap,
        );
        if (closingSpeed > 4) vehicle.contactWasClosing = true;

        if (lateralGap <= collisionGap) {
          vehicle.passed = true;
          vehicle.collisionKickDuration = 0.44;
          vehicle.collisionKickTime = 0.44;
          vehicle.collisionKickSide = trafficWorldX >= playerWorldX ? 1 : -1;
          vehicle.visualOffsetX = vehicle.collisionKickSide * 0.08;

          // Invulnerability prevents repeat damage, not physical collision
          // classification or the visual contact response.
          if (s.invuln <= 0) this.hit(vehicle);
        } else if (lateralGap <= nearMissGap) {
          vehicle.nearMissPending = true;
        }
      } else if (!vehicle.passed && vehicle.contactObserved) {
        // Only finalize a safe pass after the body has cleared the keke. This
        // leaves collision checks active during lane changes and pull-overs.
        vehicle.passed = true;
        if (
          vehicle.nearMissPending &&
          vehicle.contactWasClosing &&
          vehicle.contactMinLateralGap <= nearMissGap
        ) {
          s.nearMisses += 1;
          this.dailyAdd('nearMisses', 1);
          s.combo = Math.min(20, s.combo + 1);
          s.comboTimer = 5.5;
          const bonus = Math.floor(80 * this.comboMultiplier());
          s.score += bonus;
          this.ui.toast(`Near miss! +₦${bonus.toLocaleString()} · combo ×${s.combo}`);
          this.missionAdd('nearMisses', 1);
          this.missionAdd('combo', s.combo);
        }
      }

      if (
        vehicle.depth < -0.12 ||
        vehicle.depth > 1.9
      ) {
        s.traffic.splice(index, 1);

        this.spawnTraffic();
      }
    }
  }

  comboMultiplier() {
    const combo = this.s.combo;

    if (combo >= 12) return 2;
    if (combo >= 8) return 1.6;
    if (combo >= 5) return 1.3;
    if (combo >= 3) return 1.15;

    return 1;
  }

  // ==========================================================
  // TRAFFIC DAMAGE
  // ==========================================================

  hit(vehicle) {
    const s = this.s;

    s.collisions += 1;

    s.cleanDistance = 0;
    s.safeSpeedSeconds = 0;

    const trafficSpeed =
      Number.isFinite(vehicle.speedKmh)
        ? vehicle.speedKmh
        : 25;

    const trafficSignedSpeed =
      vehicle.direction === -1
        ? -trafficSpeed
        : trafficSpeed;

    const relativeSpeed = Math.abs(
      s.signedSpeed - trafficSignedSpeed,
    );

    const heavy = [
      'truck',
      'bus',
    ].includes(vehicle.type);

    const luxury =
      vehicle.type === 'suv' ||
      vehicle.type === 'car';

    const damageModifier =
      this.driver.damageTakenMod || 1;

    const severity = clamp(
      (relativeSpeed - 4) / 48,
      0.08,
      1.1,
    );

    const bodyBase = heavy
      ? 15
      : vehicle.type === 'keke'
        ? 5
        : 7.5;

    s.speed *=
      1 - (heavy ? 0.28 : 0.16) * severity;

    s.condition = Math.max(
      0,
      s.condition -
        bodyBase *
        severity *
        damageModifier,
    );

    s.engine = Math.max(
      0,
      s.engine -
        (heavy ? 5.5 : 2.2) *
        severity *
        damageModifier,
    );

    s.tyres = Math.max(
      0,
      s.tyres -
        (heavy ? 4.5 : 1.8) *
        severity *
        damageModifier,
    );

    s.heat = Math.min(
      100,
      s.heat + (heavy ? 8 : 3) * severity,
    );

    s.invuln = 1.15;
    s.combo = 0;

    s.crashShake = Math.max(
      s.crashShake,
      clamp(relativeSpeed / 65, 0.2, 1),
    );

    showCollisionFlash('traffic', severity, ((Number(vehicle.lane) || 1) - 1) * 3 - ((Number(s.steer) || 0) * 3 + (Number(s.pullOverSide) || 0) * 2.35));

    s.steer = clamp(
      s.steer +
        (Math.random() < 0.5 ? -1 : 1) *
        0.06 *
        severity,
      -1,
      1,
    );

    this.syncSignedSpeed();

    this.audio.crash();

    this.ui.toast(
      heavy
        ? 'Heavy bump · check the keke, then keep going'
        : 'Traffic scrape · ease off and recover',
    );

    if (
      luxury &&
      relativeSpeed > 32 &&
      Math.random() < 0.12
    ) {
      this.beginEvent('rich');
    } else if (Math.random() < 0.035) {
      this.beginEvent('robber');
    }

    if (
      s.condition < 25 ||
      s.engine < 25 ||
      s.tyres < 25
    ) {
      this.ui.toast(
        'Vehicle needs attention · look for a roadside mechanic',
      );
    }
  }

  // ==========================================================
  // PASSENGER PICKUP
  // ==========================================================

  pickup(zone) {
    const s = this.s;

    const occupied = s.passengers.reduce(
      (total, passenger) =>
        total + passenger.seats,
      0,
    );

    const special =
      Boolean(zone.hub) &&
      Math.random() <
        0.10 * (this.driver.flags?.luck || 1);

    const female = Math.random() < 0.58;

    const largePassenger =
      Boolean(zone.hub) &&
      !special &&
      Math.random() < 0.30;

    const groupPickup =
      Boolean(zone.hub) &&
      !special &&
      !largePassenger;

    const vip = Math.random() < 0.10;

    const requestedSeats = zone.hub
      ? special || largePassenger
        ? 2
        : clamp(zone.seats || 2, 2, 4)
      : 1;

    if (occupied + requestedSeats > s.capacity) {
      // This runs every frame while the keke waits beside the stop: say it once, then every few seconds.
      if ((zone.fullToastAt || 0) <= (s.elapsed || 0)) {
        zone.fullToastAt = (s.elapsed || 0) + 3;
        this.ui.toast(
          zone.hub
            ? 'Checkpoint group needs more seats · clear space first'
            : 'Keke full · drop a passenger first',
        );
      }

      return false;
    }

    if (
      this.driver.id === 'mayen-mata' &&
      !female &&
      Math.random() < 0.25
    ) {
      this.ui.toast(
        'Mayen Mata prioritises women passengers · this pickup is skipped.',
      );

      return true;
    }

    const className = special
      ? 'family passenger'
      : groupPickup
        ? 'checkpoint group'
        : largePassenger
          ? 'large passenger'
          : vip
            ? 'VIP'
            : female
              ? 'market woman'
              : 'worker';

    const fareFactor =
      randomBetween(1.0, 1.7) *
      (s.night ? 1.25 : 1) *
      (vip ? 1.45 : 1) *
      (zone.hub ? 1.15 : 1) *
      (s.breakfastEaten ? 1.05 : 1) *
      (s.fareMood || 1);

    const passenger = {
      name: special
        ? 'Aishat & 2-year-old Hibba'
        : largePassenger
          ? choose([
            'Malam Lawan (large passenger)',
            'Hajiya Hauwa (large passenger)',
          ])
          : groupPickup
            ? choose([
              'Hajiya Zainab and family',
              'Two market traders',
              'Three students',
              'Malam Musa and his children',
            ])
            : choose([
              'Malam Musa',
              'Hajiya Zainab',
              'Amina',
              'Bello',
              'Fatima',
              'Abubakar',
              'Student Ali',
              'Businessman Sani',
            ]),

      dest: zone.dest,
      seats: requestedSeats,

      fare: Math.floor(
        this.route.baseFare *
        fareFactor *
        (this.driver.fareMult || 1),
      ),

      class: className,
      female,
      special,
      group: Boolean(zone.hub),

      // Record the road conditions when this passenger boards.
      // A safe trip is rewarded only if no new collision, pothole
      // strike, or near-miss occurs before this passenger is dropped.
      tripStart: {
        collisions: s.collisions || 0,
        potholeHits: s.potholeHits || 0,
        nearMisses: s.nearMisses || 0,
        fuel: Number.isFinite(s.fuel) ? s.fuel : 100,
        distance: Number.isFinite(s.distance) ? s.distance : 0,
        tyres: Number.isFinite(s.tyres) ? s.tyres : 100,
        engine: Number.isFinite(s.engine) ? s.engine : 100,
        condition: Number.isFinite(s.condition) ? s.condition : 100,
        elapsed: Number.isFinite(s.elapsed) ? s.elapsed : 0,
      },
    };

    if (
      this.driver.flags?.womenBonus &&
      female
    ) {
      passenger.fare = Math.floor(
        passenger.fare *
        this.driver.flags.womenBonus,
      );
    }

    s.passengers.push(passenger);
    s.boards += 1;

    this.dailyAdd('boards', 1);

    if (vip) {
      s.vip += 1;

      this.dailyAdd('vip', 1);
    }

    if (special) {
      s.aishat += 1;

      this.dailyAdd('aishat', 1);

      this.ui.toast(
        'Aishat and little Hibba boarded · Allah ya kiyaye!',
      );

      this.missionAdd('aishat', 1);
    } else if (largePassenger) {
      this.ui.toast(
        `${(zone && zone.stopName) || 'KEKE STOP'} · ${passenger.name} boarded · 2 seats used`,
      );
    } else if (groupPickup) {
      this.ui.toast(
        `KEKE STOP · ${passenger.name} loaded (${passenger.seats} seats)`,
      );
    } else {
      this.ui.toast(
        `${passenger.name}: "Driver, drop me at ${passenger.dest}"`,
      );
    }

    if (
      this.driver.flags?.womenBonus &&
      female
    ) {
      this.ui.toast(
        'Mayen Mata · women passenger bonus',
      );
    }

    this.missionAdd('boards', 1);

    if (vip) {
      this.missionAdd('vip', 1);
    }

    this.audio.pickup();

    if (
      Math.random() < 0.12 &&
      this.mode === 'career'
    ) {
      window.setTimeout(() => {
        if (
          this.state === 'PLAY' &&
          !this.s.event
        ) {
          this.beginEvent('fare');
        }
      }, 0);
    }

    return true;
  }

  // ==========================================================
  // PASSENGER DROP-OFF
  // ==========================================================

  drop(zone) {
    const s = this.s;

    if (!s.passengers.length) {
      this.ui.toast('No passengers onboard');

      return true;
    }

    // The passenger told the driver exactly where to stop. Find whoever asked for THIS place.
    const askedHere = s.passengers.findIndex((p) => p.dest === zone.dest);
    if (askedHere > 0) {
      s.passengers.unshift(s.passengers.splice(askedHere, 1)[0]);
    }

    const passenger = s.passengers[0];

    const matched =
      passenger.dest === zone.dest;

    if (!matched && this.mode !== 'matchDrop') {
      if (s.toastCooldown <= 0) {
        this.ui.toast(
          `${passenger.name}: "Ba nan ba! Not ${zone.dest}. Take me to ${passenger.dest}!"`,
        );
        s.toastCooldown = 3;
      }
      return false;
    }

    let fare = passenger.fare;
    let destinationMasteryBonus = 0;
    let fuelEconomyBonus = 0;
    let trustedDriverBonus = 0;
    let marketServiceBonus = 0;
    let vehicleCareBonus = 0;
    let passengerGratitudeTip = 0;

    // The cycle is optional until main.js wires the live day-loop. A missing
    // or malformed adapter must never alter the established fare calculation.
    let dayFareMultiplier = 1;
    try {
      const requestedMultiplier = Number(this.dayCycle?.modifiers?.()?.fareMultiplier);
      if (Number.isFinite(requestedMultiplier) && requestedMultiplier > 0) {
        dayFareMultiplier = clamp(requestedMultiplier, 0.5, 2);
      }
      const tip = Number(this.dayCycle?.modifiers?.()?.tipMultiplier);
      if (Number.isFinite(tip) && tip > 0) dayFareMultiplier *= clamp(tip, 0.85, 1);
    } catch { /* Ignore a failing optional day-cycle adapter. */ }
    fare = Math.floor(fare * dayFareMultiplier);
    if (s.farePerk && performance.now() < s.farePerk.until) fare = Math.floor(fare * (1 + s.farePerk.bonus));

    const tripStart = passenger.tripStart || {};
    const safeTrip =
      (s.collisions || 0) <= (tripStart.collisions ?? (s.collisions || 0)) &&
      (s.potholeHits || 0) <= (tripStart.potholeHits ?? (s.potholeHits || 0)) &&
      (s.nearMisses || 0) <= (tripStart.nearMisses ?? (s.nearMisses || 0));

    // Reward fuel-conscious journeys without requiring a special game mode.
    const fuelAtBoarding = Number.isFinite(tripStart.fuel) ? tripStart.fuel : s.fuel;
    const fuelUsed = Math.max(0, fuelAtBoarding - s.fuel);
    const tripDistance = Math.max(0, s.distance - (tripStart.distance ?? s.distance));
    const economicalFuelLimit = 1.25 + tripDistance * 8.5;
    const fuelEfficientTrip = tripDistance >= 0.025 && fuelUsed <= economicalFuelLimit;

    // Reward drivers who finish a passenger trip without abusing the keke.
    const vehicleWearDuringTrip =
      Math.max(0, (tripStart.tyres ?? s.tyres) - s.tyres) +
      Math.max(0, (tripStart.engine ?? s.engine) - s.engine) +
      Math.max(0, (tripStart.condition ?? s.condition) - s.condition);
    const vehicleCarefulTrip = safeTrip && vehicleWearDuringTrip <= 2 && s.tyres >= 55 && s.engine >= 55;
    if (vehicleCarefulTrip) {
      vehicleCareBonus = Math.min(350, Math.max(35, Math.floor(fare * 0.05)));
      fare += vehicleCareBonus;
      s.score += vehicleCareBonus;
      this.ui.toast(`Keke care bonus · +₦${vehicleCareBonus.toLocaleString()} · protected your vehicle`);
    }

    // Passenger trust grows with careful trips and falls after rough journeys.
    // The fare adjustment is deliberately modest and bounded.
    s.passengerTrust = clamp(
      (Number.isFinite(s.passengerTrust) ? s.passengerTrust : 50) + (safeTrip ? 4 : -6),
      0,
      100,
    );
    const trustFareRate = 0.9 + (s.passengerTrust / 100) * 0.3;
    fare = Math.floor(fare * trustFareRate);

    // Passengers have places to be. A trip that drags far beyond what the
    // distance needs earns a cut fare (up to 30%) and a complaint.
    if (Number.isFinite(tripStart.elapsed) && Number.isFinite(tripStart.distance)) {
      const tripKm = Math.max(0, s.distance - tripStart.distance);
      const tripSeconds = Math.max(0, (s.elapsed || 0) - tripStart.elapsed);
      const allowed = 30 + tripKm * 75;
      if (tripKm >= 0.05 && tripSeconds > allowed * 1.4) {
        const cut = clamp((tripSeconds / allowed - 1.4) * 0.25, 0.05, 0.3);
        const before = fare;
        fare = Math.floor(fare * (1 - cut));
        this.ui?.toast?.(`Passenger: "Driver, we have been on this road forever!" · fare cut by ₦${(before - fare).toLocaleString()}`);
      }
    }

    if (matched) {
      s.streak += 1;

      this.dailyAdd('streak', s.streak);
    } else {
      s.streak = 0;
    }

    if (this.mode === 'matchDrop') {
      fare = Math.floor(
        fare * (matched ? 1.75 : 0.35),
      );

      if (matched) {
        s.matchedDrops += 1;

        this.dailyAdd('matchedDrops', 1);

        this.ui.toast(
          `Correct destination! ×${s.streak}`,
        );
      } else {
        this.ui.toast(
          'Wrong stop · reduced fare',
        );
      }
    } else if (matched) {
      fare = Math.floor(fare * 1.25);

      s.matchedDrops += 1;

      this.dailyAdd('matchedDrops', 1);
    }

    // Reward learning destination patterns through consecutive correct drop-offs.
    // Milestones trigger once per streak and reset naturally after a wrong stop.
    if (matched && [3, 5, 8, 12].includes(s.streak)) {
      const milestoneRates = { 3: 0.08, 5: 0.12, 8: 0.16, 12: 0.20 };
      destinationMasteryBonus = Math.max(
        60,
        Math.floor(passenger.fare * milestoneRates[s.streak]),
      );
      fare += destinationMasteryBonus;
    }

    // A fuel-efficient trip earns a modest fare bonus, separate from the
    // safe-driving reward so players can benefit from both systems.
    if (fuelEfficientTrip) {
      fuelEconomyBonus = Math.min(500, Math.max(30, Math.floor(fare * 0.08)));
      fare += fuelEconomyBonus;
      s.score += fuelEconomyBonus;
      this.ui.toast(`Fuel-smart trip · +₦${fuelEconomyBonus.toLocaleString()} · saved ${fuelUsed.toFixed(1)} fuel`);
    }

    // Market-hub passengers reward reliable service: only a correctly matched,
    // incident-free trip earns this extra Kano market-service payment.
    if (passenger.group && matched && safeTrip) {
      marketServiceBonus = Math.min(450, Math.max(40, Math.floor(fare * 0.07)));
      fare += marketServiceBonus;
      s.score += marketServiceBonus;
      this.ui.toast(`Market service bonus · +₦${marketServiceBonus.toLocaleString()} · safe delivery to the hub`);
    }

    // Highly trusted drivers earn a loyalty payment for completing a safe
    // passenger trip. The cap keeps this reward useful without inflating fares.
    if (safeTrip && s.passengerTrust >= 80) {
      trustedDriverBonus = Math.min(600, Math.max(50, Math.floor(fare * 0.06)));
      fare += trustedDriverBonus;
      s.score += trustedDriverBonus;
      this.ui.toast(`Trusted-driver loyalty · +₦${trustedDriverBonus.toLocaleString()} · passengers trust your keke`);
    }

    // A passenger may leave a small gratitude tip when the destination is
    // correct, the trip is incident-free, and trust has been earned. This is
    // intentionally deterministic and modest, avoiding surprise wallet costs.
    if (matched && safeTrip && s.passengerTrust >= 65 && !((passenger.roughBraking || 0) >= 1.4)) {
      passengerGratitudeTip = Math.min(200, Math.max(20, Math.floor(passenger.fare * 0.04)));
      fare += passengerGratitudeTip;
      s.score += passengerGratitudeTip;
      this.ui.toast(`Passenger gratitude tip · +₦${passengerGratitudeTip.toLocaleString()} · respectful, safe service`);
    }

    // Reward considerate driving and build a consecutive safe-trip chain.
    // The chain bonus is capped so it remains useful without overpowering fares.
    if (safeTrip) {
      s.safeTripStreak = Math.min(10, (s.safeTripStreak || 0) + 1);
      const baseSafeBonus = Math.max(25, Math.floor(fare * 0.12));
      const chainRate = Math.min(0.10, Math.max(0, s.safeTripStreak - 1) * 0.02);
      const chainBonus = Math.floor(fare * chainRate);
      const safeTripBonus = baseSafeBonus + chainBonus;
      fare += safeTripBonus;
      s.score += safeTripBonus;
      const chainText = s.safeTripStreak > 1
        ? ` · safe streak ${s.safeTripStreak} (+₦${chainBonus.toLocaleString()} chain)`
        : '';
      const trustTier = s.passengerTrust >= 80
        ? 'trusted driver'
        : s.passengerTrust >= 60
          ? 'good reputation'
          : 'building trust';
      this.ui.toast(`Safe trip · +₦${safeTripBonus.toLocaleString()} · trust ${s.passengerTrust}/100 (${trustTier})${chainText}`);
    } else {
      if ((s.safeTripStreak || 0) >= 2) {
        this.ui.toast(`Safe-trip streak ended at ${s.safeTripStreak} · passenger trust ${s.passengerTrust}/100`);
      } else {
        this.ui.toast(`Rough trip · passenger trust ${Math.round(s.passengerTrust)}/100 · drive more carefully`);
      }
      s.safeTripStreak = 0;
    }

    // Star rating, rating tip or cut, reputation, five-star streak and the day ledger (KanoRideEconomy.mjs).
    let econResult = null;
    let ratingText = '';
    if (this.econ) {
      try {
        const rideStart = passenger.tripStart || {};
        const since = (now, then) => Math.max(0, (Number(now) || 0) - (Number.isFinite(then) ? then : (Number(now) || 0)));
        const ride = passenger.kq || {};
        econResult = this.econ.settleDrop({
          fare,
          seed: s.drops,
          trip: {
            collisions: since(s.collisions, rideStart.collisions),
            nearMisses: since(s.nearMisses, rideStart.nearMisses),
            potholes: since(s.potholeHits, rideStart.potholeHits),
            harshBrakes: ride.harsh || 0,
            swerves: ride.swerves || 0,
            wearTaken: vehicleWearDuringTrip,
            km: since(s.distance, rideStart.distance),
            seconds: since(s.elapsed, rideStart.elapsed),
            matched,
          },
        });
        fare = Math.max(0, fare + econResult.change);
        ratingText = ` · ${'★'.repeat(econResult.stars)}${'☆'.repeat(5 - econResult.stars)}`;
      } catch (error) {
        console.warn('[Kano] Ride rating skipped.', error);
        econResult = null;
      }
    }

    s.passengers.shift();

    s.drops += 1;

    this.dailyAdd('drops', 1);
    this.dailyAdd('fares', fare);

    s.fares += fare;

    s.score += Math.floor(
      fare * (s.night ? 1.15 : 1),
    );

    s.combo = Math.min(
      20,
      s.combo + 1,
    );

    s.comboTimer = 5;

    s.heat = Math.max(
      0,
      s.heat - 2,
    );

    const masteryText = destinationMasteryBonus > 0
      ? ` · route mastery +₦${destinationMasteryBonus.toLocaleString()} (${s.streak} correct stops)`
      : '';
    const fuelEconomyText = fuelEconomyBonus > 0
      ? ` · fuel-smart +₦${fuelEconomyBonus.toLocaleString()}`
      : '';
    const trustedDriverText = trustedDriverBonus > 0
      ? ` · loyalty +₦${trustedDriverBonus.toLocaleString()}`
      : '';
    const marketServiceText = marketServiceBonus > 0
      ? ` · market service +₦${marketServiceBonus.toLocaleString()}`
      : '';
    const vehicleCareText = vehicleCareBonus > 0
      ? ` · keke care +₦${vehicleCareBonus.toLocaleString()}`
      : '';
    const gratitudeText = passengerGratitudeTip > 0
      ? ` · gratitude tip +₦${passengerGratitudeTip.toLocaleString()}`
      : '';
    this.ui.toast(
      `${passenger.name} dropped · +₦${fare.toLocaleString()}${masteryText}${fuelEconomyText}${trustedDriverText}${marketServiceText}${vehicleCareText}${gratitudeText}${ratingText}`,
    );

    this.missionAdd('drops', 1);
    this.missionAdd('fares', fare);

    if (matched) {
      this.missionAdd('matchedDrops', 1);
    }

    this.audio.pickup();

    if (econResult) {
      save.economy = this.econ.toJSON();
      persist();
      try {
        window.dispatchEvent(new CustomEvent('kano:ride-settled', {
          detail: { ...econResult, passenger: passenger.name, fare, dest: passenger.dest },
        }));
      } catch { /* the receipt card is cosmetic */ }
    }

    return true;
  }

  // ==========================================================
  // PROGRESSION
  // ==========================================================

  checkProgress(dt = 0) {
    const s = this.s;

    if (
      s.fuel < 18 &&
      s.toastCooldown <= 0
    ) {
      this.ui.toast(
        DIALECT[s.dialect].fuel,
      );

      s.toastCooldown = 4;
    }

    this.missionAdd('distance', s.distance);
    this.missionAdd('condition', s.condition);

    s.lifeActivityTimer = Math.max(
      0,
      (s.lifeActivityTimer || 0) - dt,
    );

    // A flat tyre brings a roadside vulcanizer within about 15 seconds, so the player is never stuck.
    if (s.flatTyre && this.mode !== 'timeAttack' && this.state === 'PLAY') {
      if (!s.event && s.eventCooldown <= 0) {
        s.vulcanizerTimer = (s.vulcanizerTimer ?? 14) - dt;
        if (s.vulcanizerTimer <= 0) {
          s.vulcanizerTimer = null;
          s.lastLifeActivity = 'vulcanizer';
          this.beginEvent('vulcanizer');
          if (s.event || this.state !== 'PLAY') return;
        }
      }
    } else if (!s.flatTyre) {
      s.vulcanizerTimer = null;
    }

    if (
      this.mode !== 'timeAttack' &&
      s.distance >= 0.12 &&
      s.lifeActivityTimer <= 0 &&
      !s.event &&
      s.eventCooldown <= 0
    ) {
      s.lifeActivityTimer = randomBetween(75, 115);

      const activities = [
        'schoolRun',
        'marketDelivery',
        'vulcanizer',
        'fuelQueueLife',
        'weddingLife',
        'waterSeller',
        ...(window.__kanoSeasonApplied === 'rainy' ? ['rainStorm', 'rainStorm', 'rainStorm'] : window.__kanoSeasonApplied === 'harmattan' ? [] : ['rainStorm']),
        'accidentAhead',
        'engineHot',
        'fuelScarcity',
        'girlfriendCall',
        'wifeBirth',
        'bereavement',
        'newFriend',
        'hireHelper',
        'roadsideBuy',
        ...(s.passengers && s.passengers.length ? ['fareHaggle'] : []),
        ...(() => { const f = s.family || save.lifestyle?.family; if (!f) return []; const v = Object.values(f); return [...(v.some((n) => n >= 4) ? ['familyBlessing'] : []), ...(v.some((n) => n <= -2) ? ['familyAngry', 'familyAngry'] : [])]; })(),
      ];

      const next = activities.filter(
        (name) => name !== s.lastLifeActivity,
      );

      const activity = choose(
        next.length ? next : activities,
      );

      s.lastLifeActivity = activity;

      this.beginEvent(activity);

      if (
        s.event ||
        this.state !== 'PLAY'
      ) {
        return;
      }
    }

    if (
      this.mode === 'career' &&
      !s.event &&
      this.state === 'PLAY'
    ) {
      s.karotaTimer -= dt;

      if (
        s.karotaTimer <= 0 &&
        s.eventCooldown <= 0
      ) {
        s.karotaTimer = randomBetween(90, 118);

        if (
          s.heat >= 15 ||
          Math.random() < 0.6
        ) {
          this.beginEvent('karota');
        }
      }
    }
  }

  // ==========================================================
  // DAY-CYCLE BREAK REQUESTS
  // ==========================================================

  offerBreak(type) {
    if (!['mealBreak', 'restBreak'].includes(type)) return false;
    // Keep the request queued if a dialogue is already active; it will be
    // offered at the next safe opportunity once the cycle is connected.
    this.pendingBreak = type;
    return true;
  }

  // ==========================================================
  // ENVIRONMENT EVENTS
  // ==========================================================

  updateEnvironment(dt) {
    const s = this.s;

    // A requested meal/rest stop waits until ordinary street events clear.
    // It is deliberately dormant without a dayCycle adapter.
    if (
      this.dayCycle &&
      this.pendingBreak &&
      this.state === 'PLAY' &&
      !s.event &&
      s.eventCooldown <= 0
    ) {
      const requestedBreak = this.pendingBreak;
      this.beginEvent(requestedBreak);
      if (s.event === requestedBreak) {
        this.pendingBreak = null;
        return;
      }
    }

    s.lifeEventTimer -= dt;

    if (
      s.lifeEventTimer > 0 ||
      this.mode === 'timeAttack'
    ) {
      return;
    }

    s.lifeEventTimer = randomBetween(72, 104);

    const events = [
      'market',
      'wedding',
      'harmattan',
      'badRoad',
      'muddy',
      'fuelQueue',
      'juma',
      'schoolGate',
      'mosqueJunction',
      'rainPuddles',
    ];

    const event = choose(events);

    s.environment = event;

    s.environmentDuration = randomBetween(18, 28);

    const messages = {
      market: 'Market day · roadside pickups are busier',
      wedding: 'Bikin aure · wedding convoy ahead!',
      harmattan: 'Harmattan haze · visibility reduced',
      badRoad: 'BAD ROAD! Potholes ahead',
      muddy: 'Muddy stretch · grip reduced',
      fuelQueue: 'Fuel scarcity · save your fuel',
      juma: 'Juma’a traffic · drive with patience',
      schoolGate: 'School run rush · children near the gate, ease off',
      mosqueJunction: 'Mosque junction is busy · give people room to cross',
      rainPuddles: 'Rain puddles and broken drains · slow down, watch the edge',
    };

    if (event === 'wedding') {
      for (let index = 0; index < 3; index += 1) {
        s.traffic.push({
          id: `${Date.now()}-wedding-${index}-${Math.random()}`,

          type: 'suv',
          lane: index,
          direction: 1,

          depth: 1.05 + index * 0.12,
          speedKmh: 12 + index * 2,

          color: '#303944',

          passed: false,
          speed: 1,
        });
      }
    }

    if (
      event === 'badRoad' ||
      event === 'rainPuddles'
    ) {
      const count =
        event === 'rainPuddles'
          ? 1
          : 2;

      for (let index = 0; index < count; index += 1) {
        const lane = Math.floor(
          randomBetween(0, 3),
        );

        s.zones.push({
          id: `${Date.now()}-pothole-${index}-${Math.random()}`,

          type: 'pothole',

          // Added by this event only: when it is passed or hit it goes away without a replacement stop.
          temporary: true,

          prop: index === 0
            ? 'dirtmound'
            : 'cone',

          lane,

          side: lane === 0 ? -1 : 1,

          roadside: false,

          depth: 1.1 + index * 0.4,

          dest: this.route.name,
          seats: 0,

          hub: false,
          label: '',

          warned: false,
          retryAt: 0,
        });
      }
    }

    this.ui.toast(messages[event]);
  }

  // ==========================================================
  // MISSION HELPERS
  // ==========================================================

  missionAdd(key, value) {
    if (
      !Number.isFinite(value) ||
      value <= 0
    ) {
      return;
    }

    this.updateMissions(key, value);
  }

  missionUpdate() {
    const s = this.s;

    if (s.combo > s.lastDailyCombo) {
      this.dailyAdd('combo', s.combo);

      s.lastDailyCombo = s.combo;
    }

    for (const mission of s.missions) {
      if (
        mission.done ||
        mission.terminal
      ) {
        continue;
      }

      let value = s[mission.key] ?? 0;

      if (mission.key === 'distance') {
        value = s.distance;
      }

      if (mission.key === 'combo') {
        value = s.combo;
      }

      if (mission.key === 'streak') {
        value = s.streak;
      }

      if (mission.key === 'noCollisionKm') {
        value = s.cleanDistance;
      }

      if (mission.key === 'safeSpeedSeconds') {
        value = s.safeSpeedSeconds;
      }

      if (mission.key === 'cleanKm') {
        value =
          s.distance >= 1 &&
          s.condition >= 80
            ? 1
            : 0;
      }

      this.updateOneMission(
        mission,
        value,
      );
    }
  }

  updateMissions(key, value) {
    for (const mission of this.s.missions) {
      if (
        mission.key !== key ||
        mission.done
      ) {
        continue;
      }

      const previous =
        this.s.missionProgress[mission.id] || 0;

      const progress =
        ADDITIVE_MISSION_KEYS.has(key)
          ? previous + value
          : Math.max(previous, value);

      this.s.missionProgress[mission.id] = progress;

      this.updateOneMission(
        mission,
        progress,
      );
    }
  }

  updateOneMission(mission, value) {
    this.s.missionProgress[mission.id] = Math.max(
      this.s.missionProgress[mission.id] || 0,
      value,
    );

    if (
      this.s.missionProgress[mission.id] < mission.target ||
      mission.done
    ) {
      return;
    }

    mission.done = true;

    this.s.score += mission.reward;

    this.ui.toast(
      `MISSION COMPLETE · +₦${mission.reward.toLocaleString()}`,
    );
  }

  // ==========================================================
  // EVENTS
  // ==========================================================

  beginEvent(type) {
    const s = this.s;

    if (
      s.event ||
      this.state !== 'PLAY' ||
      s.eventCooldown > 0
    ) {
      return;
    }

    s.event = type;

    s.gas = false;
    s.brake = false;

    s.speed = 0;
    s.signedSpeed = 0;

    s.reverse = false;

    s.eventCooldown = 6;

    const dialect =
      DIALECT[s.dialect] || DIALECT.hausa;

    const events = {
      fare: {
        kicker: 'FARE NEGOTIATION',
        title: 'Kai, kuɗin ya yi yawa!',
        copy: `${dialect.fare} The passenger offers less than your asking price.`,
        choices: [
          ['ACCEPT LOW', 'low'],
          ['HOLD FARE', 'hold'],
          ['SHOUT & DRIVE', 'shout'],
        ],
      },

      karota: {
        kicker: 'KAROTA CHECKPOINT',
        title: 'KAROTA checkpoint',
        copy: 'An tsaya! Officers are checking permits. Pay, talk, or try to run.',
        choices: [
          ['PAY ₦700', 'pay'],
          ['TALK', 'talk'],
          ['RUN', 'run'],
        ],
      },

      rich: {
        kicker: 'RICH MAN DRAMA',
        title: 'Kai! Luxury motor!',
        copy: `A luxury vehicle has been scratched. Plate: KNO ${Math.floor(randomBetween(100, 999))} XX. Settle the matter or escape.`,
        choices: [
          ['PAY ₦3,500', 'payRich'],
          ['ARGUE', 'argue'],
          ['ESCAPE', 'escape'],
        ],
      },

      robber: {
        kicker: 'STREET DRAMA',
        title: 'Robber keke!',
        copy: 'A robber blocks your way and demands cash. Respond and continue the run.',
        choices: [
          ['GIVE ₦500', 'robPay'],
          ['HORN & ESCAPE', 'robRun'],
        ],
      },

      familyBlessing: {
        kicker: '📞 PHONE CALL · THE PEOPLE YOU SUPPORT',
        title: 'They are calling to thank you and pray for your work.',
        copy: 'Because you have looked after the people who depend on you, they remember you in their prayers.',
        choices: [
          ['SAY AMEEN, THANK YOU', 'blessThanks'],
        ],
      },

      familyAngry: {
        kicker: '📞 PHONE CALL · TROUBLE AT HOME',
        title: 'They are upset: “You have forgotten us!”',
        copy: 'You have not been supporting the people who depend on you. Send something small and apologise, or let it go.',
        choices: [
          ['APOLOGISE · SEND ₦1,000', 'angryApologise'],
          ['LET IT GO', 'angryIgnore'],
        ],
      },

      girlfriendCall: {
        kicker: '📞 PHONE CALL · YOUR GIRLFRIEND',
        title: '“Baby, please, it is urgent. I need ₦5,000 today.”',
        copy: 'She says she needs it for rent and will explain later. You can send what you have, send less, or let the call ring.',
        choices: [
          ['SEND ₦5,000', 'callSend5000'],
          ['SEND ₦2,000', 'callSend2000'],
          ['IGNORE THE CALL', 'callIgnore'],
        ],
      },

      wifeBirth: {
        kicker: '📞 PHONE CALL · FAMILY',
        title: 'Your wife has delivered safely. Congratulations, baby is here!',
        copy: 'The family is celebrating at the hospital. The hospital bill and the naming ceremony need money. Send what you can.',
        choices: [
          ['SEND ₦10,000', 'birthSend10000'],
          ['SEND ₦4,000', 'birthSend4000'],
          ['PROMISE TO COME LATER', 'birthLater'],
        ],
      },

      bereavement: {
        kicker: '📞 PHONE CALL · FAMILY',
        title: 'Sad news: your uncle has passed away. Innalillahi wa inna ilaihi raji’un.',
        copy: 'The family is gathering for the burial. Relatives are contributing for the funeral and for those who travelled.',
        choices: [
          ['CONTRIBUTE ₦6,000', 'deathSend6000'],
          ['CONTRIBUTE ₦2,000', 'deathSend2000'],
          ['PRAY AND CALL BACK', 'deathLater'],
        ],
      },

      newFriend: {
        kicker: 'NEW FRIEND',
        title: 'A fellow driver at the park wants to be your friend.',
        copy: 'He offers to tell you where the best fares are this week. Buy him tea and kola to start the friendship.',
        choices: [
          ['BUY HIM TEA · ₦500', 'friendTea'],
          ['JUST GREET HIM', 'friendGreet'],
        ],
      },

      hireHelper: {
        kicker: 'HIRE A HELPER',
        title: 'A young man offers to be your conductor for the day.',
        copy: 'He will call passengers and watch the keke at stops. He wants ₦1,500 for the day.',
        choices: [
          ['HIRE HIM · ₦1,500', 'hireYes'],
          ['NO, THANKS', 'skipLife'],
        ],
      },

      roadsideBuy: {
        kicker: 'ROADSIDE TRADER',
        title: 'A trader offers you a cold drink and a hand fan.',
        copy: 'It will cool you down and help you stay awake on the road. ₦700 for both.',
        choices: [
          ['BUY · ₦700', 'buyCool'],
          ['NO, THANKS', 'skipLife'],
        ],
      },

      engineHot: {
        kicker: 'ENGINE TROUBLE',
        title: 'The engine is running hot.',
        copy: 'The keke is smelling of hot oil and the engine is losing power. Pull over and let it cool, or keep going and risk damage.',
        choices: [
          ['PULL OVER & COOL', 'engineCool'],
          ['KEEP GOING', 'engineRisk'],
        ],
      },

      fuelScarcity: {
        kicker: 'FUEL SCARCITY',
        title: 'Fuel is scarce today.',
        copy: 'Queues are forming at the stations and the price has gone up. Buy a little from the roadside sellers now, or keep going.',
        choices: [
          ['BUY FUEL · ₦400', 'scarceBuy'],
          ['KEEP GOING', 'skipLife'],
        ],
      },

      rainStorm: {
        kicker: 'RAINY SEASON',
        title: 'Heavy rain is flooding the road ahead.',
        copy: 'Water is rising at the edge of the tarmac and the road is slippery. Slow down, or push on and risk a skid.',
        choices: [
          ['SLOW DOWN', 'rainSlow'],
          ['PUSH ON', 'rainPush'],
        ],
      },

      accidentAhead: {
        kicker: 'ROAD ACCIDENT',
        title: 'There is an accident ahead.',
        copy: 'Two vehicles have collided and people are standing in the road. You can stop and help, or drive carefully around.',
        choices: [
          ['STOP AND HELP', 'accidentHelp'],
          ['DRIVE AROUND', 'accidentPass'],
        ],
      },

      fareHaggle: {
        kicker: 'PASSENGER BARGAIN',
        title: 'Your passenger wants a cheaper fare.',
        copy: 'Kai, driver, too much! The passenger says the price is high and offers less. Take the lower fare or hold your price.',
        choices: [
          ['ACCEPT LESS · -20%', 'haggleAccept'],
          ['HOLD YOUR PRICE', 'haggleHold'],
        ],
      },

      schoolRun: {
        kicker: 'SCHOOL GATE · MORNING RUSH',
        title: 'A parent needs a school run.',
        copy: 'A parent and two children are trying to reach school before the gate gets busy. This is a real fare, not a compulsory mission.',
        choices: [
          ['TAKE SCHOOL RUN', 'takeSchoolRun'],
          ['PASS THIS TIME', 'skipLife'],
        ],
      },

      marketDelivery: {
        kicker: 'MARKET ERRAND',
        title: 'Malam needs help with a market load.',
        copy: 'A trader at the roadside wants a short trip to Kurmi Market with a small load. It uses one seat and pays a better fare.',
        choices: [
          ['TAKE THE LOAD', 'takeMarketLoad'],
          ['PASS THIS TIME', 'skipLife'],
        ],
      },

      vulcanizer: {
        kicker: 'ROADSIDE VULCANIZER',
        title: 'Tyre man has a free bay.',
        copy: 'A vulcanizer beside the road can check the tyres before they get worse. Repairing costs in-game earnings; continuing is allowed.',
        choices: [
          ['REPAIR · ₦200', 'repairTyres'],
          ['KEEP DRIVING', 'skipLife'],
        ],
      },

      fuelQueueLife: {
        kicker: 'PETROL STATION QUEUE',
        title: 'The fuel queue is moving slowly.',
        copy: 'A nearby filling station has a short queue. Buy a little fuel now or keep your place in traffic and move on.',
        choices: [
          ['BUY FUEL · ₦250', 'buyFuel'],
          ['SKIP QUEUE', 'skipLife'],
        ],
      },

      weddingLife: {
        kicker: 'BIKIN AURE · WEDDING CONVOY',
        title: 'A wedding convoy is turning ahead.',
        copy: 'Decorated cars and family members are moving through the junction. Give them room or pass carefully.',
        choices: [
          ['YIELD RESPECTFULLY', 'yieldWedding'],
          ['PASS CAREFULLY', 'passWedding'],
          ['KEEP MOVING', 'skipLife'],
        ],
      },

      waterSeller: {
        kicker: 'ROADSIDE KIOSK',
        title: 'Pure water and phone top-up.',
        copy: 'A roadside seller has cold sachet water and phone credit. A short stop can improve the next customer interaction.',
        choices: [
          ['WATER + TOP-UP · ₦100', 'buyWater'],
          ['SKIP', 'skipLife'],
        ],
      },

      goatCrossing: {
        kicker: 'OUTSKIRTS · ANIMAL CROSSING',
        title: 'Goats are crossing near the shoulder.',
        copy: 'A small herd is moving across the road near the outskirts. Slow down for a moment or sound the horn and pass cautiously.',
        choices: [
          ['SLOW DOWN', 'slowForGoats'],
          ['HORN CAREFULLY', 'hornForGoats'],
          ['CONTINUE CAREFULLY', 'skipLife'],
        ],
      },

      mealBreak: {
        kicker: 'ROADSIDE FOOD STOP',
        title: 'Take a short food break?',
        copy: 'Choose a local meal to restore hunger. The cost comes from the current run earnings.',
        choices: [
          ['SUYA · ₦350', 'eatSuya'],
          ['KOSAI · ₦150', 'eatKosai'],
          ['FURA DA NONO · ₦200', 'drinkFura'],
          ['KEEP DRIVING', 'skipBreak'],
        ],
      },

      restBreak: {
        kicker: 'DRIVER REST STOP',
        title: 'Rest before the next trip?',
        copy: 'Tea costs money; sitting in the shade is free. Rest reduces fatigue and advances the day clock.',
        choices: [
          ['TEA & REST · ₦150', 'restTea'],
          ['REST IN SHADE · FREE', 'restShade'],
          ['KEEP DRIVING', 'skipBreak'],
        ],
      },
    };

    const event = events[type];

    if (!event) {
      s.event = null;
      this.state = 'PLAY';

      return;
    }

    this.state = 'EVENT';

    this.ui.event(
      event.kicker,
      event.title,
      event.copy,
      event.choices.map(([label, action]) => ({
        label,
        action,
      })),
    );
  }

  // A visible stop: the keke stands still while the driver eats or rests, then driving resumes.
  startRestBreak(text, ms = 3600) {
    try {
      const s = this.s;
      s.speed = 0;
      this.state = 'RESTING';
      if (typeof document === 'undefined') { this.state = 'PLAY'; return; }
      const el = document.createElement('div');
      el.style.cssText = 'position:fixed;left:0;right:0;top:0;bottom:0;z-index:2000;display:flex;align-items:center;justify-content:center;background:rgba(8,12,20,.55);color:#fff;font:700 20px system-ui,sans-serif;text-align:center;padding:24px;pointer-events:auto;transition:opacity .4s';
      el.style.whiteSpace = 'pre-line'; el.textContent = text;
      document.body.appendChild(el);
      setTimeout(() => {
        el.style.opacity = '0';
        setTimeout(() => el.remove(), 450);
        if (this.state === 'RESTING') { this.state = 'PLAY'; this.s.speed = 0; }
      }, ms);
    } catch { this.state = 'PLAY'; }
  }

  resolveEvent(action) {
    const s = this.s;
    const type = s.event;

    if (
      !type ||
      this.state !== 'EVENT'
    ) {
      return;
    }

    s.event = null;
    this.state = 'PLAY';

    if (type === 'mealBreak') {
      const mealOptions = {
        eatSuya: { cost: 350, relief: 50, label: 'Suya' },
        eatKosai: { cost: 150, relief: 30, label: 'Kosai' },
        drinkFura: { cost: 200, relief: 20, label: 'Fura da nono' },
      };
      const meal = mealOptions[action];
      if (meal) {
        if (s.score < meal.cost) {
          this.ui.toast(`Not enough run earnings for ${meal.label.toLowerCase()}`);
        } else {
          s.score -= meal.cost;
          try { this.dayCycle?.eat?.(meal.relief); } catch { /* keep gameplay usable if an optional adapter fails */ }
          this.ui.toast(`${meal.label} stop · -₦${meal.cost}`);
          this.startRestBreak(`🍽 ${meal.label} break…\nThe keke is parked. You eat before the next trip.`, 3200);
        }
      }
    } else if (type === 'restBreak') {
      if (action === 'restTea') {
        if (s.score < 150) {
          this.ui.toast('Not enough run earnings for tea');
        } else {
          s.score -= 150;
          try { this.dayCycle?.rest?.(25); } catch { /* optional adapter */ }
          this.ui.toast('Tea break · -₦150 · fatigue reduced');
          this.startRestBreak('☕ Tea break…\nThe keke is parked. You rest a while.');
        }
      } else if (action === 'restShade') {
        try { this.dayCycle?.rest?.(50); } catch { /* optional adapter */ }
        this.ui.toast('Rested in the shade · free stop');
        this.startRestBreak('🌳 Resting in the shade…\nThe keke is parked. You close your eyes for a while.', 4200);
      }
    } else if (type === 'fare') {
      if (action === 'low') {
        const passenger = s.passengers[0];

        if (passenger) {
          passenger.fare = Math.floor(
            passenger.fare * 0.65,
          );
        }

        this.ui.toast(
          'An karɓa · fare reduced',
        );
      } else if (action === 'hold') {
        s.heat += 3;

        this.ui.toast(
          'Passenger agreed to your fare',
        );
      } else {
        s.heat +=
          this.driver.flags?.lowScandal
            ? 5
            : 14;

        s.condition = Math.max(
          0,
          s.condition - 4,
        );

        this.ui.toast(
          DIALECT[s.dialect].argue,
        );
      }
    } else if (type === 'karota') {
      if (action === 'pay') {
        s.score = Math.max(
          0,
          s.score - 700,
        );

        s.heat = Math.max(
          0,
          s.heat - 15,
        );

        this.ui.toast(
          'KAROTA checkpoint settled',
        );
      } else if (action === 'talk') {
        if (
          Math.random() <
          (
            this.driver.flags?.careful
              ? 0.82
              : 0.68
          )
        ) {
          s.heat = Math.max(
            0,
            s.heat - 10,
          );

          this.ui.toast(
            'An fahimta · proceed',
          );
        } else {
          s.score = Math.max(
            0,
            s.score - 250,
          );

          s.heat += 8;

          this.ui.toast(
            'Talk failed · small fine',
          );
        }
      } else {
        s.heat = Math.min(
          100,
          s.heat + 32,
        );

        s.condition = Math.max(
          0,
          s.condition - 8,
        );

        s.speed = Math.max(
          s.speed,
          65,
        );

        this.ui.toast(
          'Escaped KAROTA · wanted heat rising',
        );
      }

      s.checkpoints += 1;

      this.missionAdd('checkpoints', 1);
      this.dailyAdd('checkpoints', 1);
    } else if (type === 'rich') {
      if (action === 'payRich') {
        s.score = Math.max(
          0,
          s.score - 3500,
        );

        s.heat = Math.max(
          0,
          s.heat - 8,
        );
      } else if (action === 'argue') {
        if (Math.random() < 0.45) {
          s.score = Math.max(
            0,
            s.score - 900,
          );

          this.ui.toast(
            DIALECT[s.dialect].argue,
          );
        } else {
          s.score = Math.max(
            0,
            s.score - 2500,
          );

          s.heat += 15;
        }
      } else {
        s.heat = Math.min(
          100,
          s.heat + 35,
        );

        s.condition = Math.max(
          0,
          s.condition - 12,
        );

        s.speed = Math.max(
          s.speed,
          70,
        );
      }
    } else if (type === 'robber') {
      if (action === 'robPay') {
        s.score = Math.max(
          0,
          s.score - 500,
        );
      } else {
        s.heat = Math.min(
          100,
          s.heat + 7,
        );

        s.speed = Math.max(
          s.speed,
          40,
        );
      }
    } else if (type === 'girlfriendCall' || type === 'wifeBirth' || type === 'bereavement') {
      const sums = { callSend5000: 5000, callSend2000: 2000, birthSend10000: 10000, birthSend4000: 4000, deathSend6000: 6000, deathSend2000: 2000 };
      const amount = sums[action] || 0;
      s.family = s.family || save.lifestyle?.family || { girlfriend: 0, home: 0, kin: 0 };
      const bucket = type === 'girlfriendCall' ? 'girlfriend' : type === 'wifeBirth' ? 'home' : 'kin';
      if (amount > 0) {
        if (s.score >= amount) {
          s.score -= amount;
          s.family[bucket] += amount >= 4000 ? 2 : 1;
          s.fatigue = Math.max(0, (s.fatigue || 0) - 2);
          this.ui.toast(type === 'girlfriendCall'
            ? `You sent ₦${amount.toLocaleString()} · she says thank you, baby`
            : type === 'wifeBirth'
              ? `You sent ₦${amount.toLocaleString()} · the family prays for the baby`
              : `You contributed ₦${amount.toLocaleString()} · the family is grateful`);
        } else if (s.score > 0) {
          const part = Math.floor(s.score / 100) * 100;
          s.score -= part;
          this.ui.toast(`You only had ₦${part.toLocaleString()} to send. They understood.`);
        } else {
          this.ui.toast('You had no money to send. Work some fares first.');
        }
      } else {
        s.family[bucket] -= 1;
        this.ui.toast(type === 'girlfriendCall' ? 'She is upset you did not pick up' : type === 'wifeBirth' ? 'They will wait for you at home' : 'You will call the family back after prayers');
      }
      this.rememberPeople();
    } else if (type === 'familyBlessing') {
      s.family = s.family || save.lifestyle?.family || { girlfriend: 0, home: 0, kin: 0 };
      if (action === 'blessThanks') {
        if (s.family.girlfriend >= 4) { s.score += 1500; this.ui.toast('She sent ₦1,500 back for your fuel · thank you, baby'); }
        else { s.farePerk = { until: performance.now() + 6 * 60 * 1000, bonus: 0.08 }; s.fatigue = Math.max(0, (s.fatigue || 0) - 6); this.ui.toast('The family prayed for you · fares +8% and you feel lighter'); }
      }
      this.rememberPeople();
    } else if (type === 'familyAngry') {
      s.family = s.family || save.lifestyle?.family || { girlfriend: 0, home: 0, kin: 0 };
      const low = Object.keys(s.family).find((k) => s.family[k] <= -2) || 'home';
      if (action === 'angryApologise' && s.score >= 1000) {
        s.score -= 1000; s.family[low] += 2; this.ui.toast('You sent ₦1,000 and apologised · things are calmer');
      } else {
        s.family[low] -= 1; s.fatigue = Math.min(100, (s.fatigue || 0) + 5); this.ui.toast('The quarrel weighs on you · you feel more tired');
      }
      this.rememberPeople();
    } else if (type === 'newFriend') {
      s.friends = (s.friends || save.lifestyle?.friends || 0) + 1;
      this.rememberPeople();
      if (action === 'friendTea' && s.score >= 500) {
        s.score -= 500;
        s.farePerk = { until: performance.now() + 5 * 60 * 1000, bonus: 0.1 };
        this.ui.toast('New friend made · he shared a tip: fares +10% for a while');
      } else {
        this.ui.toast('You greeted him. A friendship begins.');
      }
    } else if (type === 'hireHelper') {
      if (s.score >= 1500) {
        s.score -= 1500;
        s.farePerk = { until: performance.now() + 8 * 60 * 1000, bonus: 0.12 };
        this.ui.toast('Helper hired · he calls passengers for you: fares +12%');
      } else {
        this.ui.toast('You could not afford a helper today');
      }
    } else if (type === 'roadsideBuy') {
      if (s.score >= 700) {
        s.score -= 700;
        s.fatigue = Math.max(0, (s.fatigue || 0) - 12);
        this.ui.toast('Cold drink and fan · you feel fresh again');
      } else {
        this.ui.toast('Not enough cash');
      }
    } else if (type === 'engineHot') {
      if (action === 'engineCool') {
        s.speed = Math.min(s.speed, 2);
        s.fatigue = Math.max(0, (s.fatigue || 0) - 4);
        this.ui.toast('You let the engine cool · back on the road soon');
      } else if (Math.random() < 0.6) {
        s.condition = Math.max(0, s.condition - 10);
        s.speed = Math.min(s.speed, 12);
        this.ui.toast('The engine took damage · keke condition -10');
      } else {
        this.ui.toast('The engine held · you got lucky');
      }
    } else if (type === 'fuelScarcity') {
      if (action === 'scarceBuy') {
        if (s.score >= 400) {
          s.score -= 400;
          s.fuel = Math.min(100, s.fuel + 28);
          this.ui.toast('Bought roadside fuel · +28% fuel');
        } else {
          this.ui.toast('Not enough cash for fuel');
        }
      }
    } else if (type === 'rainStorm') {
      this.showRain(22);
      if (action === 'rainSlow') {
        s.speed = Math.min(s.speed, 14);
        this.ui.toast('Good call · you slowed down through the water');
      } else if (Math.random() < 0.5) {
        s.condition = Math.max(0, s.condition - 8);
        s.speed = Math.min(s.speed, 10);
        this.ui.toast('You skidded in the water · keke condition -8');
      } else {
        this.ui.toast('You got through the flood · lucky this time');
      }
    } else if (type === 'accidentAhead') {
      if (action === 'accidentHelp') {
        s.speed = Math.min(s.speed, 3);
        const reward = 300;
        s.score += reward;
        this.ui.toast(`You helped at the accident · people thanked you · +₦${reward}`);
      } else {
        s.heat = Math.min(100, s.heat + 4);
        s.speed = Math.min(s.speed, 18);
        this.ui.toast('You drove around the accident');
      }
    } else if (type === 'fareHaggle') {
      const rider = s.passengers[0];
      if (rider) {
        if (action === 'haggleAccept') {
          rider.fare = Math.max(50, Math.floor(rider.fare * 0.8));
          this.ui.toast(`Fare lowered to ₦${rider.fare.toLocaleString()}`);
        } else if (Math.random() < 0.5) {
          rider.fare = Math.floor(rider.fare * 1.1);
          this.ui.toast('The passenger agreed · small tip added');
        } else {
          s.passengers.shift();
          this.ui.toast('The passenger got down and walked away');
        }
      }
    } else if (type === 'schoolRun') {
      if (action === 'takeSchoolRun') {
        const occupied = s.passengers.reduce(
          (total, passenger) =>
            total + passenger.seats,
          0,
        );

        if (occupied + 2 <= s.capacity) {
          const fare = Math.floor(
            this.route.baseFare * 1.65,
          );

          s.passengers.push({
            name: 'School run · parent and children',

            dest: choose([
              'BUK Gate',
              'Aminu Kano Teaching Hospital',
              'Tarauni',
            ]),

            seats: 2,
            fare,

            class: 'school run',

            female: Math.random() < 0.5,
            special: false,
            group: true,
          });

          s.boards += 1;

          this.dailyAdd('boards', 1);
          this.missionAdd('boards', 1);

          this.ui.toast(
            `School run accepted · 2 seats · +₦${fare.toLocaleString()} on arrival`,
          );
        } else {
          this.ui.toast(
            'Keke is full · the school run can wait for another driver',
          );
        }
      }
    } else if (type === 'marketDelivery') {
      if (action === 'takeMarketLoad') {
        const occupied = s.passengers.reduce(
          (total, passenger) =>
            total + passenger.seats,
          0,
        );

        if (occupied + 1 <= s.capacity) {
          const fare = Math.floor(
            this.route.baseFare * 1.85,
          );

          s.passengers.push({
            name: 'Malam Kabiru’s market load',

            dest: 'Kurmi Market',

            seats: 1,
            fare,

            class: 'market delivery',

            female: false,
            special: false,
            cargo: true,
          });

          s.boards += 1;

          this.dailyAdd('boards', 1);
          this.missionAdd('boards', 1);

          this.ui.toast(
            `Market load accepted · destination Kurmi Market · +₦${fare.toLocaleString()} on delivery`,
          );
        } else {
          this.ui.toast(
            'No space for the market load · pass the job',
          );
        }
      }
    } else if (type === 'vulcanizer') {
      if (action === 'repairTyres') {
        // A puncture can always be fixed: you pay up to 200, or whatever you have.
        const repairCost = s.flatTyre ? Math.min(200, Math.max(0, s.score)) : 200;
        if (s.score >= repairCost) {
          s.score -= repairCost;

          s.tyres = Math.min(
            100,
            s.tyres + 24,
          );

          if (s.flatTyre) {
            s.flatTyre = false;
            this.ui?.toast?.('Puncture fixed. Back on the road.');
          }

          s.condition = Math.min(
            100,
            s.condition + 5,
          );

          s.speed = Math.min(
            s.speed,
            8,
          );

          this.ui.toast(
            'Vulcanizer checked the tyres · back on the road',
          );
        } else {
          this.ui.toast(
            'Not enough run earnings for the repair · keep driving carefully',
          );
        }
      }
    } else if (type === 'fuelQueueLife') {
      if (action === 'buyFuel') {
        if (s.score >= 250) {
          s.score -= 250;

          s.fuel = Math.min(
            100,
            s.fuel + 28,
          );

          this.ui.toast(
            'Fuel topped up · filling station queue cleared',
          );
        } else {
          this.ui.toast(
            'Not enough run earnings for the fuel top-up',
          );
        }
      }
    } else if (type === 'weddingLife') {
      if (action === 'yieldWedding') {
        s.score += 45;

        s.speed = Math.min(
          s.speed,
          7,
        );

        this.ui.toast(
          'Barka da aure · you gave the convoy room',
        );
      } else if (action === 'passWedding') {
        if (Math.random() < 0.8) {
          this.ui.toast(
            'Passed the convoy carefully',
          );
        } else {
          s.condition = Math.max(
            0,
            s.condition - 2,
          );

          s.score = Math.max(
            0,
            s.score - 80,
          );

          this.ui.toast(
            'Mirror scrape · slow down near the convoy',
          );
        }
      }
    } else if (type === 'waterSeller') {
      if (action === 'buyWater') {
        if (s.score >= 100) {
          s.score -= 100;

          s.morale = Math.min(
            100,
            (s.morale ?? 75) + 15,
          );

          s.fareMood = Math.min(
            1.12,
            (s.fareMood ?? 1) + 0.02,
          );

          this.ui.toast(
            'Water and phone top-up bought · morale lifted',
          );
        } else {
          this.ui.toast(
            'Keep your cash for fuel and repairs',
          );
        }
      }
    } else if (type === 'goatCrossing') {
      if (action === 'slowForGoats') {
        s.speed = Math.min(
          s.speed,
          6,
        );

        s.score += 25;

        this.ui.toast(
          'The goats crossed safely · careful driving bonus',
        );
      } else if (action === 'hornForGoats') {
        s.speed = Math.min(
          s.speed,
          12,
        );

        this.audio.horn();

        this.ui.toast(
          'Horn sounded · goats moved to the shoulder',
        );
      }
    }

    if (type === 'rich') {
      s.richDramas += 1;

      this.missionAdd('richDramas', 1);
      this.dailyAdd('richDramas', 1);
    }

    // Events stop the keke and return the player to forward gear.
    // Preserve any speed deliberately set by the event result.
    s.reverse = false;

    this.syncSignedSpeed();

    s.invuln = 2;

    this.ui.hideEvent();

    this.ui.update(
      s,
      this.route,
      this.driver,
    );
  }

  // ==========================================================
  // RUN ENDING
  // ==========================================================

  endRun(reason) {
    this.finishOrContinue(reason, true);
  }

  finishRun(reason) {
    this.finishOrContinue(reason, false);
  }

  finishOrContinue(reason, allowContinue) {
    const s = this.s;

    if (s.runEnded) return;

    s.runEnded = true;

    s.gas = false;
    s.brake = false;

    s.speed = 0;
    s.signedSpeed = 0;

    s.reverse = false;

    this.state = 'OVER';

    this.audio.engine(0);

    const canContinue =
      allowContinue &&
      (
        s.lives > 0 ||
        save.money >= s.paidContinueCost
      );

    if (canContinue) {
      this.ui.gameOver({
        reason,
        earned: 0,
        run: s,
        best: save.highScore,
        standing: tribeStanding(),
        board: save.tribes[s.dialect] || [],
        soft: true,
      });

      return;
    }

    this.completeTerminalMissions();

    if (s.fuel >= 30) {
      this.dailyAdd('endFuel', 1);
    }

    if (s.condition >= 75) {
      this.dailyAdd('endCondition', 1);
    }

    if (
      s.distance >= 3 &&
      s.potholeHits < 8
    ) {
      this.dailyAdd('potholesClean', 1);
    }

    this.closeEconomyDay(this.currentWorldDay(), 'run-end');

    const earned = bankRun({
      score: s.score,
      fares: s.fares,
      distance: s.distance,
      seconds: s.elapsed,
      driver: this.driver.name,
      mode: this.mode,
      // set only when a sponsored route challenge was finished in this run
      challenge: (s.sponsored && window.kanoSponsored?.finish(this)) || '',
    });

    const board = submitTribe({
      score: s.score,
      distance: s.distance,
      driver: this.driver.name,
      mode: this.mode,
    }, s.dialect);

    save.tribeSubmits =
      (save.tribeSubmits || 0) + 1;

    for (const achievement of ACHIEVEMENTS) {
      const runRecord = {
        ...s,

        goldTimes: save.goldTimes || 0,
        tribeSubmits: save.tribeSubmits,
      };

      if (
        achievement.test(runRecord) &&
        unlockAchievement(achievement.id)
      ) {
        this.ui.toast(
          `Achievement unlocked: ${achievement.name}`,
        );
      }
    }

    persist();

    this.ui.gameOver({
      reason,
      earned,
      run: s,
      best: save.highScore,
      standing: tribeStanding(),
      board,
      soft: false,
    });
  }

  completeTerminalMissions() {
    for (const mission of this.s.missions) {
      if (
        !mission.terminal ||
        mission.done
      ) {
        continue;
      }

      let qualifies = false;

      if (mission.terminal === 'fuel') {
        qualifies =
          this.s.fuel >= mission.threshold;
      } else if (mission.terminal === 'condition') {
        qualifies =
          this.s.condition >= mission.threshold;
      } else if (mission.terminal === 'cleanPotholes') {
        qualifies =
          this.s.distance >= mission.distance &&
          this.s.potholeHits < mission.maxHits;
      }

      if (qualifies) {
        this.updateOneMission(
          mission,
          mission.target,
        );
      }
    }
  }

  // ==========================================================
  // CONTINUE RUN
  // ==========================================================

  continueRun(paid = false) {
    if (this.state !== 'OVER') return;

    const s = this.s;

    if (!paid && s.lives > 0) {
      s.lives -= 1;
    } else if (paid) {
      if (save.money < s.paidContinueCost) {
        this.ui.toast(
          'Not enough banked money for a continue',
        );

        return;
      }

      save.money -= s.paidContinueCost;

      s.paidContinueCost = Math.floor(
        s.paidContinueCost * 1.8,
      );

      s.continues += 1;

      persist();
    } else {
      this.ui.toast(
        'No life savers remain',
      );

      return;
    }

    s.runEnded = false;
    s.invuln = 4;

    s.condition = Math.max(
      35,
      s.condition,
    );

    s.engine = Math.max(
      35,
      s.engine,
    );

    s.tyres = Math.max(
      35,
      s.tyres,
    );

    s.fuel = Math.max(
      16,
      s.fuel,
    );

    s.speed = 0;
    s.signedSpeed = 0;

    s.reverse = false;

    s.gas = false;
    s.brake = false;
    s.event = null;

    this.state = 'PLAY';

    this.ui.hide('over-screen');
    this.ui.hideEvent();
    this.ui.startPlay();

    this.ui.toast(
      'Life saver used · 4 seconds invulnerable',
    );
  }
}