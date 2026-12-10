// Exports Kano Life game data for the Unity 6 project that lives in this repo (unity6/).
// Run from anywhere:  node scripts/export-for-unity.mjs            (writes unity6/Assets/StreamingAssets/Kano)
//                     node scripts/export-for-unity.mjs <folder>   (writes somewhere else)
// It only reads the web game; it never changes it. tests/unity6-embedded.test.mjs fails when the files in unity6/
// no longer match what this script writes, so the Unity data cannot drift from the web game unnoticed.
import { readFileSync as readFileRaw, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readFileSync = (file, encoding) => readFileRaw(path.join(root, file), encoding);
const outDir = path.resolve(process.argv[2] || path.join(root, 'unity6/Assets/StreamingAssets/Kano'));
mkdirSync(outDir, { recursive: true });
const cfg = await import(pathToFileURL(path.join(root, 'js/config.js')).href);

// JsonUtility cannot read a bare JSON array, so every list is wrapped as { "items": [...] }.
const wrap = (items) => JSON.stringify({ items }, null, 1);
const dump = (name, text) => { writeFileSync(path.join(outDir, name), text); console.log('wrote', name, text.length, 'bytes'); };

dump('routes.json', wrap(cfg.ROUTES.map((r) => ({ ...r, landmarks: r.landmarks || [] }))));
dump('drivers.json', wrap(cfg.DRIVERS.map((d) => ({ id: d.id, name: d.name, blurb: d.blurb, speedMod: d.speedMod ?? 1, fareMult: d.fareMult ?? 1, capacityMod: d.capacityMod ?? 0, damageTakenMod: d.damageTakenMod ?? 1, luck: d.flags?.luck ?? 1 }))));
dump('missions.json', wrap(cfg.MISSION_POOL));
dump('daily_missions.json', wrap(cfg.DAILY_MISSION_POOL));
dump('radio.json', wrap(cfg.RADIO));
dump('paints.json', wrap(cfg.PAINTS));
dump('achievements.json', wrap(cfg.ACHIEVEMENTS));
dump('modes.json', wrap(Object.entries(cfg.MODES).map(([id, m]) => ({ id, label: m.label, target: Number.isFinite(m.target) ? m.target : 0 }))));
dump('dialect.json', wrap(Object.entries(cfg.DIALECT).map(([lang, lines]) => ({ lang, lines: Object.entries(lines).map(([key, text]) => ({ key, text })) }))));

// The model catalog lives in js/ModelManager.js as plain object literals; read them without loading three.js.
const src = readFileSync('js/ModelManager.js', 'utf8');
function literal(name) {
  const start = src.indexOf(`const ${name} = {`);
  if (start < 0) throw new Error(`const ${name} not found`);
  let i = src.indexOf('{', start); let depth = 0; const from = i;
  for (; i < src.length; i += 1) { if (src[i] === '{') depth += 1; else if (src[i] === '}') { depth -= 1; if (!depth) break; } }
  return new Function(`const PI = Math.PI; return (${src.slice(from, i + 1).replace(/Math\.PI/g, 'PI')});`)();
}
const catalog = literal('CATALOG');
const target = literal('TARGET_HEIGHT');
const yaw = literal('MODEL_YAW_FIX');
const upright = new Set([...(src.match(/const UPRIGHT_KEYS = new Set\(\[([\s\S]*?)\]\)/)?.[1].matchAll(/'([^']+)'/g) || [])].map((m) => m[1]));
// The web catalog also lists candidate files that are not in public/assets/models; the web game just skips those.
// Only files that really ship are exported, so Unity never asks for a model that is not there.
const shipped = (file) => existsSync(path.join(root, 'public/assets/models', file));
const entries = Object.entries(catalog).map(([key, candidates]) => {
  const files = candidates.filter(shipped);
  return {
    key,
    files,
    upright: upright.has(key),
    target: Number(target[key]) || 0,   // metres: height for people and props, length for vehicles (see README)
    yawFix: files.map((f) => Number(yaw[f]) || 0),
  };
});
dump('models.json', wrap(entries));

// ---------------------------------------------------------------------------------------------------------------
// World, environment and play data (second export, added with WorldBuilder / EnvironmentController / PlaySession).
// Values are read from the web game's source where they are named constants, and written here, with the file and
// function they came from, where the web game has them inline. Run this again after changing those places.
// ---------------------------------------------------------------------------------------------------------------
const hex = (n) => '#' + Number(n).toString(16).padStart(6, '0');
const objectAfter = (source, name) => {
  const at = source.indexOf(`const ${name} =`);
  if (at < 0) throw new Error(`const ${name} not found`);
  let i = source.indexOf('{', at); const from = i; let depth = 0;
  for (; i < source.length; i += 1) { if (source[i] === '{') depth += 1; else if (source[i] === '}') { depth -= 1; if (!depth) break; } }
  return new Function(`return (${source.slice(from, i + 1)});`)();
};
const numberConst = (source, name) => {
  const m = source.match(new RegExp(`const ${name}\\s*=\\s*(-?[0-9.]+)`));
  if (!m) throw new Error(`number ${name} not found`);
  return Number(m[1]);
};

const atmosphere = readFileSync('js/KanoAtmosphere.js', 'utf8');
const game = readFileSync('js/game.js', 'utf8');

const times = Object.entries(objectAfter(atmosphere, 'TIME_PROFILES')).map(([id, t]) => ({
  id, background: hex(t.background), fog: hex(t.fog), fogNear: t.fogNear, fogFar: t.fogFar, hemi: t.hemi, directional: t.directional, light: hex(t.light),
}));
const seasons = Object.entries(objectAfter(atmosphere, 'SEASON_PROFILES')).map(([id, t]) => ({
  id, label: t.label, backgroundBlend: hex(t.backgroundBlend), fogBlend: hex(t.fogBlend), hemi: t.hemi, directional: t.directional,
}));

// Street events: js/game.js updateEnvironment(). The list, the messages and the 72-104 s / 18-28 s timing.
const envStart = game.indexOf('updateEnvironment(dt) {');
const envBody = game.slice(envStart, envStart + 6000);
const eventIds = [...envBody.slice(envBody.indexOf('const events = ['), envBody.indexOf(']', envBody.indexOf('const events = [')))
  .matchAll(/'([A-Za-z]+)'/g)].map((m) => m[1]);
const messageBlock = envBody.slice(envBody.indexOf('const messages = {'));
const messages = objectAfter(messageBlock.replace('const messages = {', 'const messages = {'), 'messages');
const events = eventIds.map((id) => ({ id, message: messages[id] || id }));

dump('environment.json', JSON.stringify({
  // The sky and fog the web renderer actually applies each frame (js/renderer3d.js draw(), "ENVIRONMENT"):
  // it overrides the atmosphere profile's sky and fog colours with these.
  skyDay: '#8ccde5', skyHarmattan: '#bdb9aa', skyRain: '#9db0ba', skyNight: '#45638f', skyNightRain: '#38506e',
  fogNight: '#5a78a3', fogNightRain: '#445b78',
  fogPhone: { clearNear: 38, clearFar: 105, harmattanNear: 16, harmattanFar: 70, rainNear: 30, rainFar: 92 },
  fogHigh: { clearNear: 60, clearFar: 195, harmattanNear: 20, harmattanFar: 100, rainNear: 48, rainFar: 160 },
  // js/renderer3d.js buildWorld(): hemisphere light 0xeaf7ff / 0x6d5d4a at 1.7, sun 0xfff1d6 at 2.5 from (-8, 14, 5).
  hemiSky: '#eaf7ff', hemiGround: '#6d5d4a', hemiBase: 1.7, sun: '#fff1d6', sunBase: 2.5, sunFrom: [-8, 14, 5],
  // js/KanoAtmosphere.js createWeatherParticles() and createPuddles().
  rainCountPhone: 120, rainCountHigh: 200, rainColor: '#dcecf6', rainOpacity: 0.36, rainSpeedMin: 9, rainSpeedMax: 16, rainLengthMin: 0.5, rainLengthMax: 1.1,
  dustCountPhone: 100, dustCountHigh: 190, dustColor: '#d8c6a1', dustOpacity: 0.32,
  puddleLoop: 200, puddleY: 0.085, mudColor: '#5e4328', mudOpacity: 0.78,
  // js/game.js updateEnvironment(): one street event every 72-104 s, lasting 18-28 s. Clock: (408 + seconds * 1.1) mod 1440.
  eventGapMin: 72, eventGapMax: 104, eventLengthMin: 18, eventLengthMax: 28, clockStartMinutes: 408, clockMinutesPerSecond: 1.1,
  events, times, seasons,
}, null, 1));

// Road, roadside and building layout: js/renderer3d.js buildWorld(), buildRoadsideProps(), buildKanoRoadsideSet(), street lights.
// The web world scrolls toward the camera along -Z; Unity drives forward along +Z, so every z below is the distance ahead.
dump('world.json', JSON.stringify({
  road: {
    width: 10, laneWidth: 3, shoulderWidth: 2.7, shoulderX: 6.35, kerbX: 4.86, kerbStep: 2.9, kerbLength: 2.84, kerbHeight: 0.16,
    dashX: 1.8, dashStep: 8.5, dashLength: 3.4, dashWidth: 0.095, dividerX: 6.34, dividerPitch: 2.4, pullOverOffset: 2.35, keepInsideX: 4.5,
    asphaltColor: '#343c43', groundColor: '#a59a78', shoulderColor: '#9c9d9e', kerbColor: '#cdcbc3', dashColor: '#e8e0c8', dividerColor: '#bfc1bd',
  },
  buildings: {
    spacingPhone: 14, spacingHigh: 9, firstZ: 8, xBase: 9, xStep: 2.8, heightBase: 2.2, heightStep: 0.7,
    keys: ['industrialBuilding', 'buildingFlatA', 'buildingFlatD', 'buildingFlatR', 'building'],
  },
  trees: { file: 'world/props/trees-natural.glb', fitHeight: 6.2, xBase: 12.7, xAlt: 0.65, spacingPhone: 46, spacingHigh: 26, firstZ: 20, scaleBase: 0.78, scaleStep: 0.11 },
  props: {
    types: ['marketStall', 'bench', 'busStop', 'trafficLight', 'stopSign'], stallKeys: ['marketStallVeg', 'marketStallFish', 'marketStallPots', 'marketStallMeat1', 'marketStallMeat2'],
    xStallAndStop: 7.05, xOther: 7.2, firstZ: 35, spacingPhone: 75, spacingHigh: 44, yawDegrees: 5.7,
  },
  streetLights: { key: 'roadlight', x: 7.6, perSidePhone: 6, perSideHigh: 8, loopLength: 245, firstZ: 24, height: 4.1 },
  chunkLength: 100, chunksAhead: 2, chunksBehind: 1,
}, null, 1));

// Passenger, stop and traffic rules: js/game.js (spawnZone, moveZones, pickup, drop, spawnTraffic, moveTraffic, hit, hitPothole).
const lengths = objectAfter(game, 'TRAFFIC_COLLISION_LENGTH');
const widths = objectAfter(game, 'TRAFFIC_COLLISION_WIDTH');
const stopNames = [...game.match(/const KANO_KEKE_STOP_NAMES = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
dump('play.json', JSON.stringify({
  metresPerDepth: 88,   // js/renderer3d.js syncZones(): a stop at "depth" 1 is 88 m ahead
  initialZones: 5, initialFirstDepth: 0.52, initialDepthStep: 0.15, spawnDepthMin: 1.05, spawnDepthMax: 1.30, removeBehindDepth: -0.08, removeAheadDepth: 1.9,
  interactNear: 0.055, interactFar: 0.19, approachFar: 0.34, alignTolerance: 0.48, potholeAlignTolerance: 0.42,
  potholeImpactDepth: numberConst(game, 'POTHOLE_IMPACT_DEPTH'), potholeContactMin: numberConst(game, 'POTHOLE_CONTACT_MIN'), potholeContactMax: numberConst(game, 'POTHOLE_CONTACT_MAX'),
  stopSpeed: 12, hubStopSpeed: 6.5, hubChance: 0.32, baseCapacity: 5, fuelRefill: 42, refuelCooldown: 3,
  playerHalfLength: numberConst(game, 'PLAYER_KEKE_HALF_LENGTH'), playerHalfWidth: numberConst(game, 'PLAYER_KEKE_HALF_WIDTH'),
  stopNames,
  names: {
    single: ['Malam Musa', 'Hajiya Zainab', 'Amina', 'Bello', 'Fatima', 'Abubakar', 'Student Ali', 'Businessman Sani'],
    group: ['Hajiya Zainab and family', 'Two market traders', 'Three students', 'Malam Musa and his children'],
    large: ['Malam Lawan (large passenger)', 'Hajiya Hauwa (large passenger)'],
    special: 'Aishat & 2-year-old Hibba',
  },
  traffic: {
    types: ['keke', 'car', 'taxi', 'suv', 'motorcycle', 'keke', 'car', 'truck', 'bus'], highTierExtra: ['police', 'karota'],
    sameDirectionSpeed: [16, 34], oncomingSpeed: [24, 43], initialCount: 7, initialFirstDepth: 0.68, initialDepthStep: 0.12, spawnDepthMin: 1.02, spawnDepthMax: 1.34,
    halfLength: Object.entries(lengths).map(([type, value]) => ({ type, value })), halfWidth: Object.entries(widths).map(([type, value]) => ({ type, value })),
    heavy: ['truck', 'bus'],
  },
}, null, 1));
