import * as THREE from 'three';
import { addHijab } from './KanoHijab.js';
import { createGLTFLoader } from './createGLTFLoader.js';
import { fixCharacterPose } from './KanoCharacterPoseFix.js';
import { mergeTexturedByMaterial } from './KanoMergeStaticMeshes.js';
import { mergeFlatSkinnedMeshes } from './KanoSkinnedMerge.js';
import { resolveKanoGlbPath } from './KanoGlbPathResolver.js';
import { polishCharacter, wantsSkinCorrection } from './KanoCharacterPolish.js';

// ============================================================
// KANO LIFE — MODEL MANAGER
// ============================================================

// ============================================================
// MODEL CATALOG
// ============================================================

// Models authored lengthwise along X (not Z) need a quarter turn so their front points down the road.
const MODEL_YAW_FIX = {
  'vehicles/special/truck-bedford.glb': -Math.PI / 2,
  'vehicles/special/city-bus-nagoya.glb': Math.PI / 2,
  'vehicles/special/truck-box.glb': Math.PI,
  // The market places a stall so that its front faces the road; this stall's decorated front is built the other way round.
  'world/market/market-stall-food.glb': Math.PI,
};

const CATALOG = {
  keke: [
    'vehicles/keke/keke-5.glb',
    'vehicles/keke/keke-4.glb',
    'vehicles/keke/keke-3.glb',
    'vehicles/keke/keke-1.glb',
    'vehicles/keke/keke-2.glb',
    'vehicles/keke/keke-6.glb',
    'vehicles/keke/keke-7.glb',
    'vehicles/keke/keke-8.glb',
  ],

  car: [
    'vehicles/cars/quaternius_cc0-normal-car-1190.glb',
    'vehicles/cars/lowpoly_bmw_e36_m3.glb',
    'vehicles/cars/2006_kia_ceed.glb',
    'vehicles/cars/2005_chrysler_300.glb',
    'vehicles/cars/1979_chevrolet_impala.glb',
  ],

  taxi: [
    'vehicles/cars/2006_kia_ceed.glb',
    'vehicles/cars/quaternius_cc0-normal-car-1190.glb',
    'vehicles/cars/lowpoly_bmw_e36_m3.glb',
  ],

  suv: [
    'vehicles/cars/quaternius_cc0-suv-1402.glb',
    'vehicles/cars/2002_dodge_ram_2500.glb',
    'world/props/SUV.glb',
    'vehicles/cars/asphalt_8_-_nissan_juke_nismo.glb',
  ],

  truck: [
    'vehicles/special/truck-bedford.glb',
    'vehicles/special/truck-fuel-tanker.glb',
    'vehicles/special/truck-box.glb',
    'vehicles/special/truck-psx.glb',
    'vehicles/special/lorry.glb',
    'vehicles/cars/quaternius_cc0-truck-1449.glb',
    'vehicles/cars/peterbilt_352.glb',
    'vehicles/cars/volvo_fh.glb',
    'vehicles/cars/volvo_fh_cement_truck.glb',
    'vehicles/cars/2002_dodge_ram_2500.glb',
  ],

  // No usable bus model ships yet (the old bus.glb rendered black; the current
  // file is an auto-rickshaw; the only truck is a food truck). Empty on purpose:
  // buses use the built-in shape until a proper .glb is added here.
  bus: [
    'vehicles/special/city-bus-nagoya.glb',
    'vehicles/special/city_bus.glb',
    'vehicles/special/delivery_bus.glb',
  ],

  truckTanker: ['vehicles/special/truck-fuel-tanker.glb'],
  truckBox: ['vehicles/special/truck-box.glb'],
  busB: ['vehicles/special/city_bus.glb'],
  busC: ['vehicles/special/city-bus-nagoya.glb'],

  motorcycle: [
    'vehicles/special/bajaj-pulsar.glb',
    'vehicles/special/bajaj-avenger.glb',
    'vehicles/special/motorcycle-sport.glb',
    // okada.glb and motorcycle.glb are pedal bicycles, so they are never used as a motorbike.
  ],

  police: [
    'world/props/Police-Car.glb',
    'vehicles/cars/2006_kia_ceed.glb',
  ],

  karota: [
    'vehicles/special/karota-truck.glb', // your police_truck.glb, thinned to ~10k triangles (scripts/decimate-glb.py)
    'vehicles/special/karota.glb',
  ],

  ambulance: [
    'vehicles/special/ambulance.glb',
  ],

  // Light models first (about 2-3k triangles). The hijab_muslim_woman GLBs are
  // about 38k triangles with 14 materials each and a T-pose (arms held out), which is
  // too heavy to draw several times in a phone keke, so they are the last resort.
  passenger: [
    'characters/passengers/Man.glb',
    'characters/passengers/man-2.glb',
    'characters/passengers/Man in Suit.glb',
    'characters/passengers/women_in_hijab.glb',
    'characters/passengers/hijab-muslim-woman.glb',
  ],

  passengerWoman: [
    'characters/passengers/female.glb',
    'characters/passengers/hijab-muslim-woman.glb',
    'characters/passengers/hijab-muslim-woman-2.glb',
    'characters/passengers/women_in_hijab.glb',
  ],

  passengerMan: [
    'characters/passengers/Man.glb',
    'characters/passengers/man-2.glb',
    'characters/pedestrians/Man-Long-Sleeves.glb',
  ],

  passengerVIP: [
    'characters/passengers/Man in Suit.glb',
    'characters/passengers/Man-fjHyMd5Wxw.glb',
    'characters/passengers/handsome_man_in_casual_clothes_in_a-pose_86.glb',
  ],

  karotaOfficer: [
    'characters/officers/karota-officer-khaki.glb', // your Karota.glb, thinned from 96k to 10k triangles and put in metres
    'characters/officers/karota-officer.glb',
    'characters/pedestrians/police_man.glb',
    'characters/pedestrians/police-man.glb',
  ],

  security: [
    'characters/pedestrians/Man in Long Sleeves.glb',
    'characters/pedestrians/police_man.glb',
    'characters/passengers/Man.glb',
  ],

  pedestrian: [
    // pedestrian.glb is a 50 KB woman model whose geometry is 9.7 m deep, so the size check
    // rejects it on every start. It is left out so a first visit does not download it for nothing.
    'characters/pedestrians/Man in Long Sleeves.glb',
    'characters/pedestrians/low_poly_people_free_sample_pack.glb',
    'characters/pedestrians/hi_guys.glb',
    'characters/pedestrians/passenger.glb',
  ],

  pedestrianWoman: [
    'characters/passengers/female.glb',
    'characters/passengers/hijab-muslim-woman.glb',
    'characters/passengers/hijab-muslim-woman-2.glb',
    'characters/passengers/women_in_hijab.glb',
  ],

  // Kano variants of the street people: a hijab woman (her own model) and a man in Hausa kaftan and cap.
  hijabWomanA: [
    'characters/pedestrians/hijab-woman-a.glb',
    'characters/pedestrians/muslim-girl-lite.glb',
    'characters/passengers/female.glb',
  ],

  hijabWomanB: ['characters/pedestrians/hijab-woman-b.glb'],
  hijabWomanC: ['characters/pedestrians/hijab-woman-c.glb'],
  goat: ['world/animals/goat.glb'],
  cow: ['world/animals/cow.glb'],
  chicken: ['world/animals/chicken.glb'],
  electricPole: ['world/props/electric-pole.glb'],

  marketStallVeg: ['world/market/market-stall-veg.glb'],
  marketStallFish: ['world/market/market-stall-fish.glb'],
  marketStallPots: ['world/market/market-stall-pots.glb'],
  marketStallMeat1: ['world/market/market-stall-meat1.glb'],
  marketStallMeat2: ['world/market/market-stall-meat2.glb'],
  marketStallFood: ['world/market/market-stall-food.glb'], // your roadside_food_stall.glb: 600 triangles, one material (scripts/atlas-glb.py)

  fuelStation: ['world/props/fuel-station-shell.glb'],

  mosque: ['world/landmarks/mosque-stylized.glb'],
  shoppingMall: ['world/landmarks/shopping-mall.glb'],
  shopfrontKirana: ['world/landmarks/shopfront-kirana.glb'],

  wheelbarrow: [
    'vehicles/special/wheelbarrow-lite.glb',
  ],

  hausaMan: [
    'characters/pedestrians/Man in Long Sleeves.glb',
  ],
  // Your native Hausa man, posed with one hand up flagging the keke, and the shaped-figure woman.
  hausaFlagger: ['characters/pedestrians/hausa-man-flagging.glb'],
  womanShaped: ['characters/pedestrians/woman-shaped.glb'],

  building: [
    // Flat-roof blocks first: the stock pitched green roofs do not read as Kano.
    'world/buildings-suburban/building-type-p.glb',
    'world/buildings-suburban/building-type-d.glb',
    'world/buildings-suburban/building-type-e.glb',
    'world/buildings-suburban/building-type-f.glb',
    'world/buildings-suburban/building-type-g.glb',
    'world/buildings-suburban/building-type-h.glb',
    'world/buildings-suburban/building-type-i.glb',
    'world/buildings-suburban/building-type-j.glb',
    'world/buildings-suburban/building-type-k.glb',
    'world/buildings-suburban/building-type-l.glb',
    'world/buildings-suburban/building-type-m.glb',
    'world/buildings-suburban/building-type-n.glb',
    'world/buildings-suburban/building-type-o.glb',
    'world/buildings-suburban/building-type-p.glb',
    'world/buildings-suburban/building-type-q.glb',
    'world/buildings-suburban/building-type-r.glb',
    'world/buildings-suburban/building-type-s.glb',
    'world/buildings-suburban/building-type-t.glb',
    'world/buildings-suburban/building-type-u.glb',
  ],

  // Extra flat-roof shapes so a street is not one building repeated (picked round-robin by getInstance).
  buildingFlatQ: ['world/buildings-suburban/building-type-q.glb'],
  buildingFlatA: ['world/buildings-industrial/building-a.glb'],
  buildingFlatD: ['world/buildings-industrial/building-d.glb'],
  buildingFlatR: ['world/buildings-industrial/building-r.glb'],

  industrialBuilding: [
    'world/buildings-industrial/building-o.glb',
    'world/buildings-industrial/building-a.glb',
    'world/buildings-industrial/building-b.glb',
    'world/buildings-industrial/building-c.glb',
    'world/buildings-industrial/building-d.glb',
    'world/buildings-industrial/building-e.glb',
    'world/buildings-industrial/building-f.glb',
    'world/buildings-industrial/building-g.glb',
    'world/buildings-industrial/building-h.glb',
    'world/buildings-industrial/building-i.glb',
    'world/buildings-industrial/building-j.glb',
    'world/buildings-industrial/building-k.glb',
    'world/buildings-industrial/building-l.glb',
    'world/buildings-industrial/building-m.glb',
    'world/buildings-industrial/building-n.glb',
    'world/buildings-industrial/building-o.glb',
    'world/buildings-industrial/building-p.glb',
    'world/buildings-industrial/building-q.glb',
    'world/buildings-industrial/building-r.glb',
    'world/buildings-industrial/building-s.glb',
    'world/buildings-industrial/building-t.glb',
  ],

  flyover: [
    'world/roads/kano_urban_flyover.glb',
    'world/roads/kai_tak_flyovers.glb',
    'world/roads/kowloon_bay_flyovers.glb',
  ],

  roadlight: [
    'world/roads/light-square.glb',
    'world/roads/light-curved.glb',
    'world/roads/light-square-double.glb',
    'world/roads/light-curved-double.glb',
    'world/roads/electricity-pole-single.glb',
    'world/roads/electricity-pole.glb',
    'world/roads/electricity-pole-wide.glb',
  ],

  cone: [
    'world/roads/construction-cone.glb',
    'world/roads/construction-barrier.glb',
    'world/props/Cone.glb',
  ],

  // Only models that read as road damage: the grass and paving-tile ground scans looked like green patches on the tarmac.
  dirtmound: [
    'environment/ground/photoscan_-_pothole_1.glb',
    'environment/ground/manhole_cover_on_broken_asphalt_road.glb',
  ],

  bench: [
    'world/props/Bench.glb',
  ],

  busStop: [
    'vehicles/special/keke_station.glb', // your own shelter model (was unused)
  ],

  trafficLight: [
    'world/props/Traffic-Light.glb',
    'world/roads/traffic-light.glb',
  ],

  stopSign: [
    'world/props/Stop-sign.glb',
    'world/roads/road-sign-stop.glb',
  ],

  marketStall: [],
};

