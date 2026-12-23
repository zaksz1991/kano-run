import { kanoLateBoundMethod } from './KanoLateBound.js';
import './KanoTextCapture.js';
import './KanoPixelRatioGovernor.js';
import './KanoCanvasResizeGuard.js';
import './KanoFuelBudgetChip.js';
import './KanoKekeStatusChip.js';
import './KanoDriveResume.js';
import './KanoDriverDayTimeline.js';
import './KanoKarotaCheckpoint.js';
import './KanoCngMarket.js';
import './KanoKanoPolitics.js';
import './KanoKanoSeason.js';
import './KanoSunkenRoadSection.js';
import './KanoTrafficSignals.js';
import './KanoBlueKerbs.js';
import './KanoReverseButtonFix.js';
import './KanoPlayerCleanup.js';
import './KanoTotalPlayers.js';
import './KanoMobileGlbTraffic.js';
import './KanoStartLayout.js';
// The title screen no longer has its own second 3D window: the game's own live street is the backdrop (see css/kano-title-screen.css).
import './KanoRoadFailsafe.js';
import './KanoMobilePedestrians.js';
import './KanoHudStack.js';
import './KanoKarotaChase.js';
import './KanoYellowKeke.js';
// The player's keke must pass validation the moment it arrives. This repair used to load only with the deferred life modules, i.e. after the keke was first applied, so a good napep GLB was rejected and the plain fallback keke stayed on screen.
import './KanoKnownKekeModelAcceptanceRepair.js';
import './KanoSinglePassGlass.js';
import './KanoElectricMenu.js';
import './KanoHarmattanHaze.js';
import './KanoRoadsideVendors.js';
import './KanoLandmarks.js';
import './KanoLivestock.js';
import './KanoStartPages.js';
import './KanoRadioHud.js';
import './KanoAutoPause.js';
import './KanoDeviceComfort.js';
import './KanoCrispText.js';
import './KanoLeftFrontage.js';
import './KanoRightFrontage.js';
import './KanoCentreLine.js';
import './KanoRoadMirror.js';
import './KanoRoadDetail.js';
import './KanoEngineCooling.js';
import './KanoMobileRoadlightGlb.js';
import './KanoKanoTrafficMix.js';
import './KanoSignClarity.js';
import './KanoGoSlow.js';
import './KanoBootSelfCheck.js';
import { Game } from './game.js';
import { UI } from './ui.js';
import { Controls } from './controls.js';
import { AudioManager } from './audio.js';
import { Renderer2D } from './renderer2d.js';
import { Renderer3D } from './renderer3d.js';
import { getMobileTier } from './KanoDeviceTier.js';
import { ModelManager } from './ModelManager.js';
/* phone-lazy */ // import { createModelAuditPanel } from './ModelAuditPanel.js';
import { save, persist } from './storage.js';
import { KanoProductionBridge } from './KanoProductionBridge.js';
import { KekeDynamics } from './KekeDynamics.js';
import { KanoVisualEffects } from './KanoVisualEffects.js';
/* phone-lazy */ // import { LiveUserCounter } from './LiveUserCounter.js';
import { KanoSceneUpgrade } from './KanoSceneUpgrade.js';
import {
  KanoTrafficDirector,
  KanoGLBAnimationManager,
} from './KanoAnimationTrafficUpgrade.js';
import { KanoPerformanceMonitor } from './KanoPerformanceMonitor.js';
import { KanoCinematicCamera } from './KanoCinematicCamera.js';
import { KanoAdaptiveQuality } from './KanoAdaptiveQuality.js';
import { KanoAtmosphere } from './KanoAtmosphere.js';
import { KanoInteractionReliability } from './KanoInteractionReliability.js';
/* phone-lazy */ // import { KanoWorkshopPanel } from './KanoWorkshopPanel.js';
/* phone-lazy */ // import { registerServiceWorker } from './registerServiceWorker.js';
import { KanoDayCycle } from './KanoDayCycle.js';
import { KanoDayHud } from './KanoDayHud.js';
import {
  canUse2D,
  createWebGLUnavailableError,
  isWebGLUnavailableError,
  shouldRebuild3DAfterFrameError,
} from './KanoRenderModePolicy.js';

import '../css/kano-responsive-upgrade.css';

// ============================================================
// KANO LIFE — APPLICATION ENTRY POINT
// File: js/main.js
//
// Responsibilities:
// - Game initialization and lifecycle
// - Canvas 2D / Three.js renderer selection
// - WebGL recovery and mobile performance fallback
// - Traffic, atmosphere, camera, animation, and visual effects
// - Workshop, repairs, vehicle condition, and roadside recovery UI
// - Safe disposal of renderer and page-owned resources
// ============================================================

const container = document.getElementById('game-container');

if (!container) {
  throw new Error(
    '[Kano Life] Required element #game-container was not found.',
  );
}

let canvas = document.getElementById('game-canvas');

if (!canvas) {
  throw new Error(
    '[Kano Life] Required element #game-canvas was not found.',
  );
}

const query = new URLSearchParams(window.location.search);
const force2d = query.has('force2d') && (query.has('debugModels') || query.has('browserAudit'));
const force3d = query.has('force3d');

// Enable the existing offline shell/model cache on HTTPS deployments.
// Local Playwright runs stay isolated unless explicitly opened with ?sw=1.
setTimeout(() => {
  import('./registerServiceWorker.js').then((m) => m.registerServiceWorker?.()).catch(() => {});
}, 4000);

