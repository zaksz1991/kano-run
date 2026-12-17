/**
 * Visual upgrade: everything the MEDIUM, HIGH and ULTRA graphics presets add on top of the game.
 * Loaded on demand by KanoGraphics.js, never on LOW, so a weak phone does not even download it.
 *
 *   sky           gradient sky with clouds, stars and moon that follows the fog colour (the old dome sat outside
 *                 the phone camera's far plane, so phones only ever saw a flat colour)
 *   smooth        day/night changes fade over a couple of seconds instead of snapping
 *   sunPath       the sun light follows the game clock: low and warm at dawn and dusk, high at noon
 *   reflections   a sky environment map (with a bright sun in it) on vehicles, glass, and at HIGH+ buildings and wet roads
 *   materials     sharper road texture at grazing angles
 *   shadows       sun shadows from vehicles, people, trees and nearby buildings (HIGH, ULTRA)
 *   bloom, ao     post effects (ULTRA)
 *
 * It wraps one renderer's render() the way the other presentation modules do and changes only the look: nothing
 * here touches game state, physics, or what exists in the scene.
 */
import * as THREE from 'three';
import { PRESETS } from './KanoGraphicsPresets.js';
import { classify } from './KanoFarDetail.js';

const SCAN_EVERY = 30; // frames between looks at new meshes and materials
const PLAYER_VIEW_CENTRE = new THREE.Vector3(0, 0, -16); // the stretch of road the shadow map covers
const WET_ROUGHNESS = 0.7; // the atmosphere sets the road to 0.5 when it rains

export const stats = { preset: 'low', scans: 0, envBuilds: 0, shadowCasters: 0, reflective: 0, wetRoad: 0, env: '', errors: [], composer: false };

// ---------------------------------------------------------------------------------------------------------
// Pure helpers (tested without a browser)
// ---------------------------------------------------------------------------------------------------------

/** 0 in daylight, 1 deep in the night, with a soft dawn and dusk. */
export function nightFactor(minutes) {
  const h = (((Number(minutes) || 12 * 60) / 60) % 24 + 24) % 24;
  if (h >= 7 && h <= 18) return 0;
  if (h > 18 && h < 19.6) return (h - 18) / 1.6;
  if (h >= 19.6 || h < 5) return 1;
  return 1 - (h - 5) / 2; // 5:00 to 7:00
}

/**
 * Direction towards the light (sun by day, moon by night) for a game-clock time, in world space.
 * The road runs along -z and the camera looks down it; the light always stays a little behind the camera so
 * the faces you look at are lit, and swings from the right at dawn to the left at dusk.
 */
export function lightDirection(minutes, out = new THREE.Vector3()) {
  const h = (((Number(minutes) || 12 * 60) / 60) % 24 + 24) % 24;
  const rise = 6.2;
  const set = 18.8;
  const day = h >= rise && h <= set;
  const t = day ? (h - rise) / (set - rise) : ((h - set + 24) % 24) / (24 - (set - rise));
  const theta = Math.PI * Math.min(1, Math.max(0, t));
  const maxElevation = day ? 1.08 : 0.8; // radians: sun about 62 degrees at noon, moon 46
  const elevation = Math.max(0.26, Math.sin(theta) * maxElevation); // never lower than about 15 degrees: a flatter sun leaves the road in the dark
  return out.set(Math.cos(theta) * Math.cos(elevation), Math.sin(elevation), 0.38).normalize();
}

/** Sky colours from the scene's own fog and background, so the horizon always meets the fogged road. */
export function skyColours(fogColor, backgroundColor, night, overcast, out = { horizon: new THREE.Color(), zenith: new THREE.Color() }) {
  out.horizon.copy(fogColor);
  out.zenith.copy(backgroundColor).multiplyScalar(0.8 - 0.22 * night);
  out.zenith.lerp(NIGHT_ZENITH, night * 0.55);
  out.zenith.lerp(DAY_ZENITH, (1 - night) * 0.3 * (1 - overcast));
  out.zenith.lerp(out.horizon, overcast * 0.62);
  return out;
}
const NIGHT_ZENITH = new THREE.Color(0x0a1830);
const DAY_ZENITH = new THREE.Color(0x2f78c4);