// ============================================================
// MODEL DIMENSIONS
// ============================================================

const PEOPLE_AND_VEHICLE_TRIANGLE_CAP = 12000;
const MAX_TRIANGLES_BY_KEY = {};
for (const k of [
  'keke', 'car', 'taxi', 'suv', 'truck', 'bus', 'motorcycle', 'police', 'karota', 'ambulance',
  'passenger', 'passengerWoman', 'passengerMan', 'passengerVIP', 'security', 'karotaOfficer',
  'pedestrian', 'pedestrianWoman', 'hijabWomanA', 'hijabWomanB', 'hijabWomanC', 'hausaMan', 'hausaFlagger', 'womanShaped',
]) MAX_TRIANGLES_BY_KEY[k] = PEOPLE_AND_VEHICLE_TRIANGLE_CAP;
MAX_TRIANGLES_BY_KEY.truck = 14000; // the lorry model is about 13.3k triangles and appears rarely

const STATIC_MERGE_KEYS = new Set([
  'keke', 'car', 'taxi', 'suv', 'truck', 'bus', 'motorcycle', 'police', 'karota', 'ambulance',
  'building', 'industrialBuilding', 'mosque', 'shoppingMall', 'shopfrontKirana', 'fuelStation', 'roadlight', 'trafficLight', 'stopSign', 'cone', 'flyover',
]);