// The keke race and the evening-life screens are only used once you are playing. They load after your keke has arrived
// (so they never compete with it on a slow link) and wait for the game themselves, so loading them late is harmless.
(function loadAfterKeke() {
  const start = () => {
    import('./KanoKekeRace.js').catch(() => {});
    import('./KanoEveningLife.js').catch(() => {});
    import('./KanoRideEconomyUi.js').catch(() => {});
    import('./KanoProgression.js').catch(() => {});
  };
  const check = () => {
    let ready = true;
    try {
      const state = typeof window.__kanoKekeState === 'function' ? window.__kanoKekeState() : null;
      ready = !state || state.done || performance.now() > 60000;
    } catch (_) { /* go ahead */ }
    if (ready) setTimeout(start, 1500); else setTimeout(check, 800);
  };
  setTimeout(check, 2500);
}());

// Developer diagnostics are opt-in.
const debugMode = query.has('debugModels');

if (debugMode) {
  container.classList.add('kano-debug-mode');
  document.body.classList.add('kano-debug-mode');
} else {
  container.classList.remove('kano-debug-mode');
  document.body.classList.remove('kano-debug-mode');
}

const mobile = window.matchMedia(
  '(max-width: 760px), (pointer: coarse)',
).matches;

const ui = new UI();
const audio = new AudioManager();

let renderer = null;
let productionBridge = null;
let sceneUpgrade = null;
let kekeDynamics = null;
let visualEffects = null;
let liveUserCounter = null;
let animationManager = null;
let trafficDirector = null;
let performanceMonitor = null;
let cinematicCamera = null;
let adaptiveQuality = null;
let atmosphere = null;
let interactionReliability = null;
let controls = null;
let game = null;
let workshopPanel = null;
let dayCycle = null;
let dayHud = null;
let shiftPending = false;

let renderMode = '2D';
let lastFrame = performance.now();
let runtimeFailureCount = 0;
let rendererGeneration = 0;

// This is a 3D game. A "2d" quality saved by an older build (or picked by accident) used to lock the phone into the flat Canvas 2D
// renderer for good, so the game looked 2D. It is reset to Auto here; only the ?force2d debug audit can still ask for 2D.
if (save?.settings && save.settings.quality === '2d' && !force2d) {
  save.settings.quality = 'auto';
  try { persist(); } catch { /* storage may be unavailable */ }
}
let userSelected2D = save?.settings?.quality === '2d' && !force3d;
let webglEverAvailable = false;
let webglUnavailableConfirmed = false;
let pageClosing = false;

// Renderer restoration uses bounded exponential backoff. It never changes to 2D.
let contextRecoveryTimer = 0;
let contextRebuilds = 0;
let rebuilding3D = false;
let rendererRetryTimer = 0;
let rendererRetryAttempt = 0;
let recoveryToastShown = false;

// Keep the existing morning-routine UI and the active renderer in sync.
window.addEventListener('kano:life-scene', (event) => {
  renderer?.setLifeScene?.(event.detail?.scene || 'road');
});

// ============================================================
// RENDERER STATUS
// ============================================================

// 4x MSAA is cheap on tile-based phone GPUs (Mali/Adreno) and removes the jagged edges.
// Opt out with ?msaa=0 (remembered) if a phone struggles.
function wantsMobileMsaa() {
  try {
    const q = new URLSearchParams(location.search).get('msaa');
    if (q === '0' || q === '1') localStorage.setItem('kano.life.msaa', q);
    return localStorage.getItem('kano.life.msaa') !== '0';
  } catch { return true; }
}

function setRenderBadge(text) {
  const badge = document.getElementById('render-badge');

  if (!badge) return;

  badge.textContent = text;
  badge.hidden = !debugMode;
}

function setRenderMode(mode) {
  renderMode = mode;
  window.__KANO_RENDER_MODE__ = mode;
}

// ============================================================
// DISPOSE CURRENT RENDERER
// Workshop panel is deliberately not disposed here. Renderer
// switches must not destroy the persistent workshop interface.
// ============================================================

function disposeRenderer() {
  // Atmosphere wraps the cinematic camera render wrapper.
  // Unwind atmosphere first, then restore the native render call.
  try {
    atmosphere?.dispose?.();
  } catch (error) {
    console.warn(
      '[Kano Life] atmosphere cleanup warning',
      error,
    );
  }

  atmosphere = null;

  try {
    cinematicCamera?.dispose?.();
  } catch (error) {
    console.warn(
      '[Kano Life] cinematic camera cleanup warning',
      error,
    );
  }

  cinematicCamera = null;

  try {
    adaptiveQuality?.dispose?.();
  } catch (error) {
    console.warn(
      '[Kano Life] adaptive quality cleanup warning',
      error,
    );
  }

  adaptiveQuality = null;

  // Stop animation mixers before removing model actors.
  try {
    animationManager?.dispose?.();
  } catch (error) {
    console.warn(
      '[Kano Life] GLB animation disposal warning',
      error,
    );
  }

  animationManager = null;

  // Dispose per-renderer visual effects.
  try {
    visualEffects?.dispose?.();
  } catch (error) {
    console.warn(
      '[Kano Life] visual effects disposal warning',
      error,
    );
  }

  visualEffects = null;

  // This bridge owns renderer-related overlays and world objects.
  try {
    productionBridge?.dispose?.();
  } catch (error) {
    console.warn(
      '[Kano Life] production bridge disposal warning',
      error,
    );
  }

  productionBridge = null;

  // Remove upgrade-owned meshes and restore Game hooks.
  try {
    sceneUpgrade?.dispose?.();
  } catch (error) {
    console.warn(
      '[Kano Life] scene upgrade disposal warning',
      error,
    );
  }

  sceneUpgrade = null;

  try {
    kekeDynamics?.dispose?.();
  } catch (error) {
    console.warn(
      '[Kano Life] Keke dynamics disposal warning',
      error,
    );
  }

  kekeDynamics = null;

  if (!renderer) return;

  try {
    renderer.dispose?.();
  } catch (error) {
    console.warn(
      '[Kano Life] renderer disposal warning',
      error,
    );
  }

  renderer = null;
}