/** Fade a value toward a target without a snap. Returns the new value. */
export function approach(current, target, dt, seconds) {
  const k = 1 - Math.exp(-Math.max(0, dt) / Math.max(0.05, seconds));
  return current + (target - current) * k;
}

// ---------------------------------------------------------------------------------------------------------
// Sky
// ---------------------------------------------------------------------------------------------------------

const SKY_VERTEX = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAGMENT = (octaves) => `
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uGlowDir;
uniform vec3 uGlowColor;
uniform float uGlow;
uniform float uNight;
uniform float uOvercast;
uniform float uTime;
uniform vec3 uMoonDir;
varying vec3 vDir;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < ${octaves}; i++) { v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return v;
}
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, pow(h, 0.5));
  // a lighter band of haze right at the horizon, where the road disappears into the fog
  col = mix(col, uHorizon, (1.0 - smoothstep(0.0, 0.16, h)) * 0.7);
  float g = max(dot(d, uGlowDir), 0.0);
  col += uGlowColor * (pow(g, 48.0) * 0.75 + pow(g, 6.0) * 0.22) * uGlow * (1.0 - 0.7 * uNight);
  if (d.y > 0.015) {
    vec2 uv = d.xz / (d.y + 0.28) * 1.7 + vec2(uTime * 0.006, uTime * 0.0015);
    float c = smoothstep(0.50 - uOvercast * 0.2, 0.86, fbm(uv));
    float fade = smoothstep(0.015, 0.22, d.y);
    vec3 lit = mix(vec3(1.0), uHorizon, 0.25 + uOvercast * 0.3);
    vec3 shade = mix(lit, uZenith, 0.35);
    vec3 cloud = mix(lit, shade, smoothstep(0.55, 0.95, fbm(uv + 3.1)) * 0.6);
    cloud *= 1.0 - uNight * 0.78;
    col = mix(col, cloud, c * fade * (0.5 + uOvercast * 0.4));
  }
  if (uNight > 0.02 && d.y > 0.0) {
    // Stars: one possible point per small cell, with a random position and brightness, so they read as points of light.
    vec2 g = vec2(atan(d.x, d.z) * 150.0, d.y * 150.0);
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5;
    vec2 off = (vec2(hash(id + 1.7), hash(id + 8.3)) - 0.5) * 0.5;
    float star = step(0.985, hash(id)) * smoothstep(0.2, 0.0, length(f - off)) * (0.45 + 0.55 * hash(id + 3.1));
    col += vec3(star) * uNight * smoothstep(0.03, 0.4, d.y) * (1.0 - uOvercast);
    float m = max(dot(d, uMoonDir), 0.0);
    col += vec3(0.82, 0.88, 1.0) * (smoothstep(0.9993, 0.9997, m) * 0.9 + pow(m, 160.0) * 0.12) * uNight * (1.0 - uOvercast * 0.7);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function makeSkyMaterial(mobile) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uHorizon: { value: new THREE.Color(0xd0d6c9) },
      uZenith: { value: new THREE.Color(0x6fa0cc) },
      uGlowDir: { value: new THREE.Vector3(-0.28, 0.4, -1).normalize() },
      uGlowColor: { value: new THREE.Color(1.0, 0.82, 0.55) },
      uGlow: { value: 0 },
      uNight: { value: 0 },
      uOvercast: { value: 0 },
      uTime: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(0.4, 0.6, -0.7).normalize() },
    },
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT(mobile ? 2 : 3),
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
  });
}

// ---------------------------------------------------------------------------------------------------------
// The controller
// ---------------------------------------------------------------------------------------------------------

export function createVisualUpgrade(webgl, getGame, { onStepDown } = {}) {
  const original = webgl.render.bind(webgl);
  let shiftUniform = null;
  import('./KanoCurvedWorld.js').then((m) => { shiftUniform = m.KANO_SHIFT_UNIFORM; }).catch(() => { /* no two-way road: nothing is shifted */ });
  let preset = PRESETS.low;
  let presetName = 'low';
  let passthrough = false;
  let frame = 0;
  let lastNow = 0;
  let disposed = false;
  let broken = false;

  const mobile = () => Boolean(getGame()?.mobile);
  const game = () => getGame();
  const clock = () => window.kanoGame?.s?.gameClockMinutes;

  // ---- discovered scene objects -------------------------------------------------------------------------
  const found = { sun: null, hemi: null, scene: null };
  function discover(scene) {
    if (found.scene !== scene || !found.sun?.parent) {
      found.scene = scene;
      found.sun = null; found.hemi = null;
      for (const child of scene.children) {
        if (child.isDirectionalLight && !found.sun) found.sun = child;
        else if (child.isHemisphereLight && !found.hemi) found.hemi = child;
      }
    }
  }

  // ---- sky ----------------------------------------------------------------------------------------------
  let sky = null; // { material, dome, replaced, oldMaterial }
  const skyOut = { horizon: new THREE.Color(), zenith: new THREE.Color() };
  function enableSky(scene) {
    if (sky) return;
    const dome = scene.getObjectByName('KANO_WORLD_LIFE_SKY_DOME');
    if (!dome?.isMesh) return; // the atmosphere builds it; try again on the next scan
    const material = makeSkyMaterial(mobile());
    sky = { material, dome, oldMaterial: dome.material, oldOnBefore: dome.onBeforeRender };
    dome.material = material;
    dome.userData.kanoVisualSky = true;
  }
  function disableSky() {
    if (!sky) return;
    sky.dome.material = sky.oldMaterial;
    sky.dome.scale.setScalar(1);
    sky.material.dispose();
    sky = null;
  }
  function updateSky(scene, camera, time, night) {
    if (!sky) return;
    const { dome, material } = sky;
    // The old dome is 225 m wide; the phone camera stops drawing at 125 m, so it was never seen there.
    dome.scale.setScalar(Math.max(20, camera.far * 0.9) / 225);
    const fog = scene.fog?.color || new THREE.Color(0xd0d6c9);
    const bg = scene.background?.isColor ? scene.background : fog;
    const overcast = THREE.MathUtils.clamp((130 - (scene.fog?.far || 200)) / 60, 0, 1);
    skyColours(fog, bg, night, overcast, skyOut);
    const u = material.uniforms;
    u.uHorizon.value.copy(skyOut.horizon);
    u.uZenith.value.copy(skyOut.zenith);
    u.uNight.value = night;
    u.uOvercast.value = overcast;
    u.uTime.value = time;
    // The warm glow sits where the atmosphere puts its visible sun (ahead and to the left), when that sun is shown.
    const sprite = scene.getObjectByName('KANO_SAHEL_SUN_GLOW');
    if (sprite?.visible) {
      u.uGlowDir.value.copy(sprite.position).sub(camera.position).normalize();
      u.uGlow.value = 1;
    } else {
      u.uGlow.value = 0;
    }
    lightDirection(((clock() || 720) + 720) % 1440, u.uMoonDir.value);
    u.uMoonDir.value.x *= -1; u.uMoonDir.value.z = -Math.abs(u.uMoonDir.value.z) - 0.4; u.uMoonDir.value.normalize();
  }

  // ---- smooth day / night -------------------------------------------------------------------------------
  const smooth = new Map();
  function track(key, read, write, isColor) {
    let entry = smooth.get(key);
    if (!entry) {
      const cur = read();
      entry = isColor
        ? { read, write, color: true, target: cur.clone(), shown: cur.clone(), last: cur.clone() }
        : { read, write, color: false, target: cur, shown: cur, last: cur };
      smooth.set(key, entry);
    }
    return entry;
  }
  function stepSmooth(dt) {
    for (const entry of smooth.values()) {
      const cur = entry.read();
      if (entry.color) {
        if (Math.abs(cur.r - entry.last.r) + Math.abs(cur.g - entry.last.g) + Math.abs(cur.b - entry.last.b) > 1e-4) entry.target.copy(cur);
        entry.shown.r = approach(entry.shown.r, entry.target.r, dt, 1.1);
        entry.shown.g = approach(entry.shown.g, entry.target.g, dt, 1.1);
        entry.shown.b = approach(entry.shown.b, entry.target.b, dt, 1.1);
        entry.write(entry.shown);
        entry.last.copy(entry.shown);
      } else {
        if (Math.abs(cur - entry.last) > 1e-4) entry.target = cur;
        entry.shown = approach(entry.shown, entry.target, dt, 1.1);
        entry.write(entry.shown);
        entry.last = entry.shown;
      }
    }
  }
  function setupSmooth(scene) {
    if (scene.background?.isColor) track('bg', () => scene.background, (v) => scene.background.copy(v), true);
    if (scene.fog?.color) track('fog', () => scene.fog.color, (v) => scene.fog.color.copy(v), true);
    if (found.hemi) {
      const h = found.hemi;
      track('hemiI', () => h.intensity, (v) => { h.intensity = v; }, false);
      track('hemiC', () => h.color, (v) => h.color.copy(v), true);
    }
    if (found.sun) {
      const s = found.sun;
      track('sunI', () => s.intensity, (v) => { s.intensity = v; }, false);
      track('sunC', () => s.color, (v) => s.color.copy(v), true);
    }
    track('exposure', () => webgl.toneMappingExposure, (v) => { webgl.toneMappingExposure = v; }, false);
  }
  function stopSmooth() {
    for (const entry of smooth.values()) entry.write(entry.target); // leave the scene on the real target values
    smooth.clear();
  }

  // ---- reflections --------------------------------------------------------------------------------------
  const envs = new Map(); // 'day' | 'dusk' | 'night' -> PMREM render target
  let envName = '';
  let envTexture = null;
  function buildEnv(name) {
    if (envs.has(name)) return envs.get(name);
    const material = makeSkyMaterial(true);
    const u = material.uniforms;
    const palette = {
      day: { h: 0xdfe6e6, z: 0x4f8fd0, night: 0, sun: [0.25, 0.62, 0.45], sunScale: 9 },
      dusk: { h: 0xf2b787, z: 0x5b6f9e, night: 0.15, sun: [0.8, 0.14, 0.2], sunScale: 7 },
      night: { h: 0x6c86b3, z: 0x101f3d, night: 1, sun: [-0.3, 0.55, 0.3], sunScale: 1.4 },
    }[name];
    u.uHorizon.value.set(palette.h); u.uZenith.value.set(palette.z); u.uNight.value = palette.night; u.uGlow.value = 0;
    const envScene = new THREE.Scene();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 12), material);
    envScene.add(dome);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(48, 24), new THREE.MeshBasicMaterial({ color: name === 'night' ? 0x1e2430 : 0x7d6c58 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.4;
    envScene.add(ground);
    // The sun is far brighter than the sky: that is what puts a bright highlight on paint and glass.
    const sunDir = new THREE.Vector3(...palette.sun).normalize().multiplyScalar(40);
    const sun = new THREE.Mesh(new THREE.SphereGeometry(3.2, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.94, 0.8).multiplyScalar(palette.sunScale) }));
    sun.position.copy(sunDir);
    envScene.add(sun);
    const generator = new THREE.PMREMGenerator(webgl);
    passthrough = true;
    let target = null;
    try {
      target = generator.fromScene(envScene, 0.02, 0.1, 120, { size: mobile() ? 128 : 256 });
    } finally {
      passthrough = false;
      generator.dispose();
      dome.geometry.dispose(); material.dispose(); ground.geometry.dispose(); ground.material.dispose(); sun.geometry.dispose(); sun.material.dispose();
    }
    envs.set(name, target);
    stats.envBuilds += 1;
    return target;
  }
  function envFor(night) {
    return night > 0.7 ? 'night' : night > 0.12 ? 'dusk' : 'day';
  }

  const touched = new WeakSet();
  const reflective = new Set(); // materials we gave a map to, so switching off can take it back
  function giveEnv(material, intensity, minRoughness) {
    if (!(material?.isMeshStandardMaterial)) return;
    if (material.envMap !== envTexture || material.envMapIntensity !== intensity) {
      const first = !touched.has(material);
      material.envMap = envTexture;
      material.envMapIntensity = intensity;
      if (minRoughness && material.roughness < minRoughness) material.roughness = minRoughness;
      if (first) { touched.add(material); material.needsUpdate = true; }
      reflective.add(material);
    }
  }
  // The road is a Lambert material (no roughness, no fresnel). While it rains it gets a plain sky mirror mixed in.
  const sheened = new Map(); // material -> its original combine / reflectivity
  function wetSheen(material) {
    if (!material || Array.isArray(material) || !envTexture || !material.isMeshLambertMaterial) return;
    if (roadIsWet(material)) {
      if (!sheened.has(material)) {
        sheened.set(material, { combine: material.combine, reflectivity: material.reflectivity });
        material.combine = THREE.MixOperation;
        material.reflectivity = 0.24;
        material.envMap = envTexture;
        material.needsUpdate = true;
      } else if (material.envMap !== envTexture) {
        material.envMap = envTexture;
      }
    } else if (sheened.has(material)) {
      restoreSheen(material);
    }
  }
  function restoreSheen(material) {
    const original = sheened.get(material);
    if (!original) return;
    material.envMap = null;
    material.combine = original.combine;
    material.reflectivity = original.reflectivity;
    material.needsUpdate = true;
    sheened.delete(material);
  }
  function takeEnvBack() {
    for (const material of reflective) { material.envMap = null; material.needsUpdate = true; }
    reflective.clear();
    for (const material of [...sheened.keys()]) restoreSheen(material);
  }

  const BUILDING = /^(building|buildingFlat|industrialBuilding|shoppingMall|shopfrontKirana|mosque|fuelStation)/;
  const GLASS = /glass|window|windshield|windscreen|screen/i;
  const RUBBER = /tire|tyre|rubber|wheel|plastic/i;
  function reflectionPass(scene, g) {
    const level = preset.reflections;
    if (!level || !envTexture) return;
    const player = g.player;
    const visit = (node, kind) => {
      if (node.visible === false) return;
      let k = kind;
      if (!k) {
        if (node === player) k = 'vehicle';
        else {
          const c = classify(node);
          const key = node.userData?.modelKey;
          if (c === 'vehicle') k = 'vehicle';
          else if (level >= 2 && typeof key === 'string' && BUILDING.test(key)) k = 'building';
        }
      }
      if (node.isMesh && level >= 2 && isRoadMesh(node)) {
        wetSheen(node.material);
      } else if (node.isMesh && node.material) {
        const list = Array.isArray(node.material) ? node.material : [node.material];
        for (const m of list) {
          if (!m?.isMeshStandardMaterial) continue;
          const glass = GLASS.test(m.name || '') || (m.transparent && m.opacity < 0.95);
          if (k === 'vehicle') {
            if (glass) giveEnv(m, 1.0, 0.1);
            else if (!RUBBER.test(m.name || '') && m.roughness < 0.9) giveEnv(m, 0.5, 0.3);
          } else if (k === 'building') {
            if (glass) giveEnv(m, 0.9, 0.15);
            else if (m.roughness < 0.95) giveEnv(m, 0.2, 0);
          }
        }
      }
      for (let i = 0; i < node.children.length; i += 1) visit(node.children[i], k);
    };
    visit(scene, null);
    stats.reflective = reflective.size;
  }
  /** The asphalt is an unnamed 10 m x 250 m plane (the same test the atmosphere uses to find it). */
  function isRoadMesh(node) {
    const g = node.geometry;
    const p = g?.parameters;
    return Boolean(node.isMesh && g?.type === 'PlaneGeometry' && p && p.height === 250 && p.width >= 8 && p.width <= 14);
  }
  const GROUND_NAME = /VERGE|SHOULDER|SAND_GROUND|SIDEWALK|PAVEMENT|KERB|CURB/i;
  function isGroundMesh(node) {
    return node.isMesh && (isRoadMesh(node) || GROUND_NAME.test(node.name || '') || node.parent?.name === 'KANO_ROAD_DETAIL');
  }
  /** The atmosphere writes roughness 0.5 on the road when it rains and 0.94 when dry. */
  const roadIsWet = (material) => typeof material.roughness === 'number' && material.roughness <= WET_ROUGHNESS;

  // ---- materials: sharper road at grazing angles -------------------------------------------------------
  const sharpened = new WeakSet();
  function sharpenRoads(scene) {
    const max = webgl.capabilities.getMaxAnisotropy?.() || 1;
    const want = Math.min(max, presetName === 'ultra' ? 16 : presetName === 'high' ? 8 : 4);
    scene.traverse((node) => {
      if (!isGroundMesh(node) || !node.material || Array.isArray(node.material)) return;
      const map = node.material.map;
      if (!map || sharpened.has(map)) return;
      sharpened.add(map);
      if (map.anisotropy < want) { map.anisotropy = want; map.needsUpdate = true; }
    });
  }

  // ---- sun and shadows ----------------------------------------------------------------------------------
  const lightDir = new THREE.Vector3();
  const BASE_SUN = new THREE.Vector3(-8, 14, 5);
  function updateSun(g) {
    const sun = found.sun;
    if (!sun) return;
    if (!sun.target.parent && found.scene) found.scene.add(sun.target);
    sun.target.position.copy(PLAYER_VIEW_CENTRE);
    if (preset.sunPath) {
      lightDirection(clock(), lightDir);
      sun.position.copy(PLAYER_VIEW_CENTRE).addScaledVector(lightDir, 60);
    } else {
      sun.position.copy(BASE_SUN);
    }
    sun.target.updateMatrixWorld();
  }
  let shadowsOn = 0;
  function enableShadows(size) {
    const sun = found.sun;
    if (!sun) return;
    webgl.shadowMap.enabled = true;
    webgl.shadowMap.type = THREE.PCFSoftShadowMap;
    sun.castShadow = true;
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose(); sun.shadow.map = null;
    }
    const cam = sun.shadow.camera;
    const half = 34;
    cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half; cam.near = 1; cam.far = 150;
    cam.updateProjectionMatrix();
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.045;
    shadowsOn = size;
  }
  function disableShadows(scene) {
    if (!shadowsOn) return;
    const sun = found.sun;
    if (sun) { sun.castShadow = false; sun.shadow.map?.dispose(); sun.shadow.map = null; }
    webgl.shadowMap.enabled = false;
    scene?.traverse?.((o) => { if (o.userData?.kanoShadowSet) { o.castShadow = false; o.receiveShadow = false; delete o.userData.kanoShadowSet; } });
    shadowsOn = 0;
  }
  const casterTmp = new THREE.Vector3();
  const PROP = /^(tree|neem|marketStall|busStop|roadlight|electricPole|trafficLight|stopSign|bench)/i;
  const PROP_NAME = /neem tree|KANO_MARKET_STALL|KANO_STALL/i;
  /** Mark what casts and what receives sun shadows. Far things cast nothing; the road, sand and shoulders receive. */
  function shadowPass(scene, g) {
    if (!shadowsOn) return;
    let casters = 0;
    const cam = g.camera;
    // On the two-way road everything left of x = -5.7 is drawn 9.5 m further left (see KanoCurvedWorld.js) while its
    // shadow is worked out where it really is, so those things cast no shadow, or a shadow would appear with nothing to cast it.
    const shifting = (shiftUniform?.value || 0) > 0;
    const near = (node, limit) => {
      node.getWorldPosition(casterTmp);
      return casterTmp.distanceTo(cam.position) < limit && !(shifting && casterTmp.x < -5.6);
    };
    const set = (mesh, cast, receive) => {
      if (mesh.castShadow !== cast || mesh.receiveShadow !== receive) {
        mesh.castShadow = cast;
        mesh.receiveShadow = receive;
      }
      mesh.userData.kanoShadowSet = true;
      if (cast) casters += 1;
    };
    const visit = (node, kind) => {
      if (node.visible === false) return;
      let k = kind;
      if (!k) {
        if (node === g.player) k = 'vehicle';
        else {
          const c = classify(node);
          const key = node.userData?.modelKey;
          if (c === 'vehicle') k = near(node, 45) ? 'cast' : 'far';
          else if (c === 'people') k = near(node, 32) ? 'cast' : 'far';
          else if (typeof key === 'string' && BUILDING.test(key)) k = near(node, 48) ? 'cast' : 'far';
          else if ((typeof key === 'string' && PROP.test(key)) || PROP_NAME.test(node.name || '')) k = near(node, 40) ? 'cast' : 'far';
        }
        if (k === 'vehicle') k = 'cast';
      }
      if (node.isMesh && !node.isSprite && !node.isPoints) {
        const m = node.material;
        const transparent = Boolean(m && !Array.isArray(m) && (m.transparent || m.depthWrite === false));
        if (isGroundMesh(node)) set(node, false, !(shifting && /VERGE|SHOULDER/i.test(node.name || '')));
        else if (k === 'cast' && !transparent) set(node, true, true);
        else if (k === 'far' || transparent) { if (node.castShadow) { node.castShadow = false; } }
      }
      for (let i = 0; i < node.children.length; i += 1) visit(node.children[i], k);
    };
    visit(scene, null);
    stats.shadowCasters = casters;
  }

  // ---- bloom + ambient occlusion (ULTRA) ---------------------------------------------------------------
  let composer = null;
  let composerLoading = false;
  let composerSize = '';
  let transparents = [];
  async function enableComposer() {
    if (composer || composerLoading) return;
    composerLoading = true;
    try {
      const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }, gtaoModule] = await Promise.all([
        import('three/addons/postprocessing/EffectComposer.js'),
        import('three/addons/postprocessing/RenderPass.js'),
        import('three/addons/postprocessing/UnrealBloomPass.js'),
        import('three/addons/postprocessing/OutputPass.js'),
        import('three/addons/postprocessing/GTAOPass.js').catch(() => null),
      ]);
      if (disposed || !preset.bloom) return;
      const size = webgl.getSize(new THREE.Vector2());
      const ratio = webgl.getPixelRatio();
      const target = new THREE.WebGLRenderTarget(size.x * ratio, size.y * ratio, { type: THREE.HalfFloatType, samples: 4 });
      const c = new EffectComposer(webgl, target);
      c.setPixelRatio(ratio);
      c.setSize(size.x, size.y);
      const g = game();
      c.addPass(new RenderPass(g.scene, g.camera));
      if (preset.ao && gtaoModule?.GTAOPass) {
        const ao = new gtaoModule.GTAOPass(g.scene, g.camera, size.x * ratio, size.y * ratio);
        ao.blendIntensity = 0.9;
        ao.updateGtaoMaterial?.({ radius: 0.6, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
        // The normal pass draws everything with one opaque material: rain, puddles and glass would turn into solid sheets.
        const renderAo = ao.render.bind(ao);
        ao.render = (...args) => {
          for (const o of transparents) o.visible = false;
          try { return renderAo(...args); } finally { for (const o of transparents) o.visible = true; }
        };
        c.addPass(ao);
      }
      const bloom = new UnrealBloomPass(new THREE.Vector2(size.x * ratio, size.y * ratio), 0.16, 0.45, 0.86);
      c.addPass(bloom);
      c.addPass(new OutputPass());
      composer = c;
      composer.__bloom = bloom;
      composerSize = `${size.x}x${size.y}@${ratio}`;
      stats.composer = true;
    } catch (error) {
      stats.errors.push(`post effects unavailable: ${String(error?.message || error).slice(0, 120)}`);
      composer = null;
    } finally {
      composerLoading = false;
    }
  }
  function disableComposer() {
    if (!composer) return;
    composer.dispose?.();
    composer = null;
    stats.composer = false;
  }
  function collectTransparents(scene) {
    transparents = [];
    scene.traverse((o) => {
      if (o.visible === false) return;
      const m = o.material;
      if (o.isPoints || o.isSprite || o.isLine || (m && !Array.isArray(m) && (m.transparent || m.depthWrite === false))) transparents.push(o);
    });
  }

  // ---- frame guard: step down when the machine cannot keep up -------------------------------------------
  const frameTimes = [];
  let guardFrom = 0;
  function guard(now) {
    if (!onStepDown || preset === PRESETS.low) return;
    if (lastNow) {
      frameTimes.push(now - lastNow);
      if (frameTimes.length > 150) frameTimes.shift();
    }
    if (!guardFrom) guardFrom = now + 12000; // give models and shaders time to settle
    if (now < guardFrom || frameTimes.length < 100) return;
    const average = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
    if (1000 / average < 24) { frameTimes.length = 0; guardFrom = now + 8000; onStepDown(1000 / average); }
  }

  // ---- per-frame work -----------------------------------------------------------------------------------
  function tick(scene, camera) {
    const now = performance.now();
    const dt = lastNow ? Math.min(0.25, (now - lastNow) / 1000) : 0.016;
    guard(now);
    lastNow = now;
    const g = game();
    discover(scene);
    if (pendingScene) { pendingScene = false; applyEffects(scene); }
    const minutes = clock();
    const night = nightFactor(minutes);

    if (frame % SCAN_EVERY === 0) {
      stats.scans += 1;
      if (preset.sky) enableSky(scene);
      if (preset.smooth) setupSmooth(scene);
      if (preset.reflections) {
        const want = envFor(night);
        if (want !== envName || !envTexture) {
          try { envTexture = buildEnv(want).texture; envName = want; } catch (error) { stats.errors.push(`reflections: ${String(error?.message || error).slice(0, 100)}`); preset = { ...preset, reflections: 0 }; }
        }
        reflectionPass(scene, g);
        stats.env = envName;
        stats.wetRoad = sheened.size;
      }
      if (preset.materials) sharpenRoads(scene);
      if (preset.shadows) shadowPass(scene, g);
      if (composer) collectTransparents(scene);
    }
    frame += 1;

    if (smooth.size) stepSmooth(dt);
    if (sky) updateSky(scene, camera, now / 1000, night);
    updateSun(g);
    if (composer) {
      composer.__bloom.strength = 0.14 + 0.22 * night;
      const size = webgl.getSize(new THREE.Vector2());
      const key = `${size.x}x${size.y}@${webgl.getPixelRatio()}`;
      if (key !== composerSize) { composer.setPixelRatio(webgl.getPixelRatio()); composer.setSize(size.x, size.y); composerSize = key; }
    }
  }

  /**
   * A low sun lights a flat road less (the light arrives at a slant), so the same intensity makes a darker picture.
   * While drawing, scale the sun up to keep the road about as bright as on LOW. It is put back right after the draw,
   * so the atmosphere and every other module still see the intensity they set.
   */
  const LOW_SUN_HEIGHT = 14 / Math.hypot(8, 14, 5);
  function sunBoost() {
    const sun = found.sun;
    if (!sun || !preset.sunPath) return null;
    const dir = Math.max(0.05, (sun.position.y - sun.target.position.y) / Math.max(1, sun.position.distanceTo(sun.target.position)));
    const boost = THREE.MathUtils.clamp(LOW_SUN_HEIGHT / dir, 0.75, 2.0);
    const before = sun.intensity;
    sun.intensity = before * boost;
    return () => { sun.intensity = before; };
  }

  webgl.render = function kanoVisualRender(scene, camera) {
    const g = !passthrough && !broken && !disposed && scene?.isScene ? game() : null;
    if (!g || (g.scene && scene !== g.scene) || presetName === 'low' && !smooth.size && !sky) return original(scene, camera);
    try {
      tick(scene, camera);
    } catch (error) {
      broken = true;
      stats.errors.push(String(error?.message || error).slice(0, 160));
      console.warn('[Kano visual upgrade] stopped', error);
      return original(scene, camera);
    }
    const restoreSun = sunBoost();
    try {
      if (composer) {
        passthrough = true;
        try { composer.render(); return undefined; } catch (error) {
          stats.errors.push(`post effects: ${String(error?.message || error).slice(0, 100)}`);
          disableComposer();
        } finally { passthrough = false; }
      }
      return original(scene, camera);
    } finally {
      restoreSun?.();
    }
  };

  let pendingScene = false;
  let ratioBefore = 0;
  function applyEffects(scene) {
    discover(scene);
    if (!preset.sky) disableSky();
    if (!preset.smooth) stopSmooth();
    if (!preset.reflections) takeEnvBack();
    if (!preset.shadows) disableShadows(scene); else enableShadows(preset.shadows);
    if (preset.bloom) enableComposer(); else disableComposer();
    if (!preset.sunPath && found.sun) found.sun.position.copy(BASE_SUN);
    // Sharper picture only while a preset asks for it; the game's own resolution governors own it otherwise.
    if (preset.pixelRatioMax) {
      const want = Math.min(window.devicePixelRatio || 1, preset.pixelRatioMax);
      if (!ratioBefore) ratioBefore = webgl.getPixelRatio();
      if (webgl.getPixelRatio() < want) webgl.setPixelRatio(want);
    } else if (ratioBefore) {
      webgl.setPixelRatio(ratioBefore);
      ratioBefore = 0;
    }
  }

  function apply(name) {
    if (!PRESETS[name]) name = 'low';
    presetName = name;
    preset = PRESETS[name];
    stats.preset = name;
    frame = 0; // look at everything again on the next frame
    guardFrom = 0; frameTimes.length = 0;
    const scene = game()?.scene;
    if (!scene) { pendingScene = true; return; }
    pendingScene = false;
    applyEffects(scene);
  }

  function dispose() {
    disposed = true;
    const scene = game()?.scene;
    disableComposer(); disableSky(); stopSmooth(); takeEnvBack(); disableShadows(scene);
    for (const target of envs.values()) target.dispose();
    envs.clear();
    webgl.render = original;
  }

  return { apply, dispose, stats, get preset() { return presetName; } };
}