const TARGET_HEIGHT = {
  keke: 1.62,
  car: 1.4,
  taxi: 1.4,
  suv: 1.65,
  truck: 2.35,
  truckTanker: 2.5,
  truckBox: 2.6,
  busB: 2.55,
  busC: 2.55,
  bus: 2.55,
  motorcycle: 1.25,
  police: 1.45,
  karota: 1.7,
  ambulance: 1.65,

  passenger: 1.7,
  passengerWoman: 1.7,
  hijabWomanA: 1.62,
  hijabWomanB: 1.62,
  hijabWomanC: 1.62,
  goat: 0.85,
  cow: 1.45,
  chicken: 0.4,
  electricPole: 8.4,
  hausaMan: 1.74,
  hausaFlagger: 1.78,
  womanShaped: 1.68,
  passengerMan: 1.75,
  passengerVIP: 1.8,

  security: 1.75,
  pedestrian: 1.7,
  pedestrianWoman: 1.7,

  building: 4.5,
  buildingFlatQ: 4.5,
  industrialBuilding: 5.2,
  buildingFlatA: 5.2,
  buildingFlatD: 5.2,
  buildingFlatR: 5.2,
  flyover: 5.8,
  roadlight: 4.2,

  cone: 0.75,
  wheelbarrow: 1.0,
  mosque: 24,
  shoppingMall: 9,
  shopfrontKirana: 5.5,
  fuelStation: 2.1,
  marketStallVeg: 2.2,
  marketStallFish: 2.2,
  marketStallPots: 2.2,
  marketStallMeat1: 1.9,
  marketStallMeat2: 1.9,
  marketStallFood: 2.2,
  dirtmound: 1.1,
  bench: 0.72,
  busStop: 3.0,
  trafficLight: 3.8,
  stopSign: 2.1,
  marketStall: 2.45,
};


const PAINTED_WALL_MAPS = new Map();
/** Copy of a building colour map where dark neutral texels (charcoal floors/trim) become warm painted wall. */
function paintedWallMap(map, toneIndex, tone) {
  try {
    const key = `${map.uuid}:${toneIndex}`;
    if (PAINTED_WALL_MAPS.has(key)) return PAINTED_WALL_MAPS.get(key);
    const img = map.image;
    const w = img?.width || img?.videoWidth;
    const h = img?.height || img?.videoHeight;
    if (!w || !h || typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    const px = data.data;
    const pr = tone[0] * 0.78 * 255, pg = tone[1] * 0.78 * 255, pb = tone[2] * 0.78 * 255;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i], g = px[i + 1], b = px[i + 2];
      const lum = r * 0.3 + g * 0.59 + b * 0.11;
      if (lum < 110 && Math.abs(b - r) < 28 && Math.abs(g - r) < 28) {
        const k = 0.55 + lum / 110 * 0.45; // keep a little of the original shading
        px[i] = pr * k; px[i + 1] = pg * k; px[i + 2] = pb * k;
      }
    }
    ctx.putImageData(data, 0, 0);
    const tex = map.clone();
    tex.image = canvas;
    tex.needsUpdate = true;
    PAINTED_WALL_MAPS.set(key, tex);
    return tex;
  } catch {
    return null;
  }
}

const BUILDING_VARIANTS = {
  building: ['buildingFlatQ'],
  passengerWoman: ['hijabWomanA', 'hijabWomanB', 'hijabWomanC', 'womanShaped'],
  pedestrianWoman: ['hijabWomanB', 'hijabWomanA', 'womanShaped', 'hijabWomanC'],
  pedestrian: ['hausaFlagger', 'hausaMan'],
  passengerMan: ['hausaMan', 'hausaFlagger'],
  industrialBuilding: ['buildingFlatA', 'buildingFlatD', 'buildingFlatR'],
};

const UPRIGHT_KEYS = new Set([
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
  'buildingFlatQ',
  'industrialBuilding',
  'buildingFlatA',
  'buildingFlatD',
  'buildingFlatR',
  'flyover',
  'roadlight',
  'cone',
  'dirtmound',
  'bench',
  'busStop',
  'trafficLight',
  'stopSign',
  'marketStall',
]);

// ============================================================
// MODEL ASSET AUDIT
// ============================================================

const MODEL_ASSET_AUDIT = new Map();

function auditId(key, relativePath) {
  return `${key}::${relativePath}`;
}

function safeErrorMessage(error) {
  if (typeof error === 'string') return error;

  return (
    error?.message ||
    error?.statusText ||
    'Unknown model loading error'
  );
}

function classifyFailure(error) {
  if (error?.failureType) return error.failureType;

  const status = Number(
    error?.httpStatus ?? error?.status,
  );

  if (status === 404) return 'http_404';

  if (Number.isFinite(status) && status >= 400) {
    return 'http_error';
  }

  const message = safeErrorMessage(error).toLowerCase();

  if (
    /failed to fetch|network|load failed|err_network|connection/.test(
      message,
    )
  ) {
    return 'network_error';
  }

  if (
    /parse|json|gltf|glb|buffer|unexpected token|magic/.test(
      message,
    )
  ) {
    return 'parse_error';
  }

  return 'load_error';
}

export function auditModelStart(
  key,
  relativePath,
  url,
) {
  const now = Date.now();

  const record = {
    key,
    path: relativePath,
    assetPath: relativePath,
    url,
    status: 'loading',
    failureType: null,
    error: null,
    httpStatus: null,
    startedAt: now,
    finishedAt: null,
    durationMs: null,
    meshCount: 0,
    dimensions: null,
  };

  MODEL_ASSET_AUDIT.set(
    auditId(key, relativePath),
    record,
  );

  return record;
}

export function auditModelSuccess(
  key,
  relativePath,
  url,
  gltf,
  httpStatus = null,
) {
  const record =
    MODEL_ASSET_AUDIT.get(
      auditId(key, relativePath),
    ) ||
    auditModelStart(
      key,
      relativePath,
      url,
    );

  let meshCount = 0;

  gltf?.scene?.traverse((object) => {
    if (object.isMesh) meshCount += 1;
  });

  record.status = 'loaded';
  record.error = null;
  record.failureType = null;
  record.httpStatus = httpStatus;
  record.meshCount = meshCount;
  record.finishedAt = Date.now();

  record.durationMs = Math.max(
    0,
    record.finishedAt - record.startedAt,
  );

  return record;
}

export function auditModelFailure(
  key,
  relativePath,
  url,
  error,
  httpStatus = null,
) {
  const record =
    MODEL_ASSET_AUDIT.get(
      auditId(key, relativePath),
    ) ||
    auditModelStart(
      key,
      relativePath,
      url,
    );

  const embeddedStatus = Number(
    error?.httpStatus ?? error?.status,
  );

  const resolvedStatus = Number.isFinite(embeddedStatus)
    ? embeddedStatus
    : Number.isFinite(Number(httpStatus))
      ? Number(httpStatus)
      : null;

  record.status = 'failed';
  record.httpStatus = resolvedStatus;
  record.failureType = classifyFailure(error);
  record.error = safeErrorMessage(error);
  record.finishedAt = Date.now();

  record.durationMs = Math.max(
    0,
    record.finishedAt - record.startedAt,
  );

  return record;
}

export function auditModelRejected(
  key,
  relativePath,
  url,
  reason,
  dimensions = null,
  httpStatus = null,
) {
  const record =
    MODEL_ASSET_AUDIT.get(
      auditId(key, relativePath),
    ) ||
    auditModelStart(
      key,
      relativePath,
      url,
    );

  record.status = 'rejected';
  record.failureType = 'invalid_dimensions';

  record.error =
    typeof reason === 'string'
      ? reason
      : safeErrorMessage(reason);

  record.dimensions = dimensions;
  record.httpStatus = httpStatus;
  record.finishedAt = Date.now();

  record.durationMs = Math.max(
    0,
    record.finishedAt - record.startedAt,
  );

  return record;
}