// ============================================================
// CANVAS REPLACEMENT
// A WebGL canvas is never reused for Canvas 2D rendering.
// ============================================================

function freshCanvas() {
  const replacement = document.createElement('canvas');

  replacement.id = 'game-canvas';
  replacement.setAttribute(
    'aria-label',
    'Kano Run driving game',
  );

  replacement.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;' +
    'display:block;touch-action:pan-y';

  if (canvas?.isConnected) {
    canvas.replaceWith(replacement);
  } else {
    container.prepend(replacement);
  }

  canvas = replacement;

  return replacement;
}

// ============================================================
// CANVAS 2D FALLBACK
// ============================================================

function start2D(reason = '2D MODE · ROAD VISIBLE') {
  if (pageClosing) return false;

  const confirmedNoWebGL = webglUnavailableConfirmed && !webglEverAvailable;
  if (!canUse2D({
    force2d,
    userSelected2D,
    webglUnavailable: confirmedNoWebGL,
  })) {
    console.error(
      `[Kano Life] blocked unexpected Canvas 2D transition (${reason}); keeping the WebGL mode and retrying 3D.`,
    );
    schedule3DRetry(`blocked 2D transition: ${reason}`);
    return false;
  }

  // Invalidate asynchronous 3D initialization and asset callbacks.
  rendererGeneration += 1;

  // Reuse the current Canvas 2D renderer if already active.
  if (
    renderer instanceof Renderer2D &&
    renderMode === '2D'
  ) {
    try {
      renderer.resize?.();
    } catch (error) {
      console.warn(
        '[Kano Life] Canvas 2D resize warning',
        error,
      );
    }

    setRenderMode('2D');
    setRenderBadge(reason);

    return;
  }

  disposeRenderer();

  const newCanvas = freshCanvas();

  try {
    renderer = new Renderer2D(newCanvas);

    renderer.resize?.();

    visualEffects = new KanoVisualEffects({
      renderer,
      game,
      container,
      mobile,
    });

    setRenderMode('2D');
    setRenderBadge(reason);

    console.info(
      '[Kano Life] Canvas 2D fallback active',
    );
  } catch (error) {
    renderer = null;

    console.error(
      '[Kano Life] Canvas 2D renderer could not start',
      error,
    );

    setRenderBadge('RENDERER ERROR · RELOAD GAME');
    return false;
  }

  return true;
}

// ============================================================
// WEBGL CONTEXT RECOVERY — never downgrade after WebGL has worked.
// ============================================================
function schedule3DRetry(reason) {
  if (pageClosing || force2d || userSelected2D || rendererRetryTimer) return;

  const delay = Math.min(1000 * (2 ** Math.min(rendererRetryAttempt, 4)), 16000);
  rendererRetryAttempt += 1;
  setRenderBadge('3D MODE · RESTORING WEBGL');
  if (!recoveryToastShown) {
    ui.toast('3D graphics are recovering. Kano Run will retry 3D without switching to 2D.');
    recoveryToastShown = true;
  }

  rendererRetryTimer = window.setTimeout(() => {
    rendererRetryTimer = 0;
    if (pageClosing || force2d || userSelected2D) return;
    start3D()
      .then(() => {
        rendererRetryAttempt = 0;
        recoveryToastShown = false;
      })
      .catch((error) => handle3DStartFailure(error, reason));
  }, delay);
}

function handle3DStartFailure(error, reason = 'renderer startup') {
  if (pageClosing) return;

  if (isWebGLUnavailableError(error) && !webglEverAvailable) {
    webglUnavailableConfirmed = true;
    console.warn('[Kano Life] WebGL is genuinely unavailable; allowing the 2D accessibility fallback.', error);
    start2D('2D MODE · WEBGL UNAVAILABLE');
    return;
  }

  console.error(`[Kano Life] 3D ${reason} failed; keeping the 3D policy and retrying.`, error);
  schedule3DRetry(reason);
}

function rebuild3D(reason) {
  if (pageClosing || force2d || userSelected2D || rebuilding3D) return;
  rebuilding3D = true;
  console.warn('[Kano Life] rebuilding WebGL renderer:', reason);
  start3D()
    .then(() => {
      rendererRetryAttempt = 0;
      recoveryToastShown = false;
    })
    .catch((error) => handle3DStartFailure(error, `rebuild (${reason})`))
    .finally(() => { rebuilding3D = false; });
}

function attachWebGLRecovery(targetCanvas, generation) {
  targetCanvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    if (generation !== rendererGeneration || renderMode !== '3D') return;

    console.error('[Kano Life] WebGL context lost; attempting 3D restoration.');
    clearTimeout(contextRecoveryTimer);
    contextRecoveryTimer = window.setTimeout(() => {
      contextRecoveryTimer = 0;
      if (generation !== rendererGeneration || pageClosing) return;
      contextRebuilds += 1;
      rebuild3D(`context lost (attempt ${contextRebuilds})`);
      if (contextRebuilds >= 6) schedule3DRetry('context remains unstable');
    }, 1800);
  });

  targetCanvas.addEventListener('webglcontextrestored', () => {
    if (generation !== rendererGeneration || pageClosing || renderMode !== '3D') return;
    clearTimeout(contextRecoveryTimer);
    contextRecoveryTimer = window.setTimeout(() => {
      contextRecoveryTimer = 0;
      if (generation === rendererGeneration && renderMode === '3D' && !pageClosing) {
        rebuild3D('context restored');
      }
    }, 120);
  });
}

// ============================================================
// THREE.JS RENDERER
// ============================================================

async function start3D() {
  if (pageClosing) return;

  const generation = ++rendererGeneration;

  disposeRenderer();

  // Probe WebGL2 on the canvas that Three.js will actually render into.
  // WebGL1 is not enough for the installed Three.js release. Reusing one
  // context avoids a throwaway context consuming a mobile GPU context slot.
  const activeCanvas = freshCanvas();
  let gl = null;
  try {
    gl = activeCanvas.getContext('webgl2', {
      alpha: false,
      antialias: !mobile || wantsMobileMsaa(),
      depth: true,
      stencil: false,
      powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: false,
    });
  } catch {
    gl = null;
  }

  if (!gl) {
    if (webglEverAvailable) {
      const temporaryError = new Error(
        'WebGL context is temporarily unavailable after a prior successful WebGL probe.',
      );
      temporaryError.code = 'KANO_WEBGL_TEMPORARILY_UNAVAILABLE';
      throw temporaryError;
    }
    webglUnavailableConfirmed = true;
    throw createWebGLUnavailableError();
  }

  // One successful probe is sufficient evidence not to treat later loss as
  // permanent lack of WebGL support.
  webglEverAvailable = true;
  webglUnavailableConfirmed = false;

  // Do not force-lose a successful context before Three.js attaches to it.
  // On some phones the old probe + immediate re-creation caused 2D fallback.

  if (
    pageClosing ||
    generation !== rendererGeneration
  ) {
    return;
  }

  const models = new ModelManager({ mobile });
  attachWebGLRecovery(activeCanvas, generation);

  let webglRenderer;

  try {
    webglRenderer = new Renderer3D(
      activeCanvas,
      models,
      { mobile },
    );

    window.kanoRenderer = webglRenderer;
    renderer = webglRenderer;

    webglRenderer.resize?.();
  } catch (error) {
    if (generation === rendererGeneration) {
      renderer = null;
    }

    throw error;
  }

  if (
    pageClosing ||
    generation !== rendererGeneration
  ) {
    try {
      webglRenderer.dispose?.();
    } catch {
      // Renderer became stale during initialization.
    }

    return;
  }

  // Speed-dependent FOV, camera bank, and collision vibration.
  try {
    cinematicCamera = new KanoCinematicCamera({
      renderer: webglRenderer,
      game,
      mobile,
      enabled: !query.has('disableCameraFX'),
    });
  } catch (error) {
    cinematicCamera = null;

    console.warn(
      '[Kano Life] cinematic camera effects unavailable',
      error,
    );
  }

  // Adaptive resolution for mobile and mid-range hardware.
  try {
    adaptiveQuality = new KanoAdaptiveQuality({
      renderer: webglRenderer,
      mobile,
      enabled: !query.has('fixedQuality'),
    });
  } catch (error) {
    adaptiveQuality = null;

    console.warn(
      '[Kano Life] adaptive render quality unavailable',
      error,
    );
  }

  // Time-of-day lighting, rain, and harmattan dust.
  try {
    atmosphere = new KanoAtmosphere({
      renderer: webglRenderer,
      game,
      mobile,
      enabled: !query.has('disableAtmosphere'),
    });
  } catch (error) {
    atmosphere = null;

    console.warn(
      '[Kano Life] weather/day-night atmosphere unavailable',
      error,
    );
  }

  // GLB skeletal animation support.
  try {
    animationManager = new KanoGLBAnimationManager({
      renderer: webglRenderer,
      models,
      mobile,
      debug: debugMode || query.has('debugPerf'),
    });
  } catch (error) {
    animationManager = null;

    console.warn(
      '[Kano Life] GLB animation manager unavailable',
      error,
    );
  }

  // Kano markets, pedestrians, passenger movement, and life scenes.
  try {
    sceneUpgrade = new KanoSceneUpgrade({
      renderer: webglRenderer,
      game,
      mobile,
    });
  } catch (error) {
    sceneUpgrade = null;

    console.warn(
      '[Kano Life] market/crowd/scene animations unavailable',
      error,
    );
  }

  // Coins, exhaust smoke, and renderer-compatible visual effects.
  try {
    visualEffects = new KanoVisualEffects({
      renderer: webglRenderer,
      game,
      container,
      mobile,
    });
  } catch (error) {
    visualEffects = null;

    console.warn(
      '[Kano Life] smoke/coin effects unavailable',
      error,
    );
  }

  // Visual-only chassis and suspension effects.
  try {
    kekeDynamics = new KekeDynamics({
      renderer: webglRenderer,
      mobile,
    });
  } catch (error) {
    kekeDynamics = null;

    console.warn(
      '[Kano Life] optional Keke dynamics unavailable',
      error,
    );
  }

  setRenderMode('3D');
  setRenderBadge('3D MODE · WEBGL');
  webglUnavailableConfirmed = false;
  contextRebuilds = 0;
  rendererRetryAttempt = 0;
  recoveryToastShown = false;
  if (rendererRetryTimer) {
    clearTimeout(rendererRetryTimer);
    rendererRetryTimer = 0;
  }

  console.info('[Kano Life] WebGL renderer ready');

  // Optional narrative/profile/hawker features.
  try {
    productionBridge = new KanoProductionBridge({
      renderer: webglRenderer,
      game,
      uiRoot: container,
      mobile,
    });
  } catch (error) {
    productionBridge = null;

    console.warn(
      '[Kano Life] optional production systems unavailable',
      error,
    );
  }

  // On phones, load only the player's keke before the driving scene becomes
  // available. Traffic and passenger GLBs have procedural fallbacks and are
  // loaded one at a time while the game is not actively being played. This
  // prevents several large GLB parses and texture uploads from competing with
  // the first seconds of driving.
  const essentials = mobile
    ? ['keke']
    : [
        'keke',
        'car',
        'taxi',
        'suv',
        'motorcycle',
        'police',
        'karota',
        'ambulance',
        'truck',
        'bus',
        'passenger',
        'passengerWoman',
        'passengerMan',
        'passengerVIP',
        'security',
        'pedestrian',
        'pedestrianWoman',
        'hijabWomanA',
        'hijabWomanB',
        'hijabWomanC',
        'hausaMan',
        'hausaFlagger',
        'womanShaped',
        'building',
        'industrialBuilding',
        'flyover',
        'roadlight',
        'cone',
        'dirtmound',
        'bench',
        'busStop',
        'trafficLight',
        'stopSign',
        'marketStall',
      ];

  const essentialLoad = Promise.resolve()
    .then(() => models.preload(essentials))
    .then(() => {
      // Do not install assets into a replaced renderer.
      if (
        pageClosing ||
        generation !== rendererGeneration ||
        renderer !== webglRenderer ||
        renderMode !== '3D'
      ) {
        return;
      }

      const playerModel = models.getInstance('keke');

      if (playerModel) {
        webglRenderer.applyModel(
          'keke',
          playerModel,
        );
      } else {
        console.warn(
          '[ModelManager] keke GLB unavailable; ' +
          'keeping the procedural fallback visible',
        );
      }
    })
    .catch((error) => {
      console.warn(
        '[ModelManager] essential asset preload issue',
        error,
      );
    });

  // Load remaining assets in batches on mobile.
  const PEOPLE_FIRST = new Set(['passengerWoman', 'passengerMan', 'pedestrian', 'pedestrianWoman', 'hijabWomanA', 'hijabWomanB', 'hijabWomanC', 'hausaMan', 'hausaFlagger', 'womanShaped', 'building', 'industrialBuilding']);
  if (mobile) {
    const mobileAssetBatches = [
      // The street itself first: buildings and the tiny roadside GLBs are what the player sees most.
      [
        'building',
        'industrialBuilding',
        'bench',
        'trafficLight',
        'stopSign',
        'passengerWoman',
        'passengerMan',
        // People come before vehicles: on a phone the later batches only load when you stop, so people last meant white placeholders and no hijab women.
        'pedestrian',
        'pedestrianWoman',
        'hijabWomanA',
        'hijabWomanB',
        'hijabWomanC',
        'hausaMan',
        'hausaFlagger',
        'womanShaped',
      ],
      [
        'car',
        'taxi',
        'suv',
        'motorcycle',
        'police',
        'passenger',
      ],
      [
        'karota',
        'ambulance',
        'truck',
        'bus',
      ],
      [
        'passengerVIP',
        'security',
        'pedestrian',
        'pedestrianWoman',
        'hijabWomanA',
        'hijabWomanB',
        'hijabWomanC',
        'hausaMan',
        'hausaFlagger',
        'womanShaped',
        'cone',
        'dirtmound',
      ],
    ];

    // The street's own buildings (plus the tiny roadside props) load right after the keke, even if the shift has already started;
    // the rest of the queue below still waits for the player to stop driving.
    void essentialLoad
      .then(() => models.preload(['building', 'industrialBuilding', 'buildingFlatQ', 'buildingFlatA', 'buildingFlatD', 'buildingFlatR', 'trafficLight', 'stopSign', 'bench', 'cone']))
      .catch((error) => console.warn('[ModelManager] mobile building preload failed', error));

    void essentialLoad.then(async () => {
      const rendererIsCurrent = () =>
        !pageClosing &&
        generation === rendererGeneration &&
        renderer === webglRenderer &&
        renderMode === '3D';

      for (const keys of mobileAssetBatches) {
        for (const key of keys) {
          if (!rendererIsCurrent()) return;

          // GLB parsing and texture upload can monopolize a phone's main
          // thread. Re-check play state before EVERY asset rather than only
          // once per batch, so starting a shift stops the next model from
          // beginning to load. Any current load is allowed to finish safely.
          while (game?.state === 'PLAY') {
            if (PEOPLE_FIRST.has(key)) break; // people and buildings never wait for you to stop
            await new Promise((resolve) => window.setTimeout(resolve, 700));
            if (!rendererIsCurrent()) return;
          }

          try {
            await models.preload([key]);
          } catch (error) {
            console.warn(
              `[ModelManager] deferred mobile asset failed: ${key}`,
              error,
            );
          }

          if (!rendererIsCurrent()) return;
          // Yield between GLBs so the browser can paint and process input.
          await new Promise((resolve) => window.setTimeout(resolve, 40));
        }

        await new Promise((resolve) => {
          window.setTimeout(resolve, 180);
        });
      }
    });
  }
}