export function getModelAssetAuditReport() {
  const attemptedAssets = [
    ...MODEL_ASSET_AUDIT.values(),
  ].map((record) => ({ ...record }));

  const unconfiguredAssets = Object.entries(CATALOG)
    .filter(
      ([, paths]) =>
        !Array.isArray(paths) || paths.length === 0,
    )
    .map(([key]) => ({
      key,
      path: '',
      assetPath: '',
      url: null,
      status: 'unconfigured',
      failureType: 'no_configured_paths',
      error:
        'No candidate model asset paths are configured for this category.',
      httpStatus: null,
      startedAt: null,
      finishedAt: null,
      durationMs: null,
      meshCount: 0,
      dimensions: null,
    }));

  const assets = [
    ...attemptedAssets,
    ...unconfiguredAssets,
  ].sort((a, b) => {
    const keyCompare = String(a.key).localeCompare(
      String(b.key),
    );

    if (keyCompare !== 0) return keyCompare;

    return String(a.path).localeCompare(
      String(b.path),
    );
  });

  const count = (status) =>
    assets.filter(
      (asset) => asset.status === status,
    ).length;

  return {
    total: assets.length,
    loaded: count('loaded'),
    failed: count('failed'),
    rejected: count('rejected'),
    loading: count('loading'),
    unconfigured: count('unconfigured'),
    attempted: attemptedAssets.length,
    assets,
    generatedAt: new Date().toISOString(),
  };
}

export function printModelAssetAuditReport() {
  const report = getModelAssetAuditReport();

  console.groupCollapsed(
    '[ModelManager] Model asset audit',
  );

  console.table({
    total: report.total,
    attempted: report.attempted,
    loaded: report.loaded,
    failed: report.failed,
    rejected: report.rejected,
    loading: report.loading,
    unconfigured: report.unconfigured,
  });

  if (report.assets.length) {
    console.table(
      report.assets.map((asset) => ({
        key: asset.key,
        path: asset.path || '(not configured)',
        status: asset.status,
        failureType: asset.failureType || '',
        httpStatus: asset.httpStatus ?? '',
        durationMs: asset.durationMs ?? '',
        error: asset.error || '',
      })),
    );
  }

  console.groupEnd();

  return report;
}

// ============================================================
// MATERIAL REPAIR
// ============================================================

function repairMaterials(root) {
  root.traverse((object) => {
    if (!object.isMesh || !object.material) return;

    object.castShadow = false;
    object.receiveShadow = false;

    const materials = Array.isArray(object.material)
      ? object.material
      : [object.material];

    for (const material of materials) {
      if (!material) continue;

      // Preserve the material side authored in the GLB. GLTFLoader already
      // maps doubleSided=true to THREE.DoubleSide and otherwise uses the normal
      // front-face material. Forcing every imported mesh to DoubleSide disables
      // back-face culling across nearly the entire model catalogue on phones.
      // Keep the existing low-opacity repair, and request a program update only
      // when that repair actually changes material transparency.
      if (
        Number.isFinite(material.opacity) &&
        material.opacity < 0.12
      ) {
        material.opacity = 0.85;
        material.transparent = true;
        material.needsUpdate = true;
      }
    }
  });
}

// ============================================================
// RESOURCE MANAGEMENT
// ============================================================

function disposeModelResources(roots) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();

  for (const root of roots) {
    root?.traverse((object) => {
      if (
        object.geometry &&
        !geometries.has(object.geometry)
      ) {
        geometries.add(object.geometry);
        object.geometry.dispose();
      }

      const materialList = Array.isArray(object.material)
        ? object.material
        : object.material
          ? [object.material]
          : [];

      for (const material of materialList) {
        if (
          !material ||
          materials.has(material)
        ) {
          continue;
        }

        materials.add(material);

        for (const value of Object.values(material)) {
          if (
            value?.isTexture &&
            !textures.has(value)
          ) {
            textures.add(value);
            value.dispose();
          }
        }

        material.dispose();
      }
    });
  }
}

// Several keys share one file (a woman model is the fallback for three different people): download each file once.
const FETCH_ONCE = new Map();

// Slow connections: about fifty model files used to start downloading in the same moment and share a thin link
// equally, so the player's own keke arrived behind goats and market stalls. Now the keke goes first and only a few
// files download at a time; the rest wait in the order they were asked for.
const GLB_PARALLEL = 4;
const GLB_SLOT_TIMEOUT_MS = 40000; // a stalled download never holds a place in the queue longer than this
const glbWaiting = [];
let glbActive = 0;
let glbSeq = 0;
// 0 = the player's keke,
// 1 = the street itself (buildings, road pieces, signs, lights, benches),
// 2 = the people and stalls on it (pedestrians, passengers, market stalls, police car),
// 3 = everything that can arrive a little later (animals, landmarks, traffic and special vehicles, trees, manhole).
// A slow link used to fetch about 4.5 MB of people and stalls before the first building, so the street stayed bare.
function glbRank(url) {
  if (/\/vehicles\/keke\/keke-\d+\.glb/.test(url)) return 0;
  if (/\/(?:world\/animals|world\/landmarks|vehicles\/special|vehicles\/cars)\/|\/props\/trees|\/ground\/manhole/.test(url)) return 3;
  if (/\/world\/(?:buildings[^/]*|roads)\/|\/props\/(?:Traffic-Light|Stop-sign|Bench|electric-pole|Cone)\.glb/i.test(url)) return 1;
  return 2;
}
const GLB_OTHERS_BEFORE_KEKE = 1; // until the keke is in, everything else shares one place so the keke is never starved
let glbOthersActive = 0;
let glbKekeActive = 0; // keke downloads running right now
const GLB_KEKE_GRACE_MS = 25000; // if no keke is asked for within this long, stop holding the others back
let glbKekeDone = false;
let glbFirstAt = 0;
// Lets other systems (the radio) wait politely while the street's models are still arriving on a slow link.
if (typeof window !== 'undefined') window.__kanoGlbState = () => ({ busy: glbActive + glbWaiting.length, started: glbFirstAt > 0 });
// Lets index.html keep the life/career script downloads out of the way of the player's keke on a slow link:
// done = the keke has arrived (or its download gave up), started = the first model has been requested.
if (typeof window !== 'undefined') window.__kanoKekeState = () => ({ done: glbKekeDone, started: glbFirstAt > 0 });
// The radio is a few kilobytes a second but has to arrive before anything is heard. On a thin link four scenery models
// shared the line with it and a station stayed silent for minutes. While the radio's first seconds are loading, no new
// scenery download starts (the keke is never held). It ends when the radio can play, and at the latest 25 s after the
// keke has arrived. One use per page load.
const GLB_RADIO_HOLD_MS = 25000;
let glbHoldArmed = false;
let glbHoldSpent = false;
let glbHoldUntil = 0;
function glbStartHold() {
  if (!glbHoldArmed || glbHoldSpent || glbHoldUntil) return;
  glbHoldUntil = Date.now() + GLB_RADIO_HOLD_MS;
  const timer = setTimeout(() => window.__kanoGlbRelease && window.__kanoGlbRelease(), GLB_RADIO_HOLD_MS + 50);
  if (timer && typeof timer.unref === 'function') timer.unref();
}
if (typeof window !== 'undefined') {
  window.__kanoGlbHold = () => {
    if (glbHoldSpent) return;
    glbHoldArmed = true;
    if (glbKekeDone || glbFirstAt === 0) glbStartHold();
  };
  window.__kanoGlbRelease = () => {
    glbHoldSpent = true;
    glbHoldArmed = false;
    glbHoldUntil = 0;
    glbPump();
  };
}
function glbPump() {
  if (!glbFirstAt) glbFirstAt = Date.now();
  while (glbActive < GLB_PARALLEL && glbWaiting.length) {
    glbWaiting.sort((a, b) => a.rank - b.rank || a.seq - b.seq);
    const next = glbWaiting[0];
    // While the keke itself is downloading nothing else starts: on a thin link every other file takes a share of it.
    if (next.rank > 0 && glbKekeActive > 0) break;
    if (next.rank > 0 && glbHoldUntil && Date.now() < glbHoldUntil) break;
    if (next.rank > 0 && !glbKekeDone && Date.now() - glbFirstAt < GLB_KEKE_GRACE_MS && glbOthersActive >= GLB_OTHERS_BEFORE_KEKE) break;
    glbWaiting.shift();
    glbActive += 1;
    if (next.rank > 0) glbOthersActive += 1; else glbKekeActive += 1;
    next.start();
  }
}
function withGlbSlot(url, job) {
  return new Promise((resolve, reject) => {
    glbWaiting.push({
      rank: glbRank(url),
      seq: glbSeq++,
      start() {
        const self = this;
        let released = false;
        let timer = 0;
        const release = () => {
          if (released) return;
          released = true;
          clearTimeout(timer);
          glbActive -= 1;
          if (self.rank > 0) glbOthersActive -= 1; else { glbKekeDone = true; glbKekeActive -= 1; glbStartHold(); }
          glbPump();
        };
        timer = setTimeout(release, GLB_SLOT_TIMEOUT_MS);
        if (timer && typeof timer.unref === 'function') timer.unref();
        let run;
        try { run = Promise.resolve(job()); } catch (error) { run = Promise.reject(error); }
        run.then(resolve, reject).then(release, release);
      },
    });
    glbPump();
  });
}