// ============================================================
// WORKSHOP PANEL CLEANUP
// ============================================================

function disposeWorkshopPanel() {
  try {
    workshopPanel?.dispose?.();
  } catch (error) {
    console.warn(
      '[Kano Life] workshop panel cleanup warning',
      error,
    );
  }

  workshopPanel = null;

  try {
    delete window.kanoWorkshopPanel;
  } catch {
    // The page may be closing.
  }
}

// ============================================================
// GAME BOOTSTRAP
// ============================================================

function boot() {
  // FPS/frame-time telemetry is hidden unless debugPerf is enabled.
  try {
    performanceMonitor = new KanoPerformanceMonitor({
      container,
      enabled: query.has('debugPerf'),
    });
  } catch (error) {
    performanceMonitor = null;

    console.warn(
      '[Kano Life] performance monitor unavailable',
      error,
    );
  }

  // Server-backed presence count (phone-lazy).
  try {
    liveUserCounter = null;
    setTimeout(() => {
      import('./LiveUserCounter.js')
        .then((m) => {
          try {
            liveUserCounter = new m.LiveUserCounter({ container });
            liveUserCounter.start?.();
          } catch (e) {
            console.warn('[phone-lazy] LiveUserCounter', e);
          }
        })
        .catch(() => {});
    }, 3500);
  } catch (error) {
    liveUserCounter = null;
    console.warn(
      '[Kano Life] live-user counter unavailable',
      error,
    );
  }

  // Developer-only model audit.
  if (debugMode) {
    try {
      setTimeout(() => {
        import('./ModelAuditPanel.js')
          .then((m) => m.createModelAuditPanel?.())
          .catch(() => {});
      }, 3000);
    } catch (error) {
      console.warn(
        '[Kano Life] model audit panel unavailable',
        error,
      );
    }
  }

  // Create the game before systems that depend on it.
  game = new Game(ui, audio, { mobile });
  window.kanoGame = game;

  ui.bind?.(game);

  // ----------------------------------------------------------
  // DAY CYCLE: clock, prayer periods, hunger and fatigue.
  // Owns no money or fuel. Warnings reuse the existing toast.
  // ----------------------------------------------------------

  try {
    dayHud = new KanoDayHud({ container });

    // The seasons turn with the world days shown on the HUD (a new season every 4 days):
    // dry heat, harmattan dust, cool, then the rains.
    if (!window.__kanoSeasonTimer) {
      window.__kanoSeasonTimer = setInterval(() => {
        try {
          if (!atmosphere?.settings || !game?.s || game.state !== 'PLAY') return;
          const day = Math.max(1, Math.floor(Number(game.s.__kanoScheduleCurrentDay ?? save?.lifestyle?.worldDayNumber ?? dayCycle?.state?.day) || 1));
          const seasons = ['hotDry', 'harmattan', 'cool', 'rainy'];
          const season = seasons[Math.floor((day - 1) / 4) % seasons.length];
          if (window.__kanoSeasonApplied === season) return;
          const first = window.__kanoSeasonApplied === undefined;
          window.__kanoSeasonApplied = season;
          atmosphere.settings.season = season;
          atmosphere.lastProfileKey = '';
          atmosphere.applyProfile?.(game.s);
          if (!first || season !== 'hotDry') {
            ui.toast?.({
              hotDry: 'Hot dry season · the sun is fierce',
              harmattan: 'Harmattan · dusty haze and cool mornings',
              cool: 'Cool season · pleasant days on the road',
              rainy: 'Rainy season · expect rain and wet roads',
            }[season]);
          }
        } catch { /* decorative only */ }
      }, 3000);
    }

    dayCycle = new KanoDayCycle({
      gameMinutesPerSecond: 1.1, // Match KanoPersistentDailySchedule's existing world clock.
      onTimeSkip: (minutes) => {
        const state = game?.s;
        const skip = Math.max(0, Number(minutes) || 0);
        if (!state || skip <= 0) return;

        // Advance the existing schedule's start offset; its accessor continues
        // to drive KanoAtmosphere, market timing, and the displayed world clock.
        if (Number.isFinite(Number(state.__kanoScheduleStartMinutes))) {
          state.__kanoScheduleStartMinutes += skip;
          state.gameClockMinutes = state.gameClockMinutes;
          state.night = state.night;
        } else {
          state.gameClockMinutes = ((Number(state.gameClockMinutes) || 0) + skip) % 1440;
          state.night = state.gameClockMinutes < 360 || state.gameClockMinutes >= 1140;
        }

        const currentMinutes = ((Number(state.gameClockMinutes) || 0) % 1440 + 1440) % 1440;
        const currentDay = Math.max(1, Math.floor(Number(state.__kanoScheduleCurrentDay ?? save?.lifestyle?.worldDayNumber ?? dayCycle?.state?.day) || 1));
        if (save?.lifestyle) {
          save.lifestyle.worldClockMinutes = currentMinutes;
          save.lifestyle.worldDayNumber = currentDay;
          try { persist(); } catch (error) {
            console.warn('[Kano Life] world clock save after rest failed', error);
          }
        }
        if (dayCycle?.state) {
          dayCycle.state.minuteOfDay = currentMinutes;
          dayCycle.state.day = currentDay;
        }
      },
      onEvent: ({ type, detail }) => {
        const messages = {
          hunger_high: 'You are getting hungry · find food soon',
          hunger_critical: 'Very hungry · tips are suffering',
          fatigue_high: 'You are getting tired · rest when you can',
          fatigue_critical: 'Exhausted · steering is getting heavy',
          new_day: `A new day in Kano · day ${detail.day}`,
        };

        // The Driver's Day timeline shows its own scene for new days and day parts.
        if (messages[type] && !(type === 'new_day' && window.__kanoDriverDayTimeline)) ui.toast?.(messages[type]);

        // Street-life cue when the day moves into a new period.
        if (type === 'period_change') {
          const periodMessages = {
            fajr: 'Fajr · the city is waking, roads are quiet',
            morning: 'Morning rush · workers and traders need rides',
            zuhr: 'Zuhr · prayer time, traffic eases',
            asr: 'Evening rush · fares are up, roads are packed',
            maghrib: 'Maghrib · dusk, light is going',
            isha: 'Night has come · drive carefully',
          };
          if (periodMessages[detail?.period] && !window.__kanoDriverDayTimeline) ui.toast?.(periodMessages[detail.period]);
        }

        // Offer a real food or rest stop when the driver needs one.
        if (type === 'hunger_high' || type === 'hunger_critical') {
          game.offerBreak?.('mealBreak');
        } else if (type === 'fatigue_high' || type === 'fatigue_critical') {
          game.offerBreak?.('restBreak');
        }
      },
    });

    window.kanoDayCycle = dayCycle;

    // Lets game.js apply fare and steering effects. Both fall back to 1 when null.
    game.dayCycle = dayCycle;

    // Each new run is a new shift. Breakfast is recorded just after start(),
    // so it is applied on the first driving frame.
    const startRun = kanoLateBoundMethod(game, 'start');

    game.start = (...args) => {
      shiftPending = true;
      return startRun(...args);
    };
  } catch (error) {
    console.warn('[Kano Life] day cycle unavailable', error);
  }

  // ----------------------------------------------------------
  // WORKSHOP, REPAIRS, AND ROADSIDE RECOVERY
  // This DOM panel persists when switching between 2D and 3D.
  // ----------------------------------------------------------

  try {
    workshopPanel = null;
    setTimeout(() => {
      import('./KanoWorkshopPanel.js')
        .then((m) => {
          try {
            workshopPanel = new m.KanoWorkshopPanel({
              game,
              container,
              mobile,
            });
            window.kanoWorkshopPanel = workshopPanel;
            console.info('[Kano Life] Workshop and recovery panel ready.');
          } catch (e) {
            console.warn('[phone-lazy] WorkshopPanel', e);
          }
        })
        .catch(() => {});
    }, 4000);
  } catch (error) {
    workshopPanel = null;
    try {
      delete window.kanoWorkshopPanel;
    } catch {
      // Ignore unavailable global cleanup.
    }
    console.warn(
      '[Kano Life] Workshop panel could not start:',
      error,
    );
  }

  // Passenger/fuel interaction compatibility layer.
  try {
    interactionReliability = new KanoInteractionReliability({
      game,
      container,
      getRenderer: () => renderer,
      getSceneUpgrade: () => sceneUpgrade,
      debug: query.has('debugScene'),
    });
  } catch (error) {
    interactionReliability = null;

    console.warn(
      '[Kano Life] interaction reliability layer unavailable',
      error,
    );
  }

  // Lane-aware traffic behaviours.
  try {
    trafficDirector = new KanoTrafficDirector({
      game,
      mobile,
    });
  } catch (error) {
    trafficDirector = null;

    console.warn(
      '[Kano Life] traffic AI upgrade unavailable',
      error,
    );
  }

  // Keyboard and touchscreen controls.
  controls = new Controls(container, {
    lane: (direction) => game.lane(direction),

    gas: (value) => game.gas(value),

    brake: (value) => game.brake(value),

    horn: () => {
      game.horn();
      productionBridge?.onHorn?.();
    },

    menu: () => game.menu(),

    // R and the on-screen reverse button share one handler.
    reverse: () => {
      if (typeof game.toggleReverse === 'function') {
        return game.toggleReverse();
      }

      if (typeof game.setReverse === 'function') {
        return game.setReverse(
          !Boolean(game.s?.reverse),
        );
      }

      ui.toast(
        'Reverse gear is not available in this game build.',
      );

      return false;
    },
  });

  // ----------------------------------------------------------
  // RENDERING QUALITY
  // ----------------------------------------------------------

  const saved2D = save?.settings?.quality === '2d';

  window.addEventListener(
    'kano:quality-change',
    (event) => {
      const quality =
        event.detail?.quality === '2d' ? 'auto' : (event.detail?.quality || 'auto');

      if (force2d || force3d || pageClosing) {
        return;
      }

      userSelected2D = quality === '2d';
      if (rendererRetryTimer) {
        clearTimeout(rendererRetryTimer);
        rendererRetryTimer = 0;
      }
      if (userSelected2D) {
        start2D('2D MODE · SELECTED IN SETTINGS');
        return;
      }

      // Auto is 3D on phones; every other renderer fault also retries WebGL.
      webglUnavailableConfirmed = false;
      start3D().catch((error) => handle3DStartFailure(error, 'Settings mode change'));
    },
  );

  if (force2d || (saved2D && !force3d)) {
    userSelected2D = !force3d && !force2d && saved2D;
    start2D(force2d ? '2D MODE · DEBUG AUDIT OVERRIDE' : '2D MODE · SAVED SETTING');
  } else {
    userSelected2D = false;
    start3D().catch((error) => handle3DStartFailure(error, 'initial startup'));
  }

  // ----------------------------------------------------------
  // RESPONSIVE RESIZING
  // ----------------------------------------------------------

  const resizeWithMobilePasses = () => {
    if (pageClosing) return;

    [0, 140, 320, 620].forEach((delay) => {
      window.setTimeout(() => {
        if (pageClosing) return;

        try {
          renderer?.resize?.();
        } catch (error) {
          console.warn(
            '[Kano Life] deferred resize failed',
            error,
          );
        }
      }, delay);
    });
  };

  window.addEventListener(
    'resize',
    resizeWithMobilePasses,
    { passive: true },
  );

  window.addEventListener(
    'orientationchange',
    resizeWithMobilePasses,
    { passive: true },
  );

  window.visualViewport?.addEventListener(
    'resize',
    resizeWithMobilePasses,
    { passive: true },
  );

  document.addEventListener(
    'visibilitychange',
    () => {
      lastFrame = performance.now();
    },
  );

  if (!force2d && !userSelected2D) {
    console.info('[Kano Life] 3D is locked as the active renderer; low FPS triggers quality adaptation/recovery, never Canvas 2D.');
  }

  if (force2d) {
    console.info('[Kano Life] ?force2d requested');
  }

  requestAnimationFrame(frame);
}