function fetchOnce(rawUrl) {
  const url = new URL(rawUrl, (typeof document !== 'undefined' && document.baseURI) || location.href).href;
  let pending = FETCH_ONCE.get(url);
  if (!pending) {
    pending = withGlbSlot(url, () => fetch(url, { credentials: 'same-origin', priority: ['high', 'auto', 'auto', 'low'][glbRank(url)] })
      .then(async (r) => ({ ok: r.ok, status: r.status, statusText: r.statusText, url: r.url, headers: r.headers, buffer: r.ok ? await r.arrayBuffer() : null })))
      .catch((error) => { FETCH_ONCE.delete(url); throw error; });
    FETCH_ONCE.set(url, pending);
    pending.then((r) => { if (!r.ok) FETCH_ONCE.delete(url); });
  }
  return pending;
}

if (typeof window !== 'undefined') window.__kanoFetchOnce = fetchOnce;

function parseGLTF(loader, arrayBuffer, resourcePath) {
  if (typeof loader.parseAsync === 'function') {
    return loader.parseAsync(
      arrayBuffer,
      resourcePath,
    );
  }

  return new Promise((resolve, reject) => {
    loader.parse(
      arrayBuffer,
      resourcePath,
      resolve,
      reject,
    );
  });
}

function createHttpError(response, url) {
  const error = new Error(
    `HTTP ${response.status}${
      response.statusText
        ? ` ${response.statusText}`
        : ''
    } while requesting ${url}`,
  );

  error.httpStatus = response.status;

  error.failureType =
    response.status === 404
      ? 'http_404'
      : 'http_error';

  return error;
}

// ============================================================
// SEATED KEKE DRIVER
//
// The imported vehicle GLB replaces the renderer's fallback
// keke. This rig ensures that the replacement still has a driver
// positioned at the handlebars, inside the passenger cabin.
//
// Its hierarchy follows Renderer3D.animateFallbackDriver():
// driverPivot, arms[].shoulder, arms[].forearm.
//
// No standalone pedestrian is created or moved alongside the
// player's vehicle.
// ============================================================

const DRIVER_RIG_NAME = 'KANO_KEKE_SEATED_DRIVER';
const DRIVER_PIVOT_NAME = 'KANO_KEKE_DRIVER_PIVOT';

const DRIVER_LEFT_SHOULDER_NAME =
  'KANO_KEKE_DRIVER_SHOULDER_LEFT';

const DRIVER_RIGHT_SHOULDER_NAME =
  'KANO_KEKE_DRIVER_SHOULDER_RIGHT';

const DRIVER_LEFT_FOREARM_NAME =
  'KANO_KEKE_DRIVER_FOREARM_LEFT';

const DRIVER_RIGHT_FOREARM_NAME =
  'KANO_KEKE_DRIVER_FOREARM_RIGHT';

function makeDriverMaterial(color, roughness = 0.88) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    side: THREE.DoubleSide,
  });
}

function hasNamedDriver(root) {
  let found = false;

  const driverName =
    /(^|[\s_.-])(driver|rider|chauffeur|human|person)([\s_.-]|$)/i;

  root?.traverse((object) => {
    if (found || !object.name) return;

    if (
      (object.isMesh || object.isSkinnedMesh) &&
      driverName.test(object.name)
    ) {
      found = true;
    }
  });

  return found;
}