// ============================================================
// GAME LOOP
// ============================================================

function frame(now) {
  if (pageClosing) return;

  performanceMonitor?.beginFrame?.(now);

  const dt = Math.min(
    Math.max((now - lastFrame) / 1000, 0),
    0.05,
  );

  lastFrame = now;
  try {
    // Traffic selects lane and speed before collision processing.
    trafficDirector?.update?.(dt);

    game?.tick(dt);

    // Day cycle runs only while actively driving; its HUD hides during
    // menus, the morning routine and street events.
    if (dayCycle) {
      const driving = game?.state === 'PLAY';

      dayHud?.show(driving);

      if (driving && shiftPending) {
        shiftPending = false;

        dayCycle.beginShift({
          breakfast: game.s?.breakfastEaten ?? null,
          breakfastCost: game.s?.breakfastCost || 0,
          minuteOfDay: game.s?.gameClockMinutes,
          day: game.s?.__kanoScheduleCurrentDay ?? save?.lifestyle?.worldDayNumber,
        });
      }

      if (driving) {
        dayCycle.update(dt, {
          speedKmh: game.s?.speed,
          passengerOnboard: (game.s?.passengers?.length || 0) > 0,
          minuteOfDay: game.s?.gameClockMinutes,
          day: game.s?.__kanoScheduleCurrentDay ?? save?.lifestyle?.worldDayNumber,
        });

        dayHud?.render(dayCycle.snapshot());
      }
    }

    interactionReliability?.update?.(
      dt,
      game?.s || {},
    );

    // Visual-only camera, weather, and adaptive resolution.
    if (renderMode === '3D') {
      atmosphere?.update?.(
        dt,
        game?.s || {},
        game?.state,
      );

      cinematicCamera?.update?.(
        dt,
        game?.s || {},
      );

      adaptiveQuality?.update?.(
        now,
        renderMode,
        game?.state,
      );
    }

    // Markets, pedestrians, passenger movement, and life scenes.
    if (
      renderMode === '3D' &&
      sceneUpgrade
    ) {
      sceneUpgrade.update(
        dt,
        game?.s || {},
      );
    }

    // Visual-only Keke chassis, suspension, and wheel effects.
    if (
      renderMode === '3D' &&
      kekeDynamics
    ) {
      kekeDynamics.update(
        dt,
        game?.s || {},
      );
    }

    // Optional narrative and hawker features.
    productionBridge?.update?.(dt);

    // Coins, smoke, and visual effects.
    visualEffects?.update?.(
      dt,
      game?.s || {},
    );

    // Update skeletal animation before rendering.
    animationManager?.update?.(
      dt,
      game?.s || {},
    );

    renderer?.draw?.(
      game?.s,
      dt,
    );

    visualEffects?.render2DOverlay?.(
      game?.s || {},
    );

    runtimeFailureCount = 0;
  } catch (error) {
    runtimeFailureCount += 1;

    console.error(
      '[Kano Life] frame update failed',
      error,
    );

    if (shouldRebuild3DAfterFrameError({
      renderMode,
      runtimeFailureCount,
    })) {
      rebuild3D('repeated frame update error');
    }

    if (
      runtimeFailureCount >= 3 &&
      game?.state === 'PLAY'
    ) {
      game.state = 'MENU';

      if (game.s) {
        game.s.gas = false;
        game.s.brake = false;
        game.s.signedSpeed = 0;
      }

      ui.show('menu-screen');

      ui.toast(
        'Game paused after a runtime error. ' +
        'Check the console before continuing.',
      );
    }
  } finally {
    performanceMonitor?.endFrame?.(
      performance.now(),
      renderMode,
      renderer,
    );

    if (!pageClosing) {
      requestAnimationFrame(frame);
    }
  }
}

// ============================================================
// PAGE CLEANUP
// ============================================================

window.addEventListener(
  'pagehide',
  () => {
    if (pageClosing) return;

    pageClosing = true;
    clearTimeout(contextRecoveryTimer);
    clearTimeout(rendererRetryTimer);
    contextRecoveryTimer = 0;
    rendererRetryTimer = 0;

    // Invalidate pending asynchronous renderer and asset work.
    rendererGeneration += 1;

    // Dispose the persistent DOM workshop independently of the renderer.
    disposeWorkshopPanel();

    try {
      controls?.dispose?.();
    } catch {
      // The page is closing.
    }

    try {
      interactionReliability?.dispose?.();
    } catch {
      // The page is closing.
    }

    try {
      trafficDirector?.dispose?.();
    } catch {
      // The page is closing.
    }

    try {
      liveUserCounter?.dispose?.();
      dayHud?.dispose?.();
      dayCycle?.dispose?.();
    } catch {
      // The page is closing.
    }

    try {
      performanceMonitor?.dispose?.();
    } catch {
      // The page is closing.
    }

    try {
      disposeRenderer();
    } catch {
      // The page is closing.
    }
  },
  { once: true },
);

// ============================================================
// START
// ============================================================

boot();