function createSeatedKekeDriver() {
  const root = new THREE.Group();

  root.name = DRIVER_RIG_NAME;

  root.userData.proceduralDriver = true;
  root.userData.seated = true;

  const bodyMaterial = makeDriverMaterial(0x2f674e);
  const sleeveMaterial = makeDriverMaterial(0x397457);
  const skinMaterial = makeDriverMaterial(0x70472f);
  const capMaterial = makeDriverMaterial(0x18382e);
  const trouserMaterial = makeDriverMaterial(0x252d32);
  const shoeMaterial = makeDriverMaterial(0x12171b);

  // ----------------------------------------------------------
  // SEATED TORSO PIVOT
  //
  // These coordinates match the cabin position used by
  // Renderer3D.makeKeke().
  // ----------------------------------------------------------

  const driverPivot = new THREE.Group();

  driverPivot.name = DRIVER_PIVOT_NAME;
  driverPivot.position.set(0, 1.18, -0.03);

  root.add(driverPivot);

  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(
      0.16,
      0.2,
      0.46,
      10,
    ),
    bodyMaterial,
  );

  torso.name = 'KANO_KEKE_DRIVER_TORSO';
  torso.position.set(0, 0, 0);

  driverPivot.add(torso);

  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(
      0.055,
      0.065,
      0.10,
      9,
    ),
    skinMaterial,
  );

  neck.name = 'KANO_KEKE_DRIVER_NECK';
  neck.position.set(0, 0.235, -0.065);

  driverPivot.add(neck);

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(
      0.14,
      14,
      12,
    ),
    skinMaterial,
  );

  head.name = 'KANO_KEKE_DRIVER_HEAD';
  head.position.set(0, 0.34, -0.09);
  head.scale.set(0.94, 1.03, 0.97);

  driverPivot.add(head);

  // A Northern Nigerian-style cap.
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(
      0.14,
      0.16,
      0.055,
      12,
    ),
    capMaterial,
  );

  cap.name = 'KANO_KEKE_DRIVER_CAP';
  cap.position.set(0, 0.46, -0.09);

  driverPivot.add(cap);

  // ----------------------------------------------------------
  // SEATED LEGS
  // ----------------------------------------------------------

  for (const side of [-1, 1]) {
    const thigh = new THREE.Mesh(
      new THREE.CapsuleGeometry(
        0.075,
        0.20,
        3,
        7,
      ),
      trouserMaterial,
    );

    thigh.name =
      side < 0
        ? 'KANO_KEKE_DRIVER_LEFT_THIGH'
        : 'KANO_KEKE_DRIVER_RIGHT_THIGH';

    thigh.position.set(
      side * 0.105,
      -0.22,
      -0.13,
    );

    thigh.rotation.x = Math.PI / 2.8;

    driverPivot.add(thigh);

    const shin = new THREE.Mesh(
      new THREE.CapsuleGeometry(
        0.052,
        0.18,
        3,
        7,
      ),
      trouserMaterial,
    );

    shin.name =
      side < 0
        ? 'KANO_KEKE_DRIVER_LEFT_SHIN'
        : 'KANO_KEKE_DRIVER_RIGHT_SHIN';

    shin.position.set(
      side * 0.11,
      -0.47,
      -0.31,
    );

    shin.rotation.x = -0.35;

    driverPivot.add(shin);

    const shoe = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.048, 0.13, 2, 6).rotateX(Math.PI / 2),
      shoeMaterial,
    );

    shoe.position.set(
      side * 0.11,
      -0.57,
      -0.39,
    );

    driverPivot.add(shoe);
  }

  // ----------------------------------------------------------
  // ARTICULATED ARMS
  //
  // Animation code in Renderer3D expects each item to have
  // shoulder and forearm references.
  // ----------------------------------------------------------

  const arms = [];

  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();

    shoulder.name =
      side < 0
        ? DRIVER_LEFT_SHOULDER_NAME
        : DRIVER_RIGHT_SHOULDER_NAME;

    shoulder.position.set(
      side * 0.16,
      0.11,
      -0.02,
    );

    driverPivot.add(shoulder);

    const upperArm = new THREE.Mesh(
      new THREE.CylinderGeometry(
        0.045,
        0.055,
        0.27,
        8,
      ),
      bodyMaterial,
    );

    upperArm.name =
      side < 0
        ? 'KANO_KEKE_DRIVER_LEFT_UPPER_ARM'
        : 'KANO_KEKE_DRIVER_RIGHT_UPPER_ARM';

    upperArm.position.set(
      side * 0.055,
      -0.11,
      -0.09,
    );

    upperArm.rotation.x = -0.35;
    upperArm.rotation.z = side * -0.25;

    shoulder.add(upperArm);

    const forearm = new THREE.Group();

    forearm.name =
      side < 0
        ? DRIVER_LEFT_FOREARM_NAME
        : DRIVER_RIGHT_FOREARM_NAME;

    forearm.position.set(
      side * 0.08,
      -0.21,
      -0.15,
    );

    shoulder.add(forearm);

    const forearmMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(
        0.035,
        0.045,
        0.24,
        8,
      ),
      sleeveMaterial,
    );

    forearmMesh.name =
      side < 0
        ? 'KANO_KEKE_DRIVER_LEFT_FOREARM_MESH'
        : 'KANO_KEKE_DRIVER_RIGHT_FOREARM_MESH';

    forearmMesh.position.y = -0.1;
    forearmMesh.rotation.z = side * 0.25;

    forearm.add(forearmMesh);

    const hand = new THREE.Mesh(
      new THREE.SphereGeometry(
        0.052,
        9,
        8,
      ),
      skinMaterial,
    );

    hand.position.set(
      side * 0.075,
      -0.205,
      -0.24,
    );

    forearm.add(hand);

    arms.push({
      shoulder,
      forearm,
    });
  }

  // ----------------------------------------------------------
  // STEERING HANDLE
  // ----------------------------------------------------------

  const handlebarMaterial = makeDriverMaterial(
    0x667174,
    0.55,
  );

  const handlebar = new THREE.Mesh(
    new THREE.CylinderGeometry(
      0.025,
      0.025,
      0.46,
      8,
    ),
    handlebarMaterial,
  );

  handlebar.name = 'KANO_KEKE_DRIVER_HANDLEBAR';
  handlebar.rotation.z = Math.PI / 2;
  handlebar.position.set(0, -0.015, -0.42);

  driverPivot.add(handlebar);

  for (const side of [-1, 1]) {
    const grip = new THREE.Mesh(
      new THREE.CylinderGeometry(
        0.033,
        0.033,
        0.12,
        8,
      ),
      shoeMaterial,
    );

    grip.rotation.z = Math.PI / 2;

    grip.position.set(
      side * 0.22,
      -0.015,
      -0.42,
    );

    driverPivot.add(grip);
  }

  root.userData.driverPivotName = DRIVER_PIVOT_NAME;

  return root;
}

// ============================================================
// GET ANIMATION PARTS FROM A CLONED DRIVER
// ============================================================

function attachDriverAnimationReferences(instance) {
  const driverRoot = instance.getObjectByName(
    DRIVER_RIG_NAME,
  );

  if (!driverRoot) {
    return false;
  }

  const driverPivot = driverRoot.getObjectByName(
    DRIVER_PIVOT_NAME,
  );

  const leftShoulder = driverRoot.getObjectByName(
    DRIVER_LEFT_SHOULDER_NAME,
  );

  const rightShoulder = driverRoot.getObjectByName(
    DRIVER_RIGHT_SHOULDER_NAME,
  );

  const leftForearm = driverRoot.getObjectByName(
    DRIVER_LEFT_FOREARM_NAME,
  );

  const rightForearm = driverRoot.getObjectByName(
    DRIVER_RIGHT_FOREARM_NAME,
  );

  if (
    !driverPivot ||
    !leftShoulder ||
    !rightShoulder ||
    !leftForearm ||
    !rightForearm
  ) {
    console.warn(
      '[ModelManager] seated driver rig found, but some animation parts are missing.',
    );

    return false;
  }

  // Renderer3D.animateFallbackDriver() already understands
  // this exact data structure.
  instance.userData.driverAnimationParts = {
    driverPivot,

    arms: [
      {
        shoulder: leftShoulder,
        forearm: leftForearm,
      },
      {
        shoulder: rightShoulder,
        forearm: rightForearm,
      },
    ],

    // Imported GLB wheel nodes are not assumed to be Three.js
    // wheel meshes with compatible rotation axes.
    wheels: [],
  };

  instance.userData.hasSeatedDriver = true;

  return true;
}

// ============================================================
// MODEL MANAGER
// ============================================================

function paintFlyoverAtlasAsAsphalt(root) {
  const seen = new Set();
  root.traverse((node) => {
    if (!node.isMesh) return;
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    mats.forEach((material, index) => {
      const map = material?.map;
      const image = map?.image;
      if (!map || !image || seen.has(map) || !(image.width >= 512)) return;
      seen.add(map);
      const w = image.width; const h = image.height;
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0, w, h);
      // Only the road atlas (paving + lawn on the left, asphalt on the right): check the left edge is not asphalt.
      const probe = ctx.getImageData(Math.floor(w * 0.09), Math.floor(h * 0.5), 1, 1).data;
      const lawn = ctx.getImageData(Math.floor(w * 0.28), Math.floor(h * 0.5), 1, 1).data;
      const looksLikeAtlas = lawn[1] > lawn[0] + 15 && lawn[1] > lawn[2] + 15 && probe[0] > 100;
      if (!looksLikeAtlas) return;
      // Re-use the atlas' own plain asphalt (no dashes, no zebra) so the repaint matches the road exactly.
      const src = document.createElement('canvas');
      src.width = w; src.height = h;
      src.getContext('2d').drawImage(canvas, 0, 0);
      // One stretched draw of a clean inset of the atlas' asphalt: no tile joints, so no seam lines.
      const inset = Math.max(6, Math.floor(w * 0.012));
      const sx = Math.floor(w * 0.42) + inset; const sy = Math.floor(h * 0.2) + inset;
      const sw = Math.floor(w * 0.17) - inset * 2; const sh = Math.floor(h * 0.78) - inset * 2;
      ctx.drawImage(src, sx, sy, sw, sh, 0, 0, Math.floor(w * 0.40), h);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = map.colorSpace;
      texture.flipY = map.flipY;
      texture.wrapS = map.wrapS; texture.wrapT = map.wrapT;
      texture.anisotropy = map.anisotropy;
      texture.channel = map.channel;
      material.map = texture;
      material.color?.setScalar?.(0.9); // match the road's lighting
      material.needsUpdate = true;
    });
  });
}

export class ModelManager {
  constructor({
    basePath = '/assets/models/',
    mobile = false,
  } = {}) {
    this.loader = createGLTFLoader();

    this.basePath = basePath.endsWith('/')
      ? basePath
      : `${basePath}/`;

    this.mobile = Boolean(mobile);
    this.cache = new Map();
    this.pending = new Map();
    this.failed = new Set();
    this.disposed = false;
  }

  // ----------------------------------------------------------
  // LOAD MODEL
  // ----------------------------------------------------------

  async load(key) {
    if (this.disposed) return null;

    if (this.cache.has(key)) {
      return this.cache.get(key);
    }

    if (this.pending.has(key)) {
      return this.pending.get(key);
    }

    const catalog = CATALOG[key] || [];

    const task = (async () => {
      for (const requestedPath of catalog) {
        const relativePath = resolveKanoGlbPath(requestedPath);
        const encodedPath = relativePath
          .split('/')
          .map((segment) => encodeURIComponent(segment))
          .join('/');

        const url = `${this.basePath}${encodedPath}`;

        const auditRecord = auditModelStart(
          key,
          relativePath,
          url,
        );

        try {
          const response = await fetchOnce(url);

          auditRecord.httpStatus = response.status;

          if (!response.ok) {
            throw createHttpError(
              response,
              url,
            );
          }

          const arrayBuffer = response.buffer;

          const resourcePath = url.slice(
            0,
            url.lastIndexOf('/') + 1,
          );

          let gltf;

          try {
            gltf = await parseGLTF(
              this.loader,
              arrayBuffer,
              resourcePath,
            );
          } catch (error) {
            if (!error.failureType) {
              error.failureType = 'parse_error';
            }

            error.httpStatus = response.status;

            throw error;
          }

          auditModelSuccess(
            key,
            relativePath,
            url,
            gltf,
            response.status,
          );

          if (this.disposed) {
            disposeModelResources([gltf.scene]);
            return null;
          }

          const source = gltf.scene;

          // People GLBs that ship in a T-pose get their arms lowered once, at load.
          fixCharacterPose(gltf, key, THREE);

          // Fewer draw calls: pieces of a static model that share a material
          // become one mesh (textures kept; wheels and doors stay separate).
          if (STATIC_MERGE_KEYS.has(key)) {
            try { mergeTexturedByMaterial(source); } catch (error) { console.debug('[ModelManager] merge skipped', key, error?.message || error); }
          }

          // One draw call per person instead of one per body piece.
          if (/^(passenger|pedestrian|security|karotaOfficer)/.test(key)) {
            try { mergeFlatSkinnedMeshes(source); } catch (error) { console.debug('[ModelManager] skinned merge skipped', key, error?.message || error); }
          }

          source.updateMatrixWorld(true);

          const originalBox = new THREE.Box3()
            .setFromObject(source);

          const originalSize = originalBox.getSize(
            new THREE.Vector3(),
          );

          const maxSize = Math.max(
            originalSize.x,
            originalSize.y,
            originalSize.z,
          );

          const horizontalSpan = Math.max(
            originalSize.x,
            originalSize.z,
          );

          // A person whose material has no texture and a pure white colour shows up as a white figure; give such bodies warm Kano garment colours.
          if (/^(passenger|pedestrian|hijab|hausa|security)/.test(key)) {
            const garments = [0x1b4d3e, 0x6b2a1f, 0x28336a, 0x7a5a1f];
            let pick = 0;
            source.traverse((node) => {
              if (!node.isMesh) return;
              const mats = Array.isArray(node.material) ? node.material : [node.material];
              for (const m of mats) {
                if (!m?.color || m.map || node.geometry?.attributes?.color) continue;
                if (m.color.r > 0.9 && m.color.g > 0.9 && m.color.b > 0.9) {
                  m.color.setHex(garments[pick % garments.length]);
                  pick += 1;
                }
              }
            });
          }

          const horizontalRatioLimit =
            key === 'flyover'
              ? 100
              : key === 'roadlight'
                ? 24
                : 18;

          const maxDimensionLimit =
            key === 'flyover'
              ? 650
              : 120;

          // Triangle budget: a single oversized model (for example a 48k-triangle
          // car or a 38k-triangle person) can freeze a phone when several appear.
          let sourceTriangles = 0;
          source.traverse((node) => {
            if (!node.isMesh || !node.geometry?.attributes?.position) return;
            const geo = node.geometry;
            sourceTriangles += (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
          });
          const triangleCap = MAX_TRIANGLES_BY_KEY[key] || 0;
          const overTriangleBudget = triangleCap > 0 && sourceTriangles > triangleCap;
          if (overTriangleBudget) {
            console.warn(`[ModelManager] ${url} has ${Math.round(sourceTriangles)} triangles (limit ${triangleCap}); skipped`);
          }

          const invalidDimensions =
            overTriangleBudget ||
            !Number.isFinite(originalSize.x) ||
            !Number.isFinite(originalSize.y) ||
            !Number.isFinite(originalSize.z) ||
            !Number.isFinite(horizontalSpan) ||
            originalSize.y < 0.05 ||
            originalSize.y > 120 ||
            maxSize > maxDimensionLimit ||
            horizontalSpan >
              originalSize.y * horizontalRatioLimit;

          if (invalidDimensions) {
            const reason =
              'Model dimensions are invalid or outside the accepted size limits.';

            console.warn(
              `[ModelManager] rejected model ${url}`,
              originalSize,
            );

            auditModelRejected(
              key,
              relativePath,
              url,
              reason,
              {
                x: originalSize.x,
                y: originalSize.y,
                z: originalSize.z,
              },
              response.status,
            );

            disposeModelResources([source]);

            continue;
          }

          // --------------------------------------------------
          // NORMALISE DIMENSIONS
          // --------------------------------------------------

          const targetHeight =
            TARGET_HEIGHT[key] || 1.6;

          source.scale.multiplyScalar(
            targetHeight / originalSize.y,
          );

          source.updateMatrixWorld(true);

          const scaledBox = new THREE.Box3()
            .setFromObject(source);

          const center = scaledBox.getCenter(
            new THREE.Vector3(),
          );

          source.position.x -= center.x;
          source.position.y -= scaledBox.min.y;
          source.position.z -= center.z;

          repairMaterials(source);
          if (key === 'flyover') {
            // The flyover atlas has a paving strip and a lawn strip beside the road. On the road they read as
            // green and tile patches lying on the tarmac, so paint that part of the atlas as plain asphalt.
            try { paintFlyoverAtlasAsAsphalt(source); } catch (error) { console.debug('[ModelManager] flyover atlas repaint skipped', error?.message || error); }
          }

          // --------------------------------------------------
          // ROOT WRAPPER
          // --------------------------------------------------

          const wrapper = new THREE.Group();

          wrapper.add(source);

          wrapper.position.set(0, 0, 0);

          // Preserve the orientation correction for vehicle GLBs.
          if (!UPRIGHT_KEYS.has(key)) {
            source.rotation.y = Math.PI + (MODEL_YAW_FIX[relativePath] || 0);
          }

          wrapper.userData.modelPath = relativePath;
          wrapper.userData.targetHeight = targetHeight;
          wrapper.userData.modelKey = key;

          // --------------------------------------------------
          // SEATED DRIVER IN THE KEKE CABIN
          //
          // The driver is a child of the vehicle root, not a
          // world-space actor. It therefore stays inside the
          // keke when the vehicle moves, steers or reverses.
          //
          // Keep the driver separate from the GLB source group
          // so the vehicle orientation correction does not turn
          // the driver around.
          // --------------------------------------------------

          if (
            key === 'keke' &&
            !hasNamedDriver(source)
          ) {
            wrapper.add(
              createSeatedKekeDriver(),
            );

            wrapper.userData.seatedDriverAttached = true;
          }

          if (key === 'hijabWomanA' && !/muslim|hijab/i.test(relativePath)) {
            try { addHijab(wrapper); } catch (error) { console.warn('[Kano Life] Hijab not attached:', error); }
          }

          this.cache.set(key, wrapper);
          this.failed.delete(key);

          console.info(
            `[ModelManager] OK ${key} <- assets/models/${relativePath}`,
          );

          if (
            key === 'keke' &&
            wrapper.userData.seatedDriverAttached
          ) {
            console.info(
              '[ModelManager] Seated driver rig attached to the keke.',
            );
          }

          return wrapper;
        } catch (error) {
          auditModelFailure(
            key,
            relativePath,
            url,
            error,
            error?.httpStatus ??
              auditRecord.httpStatus,
          );

          if (this.disposed) return null;

          console.debug(
            `[ModelManager] asset unavailable ${url} (${classifyFailure(error)})`,
            safeErrorMessage(error),
          );
        }
      }

      this.failed.add(key);

      if (catalog.length === 0) {
        console.info(
          `[ModelManager] ${key} has no configured GLB candidates; use its procedural fallback.`,
        );
      } else {
        console.info(
          `[ModelManager] placeholder ${key} (no usable GLB found)`,
        );
      }

      return null;
    })();

    this.pending.set(key, task);

    try {
      return await task;
    } finally {
      this.pending.delete(key);
    }
  }

  // ----------------------------------------------------------
  // PRELOAD MULTIPLE CATEGORIES
  // ----------------------------------------------------------

  async preload(keys) {
    if (this.disposed) return [];

    const uniqueKeys = [...new Set(keys)];

    // Desktop retains parallel preload throughput. Phones load models in
    // sequence to avoid simultaneous GLB decoding, material creation and
    // texture uploads creating large CPU/memory spikes. The task yield after
    // each model lets the browser paint and process touch input between assets.
    if (!this.mobile) {
      return Promise.all(uniqueKeys.map((key) => this.load(key)));
    }

    const results = [];
    for (const key of uniqueKeys) {
      if (this.disposed) break;
      results.push(await this.load(key));
      if (this.disposed) break;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return results;
  }

  // ----------------------------------------------------------
  // GET INSTANCE
  //
  // Geometry is shared with the cache.
  // Materials are cloned for independent paint/customisation.
  // The seated-driver animation references are rebound to this
  // particular instance after cloning.
  // ----------------------------------------------------------

  getInstance(key) {
    if (this.disposed) return null;

    const variants = BUILDING_VARIANTS[key];
    if (variants) {
      const pool = [key, ...variants].filter((k) => this.cache.has(k));
      this.variantCursor = this.variantCursor || {};
      const turn = (this.variantCursor[key] = (this.variantCursor[key] || 0) + 1);
      if (pool.length) key = pool[turn % pool.length];
    }

    const model = this.cache.get(key);

    if (!model) return null;

    const clone = model.clone(true);

    clone.userData.sharedGeometry = true;
    clone.userData.modelManagerInstance = true;
    clone.userData.modelKey = key;
    clone.userData.modelPath = model.userData.modelPath;

    clone.traverse((object) => {
      if (!object.isMesh || !object.material) return;

      object.material = Array.isArray(object.material)
        ? object.material.map(
            (material) => material?.clone() || material,
          )
        : object.material.clone();
    });

    if (/^building/.test(key)) {
      // Kano earth tones: warm ochre, terracotta, cream and sand walls instead of the stock pastel colours.
      const KANO_WALLS = [[1.0, 0.86, 0.66], [0.96, 0.74, 0.60], [0.98, 0.93, 0.80], [0.90, 0.80, 0.62], [0.94, 0.82, 0.70]];
      const toneIndex = Math.floor(Math.random() * KANO_WALLS.length);
      const tone = KANO_WALLS[toneIndex];
      // The stock models paint upper floors charcoal. Kano walls are painted: lift dark NEUTRAL texels
      // (not the blue window glass) to a warm shade of the wall colour.
      const paint = tone.map((c) => (c * 0.78).toFixed(3));
      clone.traverse((object) => {
        if (!object.isMesh || !object.material) return;
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          if (material?.color?.setRGB && material.color.getHex() !== 0x000000) {
            const c = material.color;
            const lum = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
            if (!material.map && lum < 0.42 && Math.abs(c.b - c.r) < 0.1) {
              // dark neutral flat colour (charcoal upper floor / trim) -> warm painted wall
              c.setRGB(tone[0] * 0.78, tone[1] * 0.78, tone[2] * 0.78);
            } else {
              c.multiply({ r: tone[0], g: tone[1], b: tone[2], isColor: true });
            }
          }
          if (material && material.map && !material.userData.kanoWallPaint) {
            material.userData.kanoWallPaint = true;
            const painted = paintedWallMap(material.map, toneIndex, tone);
            if (painted) { material.map = painted; material.needsUpdate = true; }
          }
        }
      });
    }

    if (key === 'keke') {
      attachDriverAnimationReferences(clone);
    } else if (wantsSkinCorrection(key)) {
      // Every person (roadside waiting passengers included) gets the same skin / hijab / gait polish.
      try { polishCharacter(clone, key); } catch { /* cosmetic only */ }
    }

    return clone;
  }

  // ----------------------------------------------------------
  // CACHE DIAGNOSTICS
  // ----------------------------------------------------------

  getStatus() {
    return {
      loaded: [...this.cache.keys()],
      pending: [...this.pending.keys()],
      failed: [...this.failed.keys()],
      disposed: this.disposed,
    };
  }

  // ----------------------------------------------------------
  // DISPOSE
  // ----------------------------------------------------------

  dispose() {
    if (this.disposed) return;

    this.disposed = true;

    disposeModelResources(
      [...this.cache.values()],
    );

    this.cache.clear();
    this.failed.clear();
    this.pending.clear();
  }
}

// ============================================================
// PUBLIC EXPORTS
// ============================================================

export const MODEL_KEYS = CATALOG;
export const MODEL_TARGET_HEIGHT = TARGET_HEIGHT;