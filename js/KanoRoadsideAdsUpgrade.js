/**
 * Roadside billboards advertising RuffNeck Entertainment (ruffneck-entertainment.vercel.app).
 *
 * A few boards on alternating sides of the road scroll with the world like other scenery and are recycled ahead of the player, so
 * draw cost stays constant (2 boards on phones, 3 on desktop). Every lap a board shows the next advertisement.
 *
 * The advertisements are the 20 pictures listed in /assets/ads/ads.json (18 services, the RuffNeck platforms and the free
 * "20 AI Prompts for Nigerian Businesses" guide). Rules:
 *  - nothing about the ads is fetched until the player's keke is in, and then only one or two small WebP files at a time, at low priority;
 *  - a picture that has not arrived yet shows a plain painted board with the same headline and contact line, so a slow link never shows nothing;
 *  - phones get the 640 x 320 copy, desktop the 1024 x 512 copy; a picture no board is showing is released from the graphics memory;
 *  - other signs (js/KanoRuffneckWallAds.js, loaded after this) share the same pictures through adTexture() / claimAd().
 * Nothing here touches driving, roads, buildings or any other system.
 */
import * as THREE from 'three';
import { KanoSceneUpgrade } from './KanoSceneUpgrade.js';

export const KANO_AD_URL = 'ruffneck-entertainment.vercel.app';
const ADS_JSON = '/assets/ads/ads.json';
const ADS_DIR = '/assets/ads/';
const PATCH_TAG = Symbol.for('kano.life.roadsideAds.v1');
const states = new WeakMap();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const SPACING = 170;
const BOARD_SKIN_BG = '#081a42';

// Shown only if /assets/ads/ads.json cannot be read at all (offline on the very first visit).
const FALLBACK_SKIN = { bg: BOARD_SKIN_BG, fg: '#f6c945', fg2: '#ffffff', head: 'RUFFNECK', sub: 'ENTERTAINMENT', foot: KANO_AD_URL };
let HOUSE_SKINS = [FALLBACK_SKIN];
// The rotation actually shown: the RuffNeck ads, plus any sponsor campaigns from /sponsors.json (see KanoMonetization.mjs for the rules:
// at most 40% sponsored, every sponsored board is marked AD, nothing plays sound). With no campaigns it is exactly HOUSE_SKINS.
let SKINS = HOUSE_SKINS;
const textureCache = new Map(); // painted boards (fallback and sponsor campaigns), by index

const bootAt = typeof performance !== 'undefined' ? performance.now() : 0;
let adsState = 'idle'; // idle -> loading -> ready | failed
const frameHooks = [];
const imageListeners = [];

/** Other signs register here to be called once per frame with (renderer, dt, snap, road). */
export function registerAdsFrameHook(fn) { if (typeof fn === 'function' && !frameHooks.includes(fn)) frameHooks.push(fn); }
/** Called with the skin whose picture has just arrived. */
export function onAdPicture(fn) { if (typeof fn === 'function' && !imageListeners.includes(fn)) imageListeners.push(fn); }
export function adCount() { return SKINS.length; }
export function adsAreReady() { return adsState === 'ready' || adsState === 'failed'; }

function fitFont(g, text, maxW, size, weight = 900) {
  let s = size;
  do { g.font = `${weight} ${s}px Arial, sans-serif`; s -= 4; } while (g.measureText(text).width > maxW && s > 24);
}

function makeTexture(skin) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = skin.bg; g.fillRect(0, 0, 1024, 512);
  g.strokeStyle = skin.fg; g.lineWidth = 14; g.strokeRect(14, 14, 996, 484);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  fitFont(g, skin.head, 940, 150);
  g.lineWidth = 12; g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineJoin = 'round'; g.strokeText(skin.head, 512, 140);
  g.fillStyle = skin.fg; g.fillText(skin.head, 512, 140);
  fitFont(g, skin.sub, 940, 76);
  g.fillStyle = skin.fg2; g.fillText(skin.sub, 512, 270);
  g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(60, 360, 904, 100);
  if (skin.foot2) {
    // website above, WhatsApp and email below (the contact lines of the RuffNeck ads)
    fitFont(g, skin.foot, 860, 46, 800);
    g.fillStyle = '#f6c945'; g.fillText(skin.foot, 512, 390);
    fitFont(g, skin.foot2, 860, 34, 700);
    g.fillStyle = '#ffffff'; g.fillText(skin.foot2, 512, 434);
  } else {
    fitFont(g, skin.foot, 860, 54, 800);
    g.fillStyle = '#ffffff'; g.fillText(skin.foot, 512, 410);
  }
  if (skin.sponsored) {
    // disclosure: a sponsored board is always marked
    g.fillStyle = 'rgba(0,0,0,.75)'; g.fillRect(30, 30, 118, 62);
    g.fillStyle = '#ffffff'; g.font = '900 44px Arial, sans-serif'; g.textAlign = 'center'; g.fillText(skin.label || 'AD', 89, 62);
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------------------------------------------------------------
// The WebP pictures: fetched late, one or two at a time, released when no sign shows them
// ---------------------------------------------------------------------------------------------------------------------

const pictures = new Map(); // skin -> THREE.Texture of the finished WebP
const pictureState = new WeakMap(); // skin -> 'loading' | 'failed'
const claims = new Map(); // owner -> index of the ad it is showing (or about to show, owner + '#next')
let loadingNow = 0;
let pruneTimer = 0;

/** True once the player's keke has arrived (the game's own models always go first). A keke that never arrives cannot hold the ads back for ever. */
function mayFetch() {
  try {
    const keke = typeof window.__kanoKekeState === 'function' ? window.__kanoKekeState() : null;
    if (!keke || keke.done) return true;
  } catch { return true; }
  return (typeof performance !== 'undefined' ? performance.now() : 0) - bootAt > 45000;
}

function wrap(index) { const n = SKINS.length; return ((Math.trunc(index) % n) + n) % n; }

function requestPicture(skin) {
  if (!skin?.image || pictures.has(skin) || pictureState.has(skin) || loadingNow >= 2 || !mayFetch()) return;
  if (typeof Image === 'undefined' || (typeof document !== 'undefined' && document.hidden)) return;
  pictureState.set(skin, 'loading');
  loadingNow += 1;
  const img = new Image();
  img.decoding = 'async';
  try { img.fetchPriority = 'low'; } catch { /* older browsers ignore it */ }
  img.onload = () => {
    loadingNow -= 1;
    pictureState.delete(skin);
    const t = new THREE.Texture(img);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    t.userData.kanoAd = `${skin.id}:picture`;
    t.needsUpdate = true;
    pictures.set(skin, t);
    const index = SKINS.indexOf(skin);
    if (index >= 0 && textureCache.has(index)) { textureCache.get(index).dispose?.(); textureCache.delete(index); }
    for (const fn of imageListeners) { try { fn(skin); } catch { /* a sign must never break the road */ } }
    refreshBoards(skin);
  };
  img.onerror = () => {
    loadingNow -= 1;
    pictureState.set(skin, 'failed');
    setTimeout(() => pictureState.delete(skin), 60000); // try again in a minute; the painted board stays up meanwhile
  };
  img.src = skin.image;
}

/** The texture an ad sign should use right now: the WebP when it is in, otherwise a painted board. `owner` is the sign asking. */
export function adTexture(owner, index, step = 1) {
  const i = wrap(index);
  claims.set(owner, i);
  const next = wrap(i + step);
  claims.set(`${owner}#next`, next);
  const skin = SKINS[i];
  requestPicture(skin);
  requestPicture(SKINS[next]);
  schedulePrune();
  const picture = pictures.get(skin);
  if (picture) return picture;
  if (!textureCache.has(i)) { const painted = makeTexture(skin); painted.userData.kanoAd = `${skin.id}:painted`; textureCache.set(i, painted); }
  return textureCache.get(i);
}

let pumpAt = 0;
/** Once a second, asks for any picture a sign is showing (or about to show) that has not been requested yet: shown ones first. */
function pumpPictures() {
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  if (now - pumpAt < 800) return;
  pumpAt = now;
  for (const [owner, at] of claims) if (!owner.endsWith('#next')) requestPicture(SKINS[at]);
  for (const [owner, at] of claims) if (owner.endsWith('#next')) requestPicture(SKINS[at]);
}

export function claimAd(owner, index) { if (index === null || index === undefined) claims.delete(owner); else claims.set(owner, wrap(index)); }
export function releaseAds(owner) { claims.delete(owner); claims.delete(`${owner}#next`); }

/** The next ad (going forward or back) that no other sign is showing, so two signs never show the same message together. */
export function nextFreeAd(owner, from, direction = 1) {
  const n = SKINS.length;
  for (let k = 0; k < n; k += 1) {
    const i = wrap(from + direction * k);
    let taken = false;
    for (const [other, at] of claims) {
      if (at === i && other !== owner && !other.endsWith('#next')) { taken = true; break; }
    }
    if (!taken) return i;
  }
  return wrap(from);
}

function schedulePrune() {
  if (pruneTimer || typeof setTimeout !== 'function') return;
  pruneTimer = setTimeout(() => {
    pruneTimer = 0;
    const used = new Set();
    for (const at of claims.values()) used.add(SKINS[at]);
    for (const [skin, texture] of pictures) {
      if (!used.has(skin)) { texture.dispose?.(); pictures.delete(skin); }
    }
    for (const [i, texture] of textureCache) {
      if (!used.has(SKINS[i])) { texture.dispose?.(); textureCache.delete(i); }
    }
  }, 2500);
}

// ---------------------------------------------------------------------------------------------------------------------
// The roadside boards
// ---------------------------------------------------------------------------------------------------------------------

function buildBoard(side, index, owner) {
  const root = new THREE.Group();
  root.name = 'KANO_RUFFNECK_AD';
  const steel = new THREE.MeshStandardMaterial({ color: 0x555a60, roughness: 0.8 });
  for (const x of [-2.6, 2.6]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 4.2, 0.22), steel);
    post.position.set(x, 2.1, 0);
    root.add(post);
  }
  const frame = new THREE.Mesh(new THREE.BoxGeometry(6.4, 3.4, 0.16), steel);
  frame.position.set(0, 5.0, -0.02);
  root.add(frame);
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(6.1, 3.05),
    new THREE.MeshBasicMaterial({ map: adTexture(owner, index, 1), toneMapped: false }),
  );
  face.position.set(0, 5.0, 0.07);
  face.name = 'ruffneck_ad_face';
  // KanoSignClarity.js enlarges every canvas-textured plane 1.5 m to 8 m wide by 50% (once). A picture is not a canvas, so the same
  // size is set here directly; the board looks exactly as before.
  face.scale.setScalar(1.5);
  face.userData.kanoSignBoosted = true;
  // The phone scenery merge (KanoSceneryDiet) bakes meshes that share a texture into one; two boards showing the same picture would
  // be merged and could never change message again. This existing flag keeps the face a mesh of its own.
  face.userData.kanoKeepLive = true;
  root.add(face);
  root.position.x = side * 11.5;
  root.rotation.y = side * -0.35; // angled toward the driver
  root.scale.setScalar(0.55); // was full size (6.4 x 3.4 m): the road read as a wall of billboards
  root.position.x = side * 10.5;
  return root;
}

function refreshBoards(skin) {
  const st = lastState;
  if (!st) return;
  for (const board of st.boards) {
    if (SKINS[wrap(board.userData.skin)] !== skin) continue;
    const face = board.getObjectByName('ruffneck_ad_face');
    if (face) { face.material.map = adTexture(board.userData.owner, board.userData.skin, st.boards.length); face.material.needsUpdate = true; }
  }
}

let lastState = null;
let sponsorsRequested = false;
/** Reads public/sponsors.json once. A missing or empty file changes nothing. Invalid campaigns are skipped, never shown. */
function loadSponsors(st) {
  if (sponsorsRequested || window.kanoSponsorsEnabled === false || typeof fetch !== 'function') return;
  sponsorsRequested = true;
  fetch('/sponsors.json', { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then(async (file) => {
      if (!file || !Array.isArray(file.campaigns) || !file.campaigns.length) return;
      const { activeCampaigns, resolveBillboards } = await import('./KanoMonetization.mjs');
      const next = resolveBillboards(HOUSE_SKINS, activeCampaigns(file, new Date()));
      if (next.length === HOUSE_SKINS.length) return;
      SKINS = next;
      for (const t of textureCache.values()) t.dispose?.();
      textureCache.clear();
      for (const board of st.boards) {
        const face = board.getObjectByName('ruffneck_ad_face');
        if (face) face.material.map = adTexture(board.userData.owner, board.userData.skin, st.boards.length);
      }
    })
    .catch(() => {});
}

function toSkin(ad, brand, phone) {
  const file = phone ? String(ad.file).replace(/\.webp$/, '-m.webp') : String(ad.file);
  return {
    id: ad.id,
    image: ADS_DIR + file,
    bg: BOARD_SKIN_BG, fg: '#f6c945', fg2: '#ffffff',
    head: ad.headline.join(' '),
    sub: ad.services.join('  ·  '),
    foot: brand.website,
    foot2: `WhatsApp ${brand.whatsapp}  ·  ${brand.email}`,
  };
}

/** Reads /assets/ads/ads.json once, after the keke is in. The boards stay hidden until then (or until it clearly cannot be read). */
function loadAds(st, phone) {
  if (adsState !== 'idle' || !mayFetch() || typeof fetch !== 'function') return;
  adsState = 'loading';
  const done = (ok) => {
    adsState = ok ? 'ready' : 'failed';
    st.boards.forEach((board, i) => {
      if (st.renderer) settleBoard(st.renderer, st, board, false);
      board.userData.skin = nextFreeAd(board.userData.owner, i, 1);
      const face = board.getObjectByName('ruffneck_ad_face');
      if (face) { face.material.map = adTexture(board.userData.owner, board.userData.skin, st.boards.length); face.material.needsUpdate = true; }
    });
    loadSponsors(st);
    // the signs hung on existing buildings share these pictures; they load only once the full set of ads is in
    if (ok) import('./KanoRuffneckWallAds.js').catch(() => { /* the boards carry on alone */ });
  };
  fetch(ADS_JSON, { priority: 'low' })
    .then((r) => (r.ok ? r.json() : null))
    .then((file) => {
      const ads = Array.isArray(file?.ads) ? file.ads.filter((a) => a && a.file && Array.isArray(a.headline) && Array.isArray(a.services)) : [];
      if (!ads.length || !file.brand) { done(false); return; }
      HOUSE_SKINS = ads.map((a) => toSkin(a, file.brand, phone));
      SKINS = HOUSE_SKINS;
      textureCache.clear();
      claims.clear();
      done(true);
    })
    .catch(() => done(false));
}

// ---------------------------------------------------------------------------------------------------------------------
// Keep each board in a gap between buildings. A board stands at x = 10.5, behind the pavement, which is where the building rows
// are; where the two met, the board stood half inside a block. Buildings and boards scroll at the same speed, so a board placed in
// a gap stays in it, and a block that wraps round in the far distance (beyond the fog) is dodged by nudging the board along the road
// while it is still out of sight. Nothing visible ever moves for this.
// ---------------------------------------------------------------------------------------------------------------------

const footprints = new WeakMap();
const _box = new THREE.Box3();

function footprint(actor) {
  if (!actor?.position) return null;
  const sig = `${actor.scale.x.toFixed(2)}|${actor.scale.y.toFixed(2)}|${actor.scale.z.toFixed(2)}|${actor.children.length}`;
  let f = footprints.get(actor);
  if (!f || f.sig !== sig) {
    actor.updateMatrixWorld(true);
    _box.setFromObject(actor);
    if (!Number.isFinite(_box.min.z) || !Number.isFinite(_box.max.z)) return null;
    f = { sig, half: (_box.max.z - _box.min.z) / 2, off: (_box.max.z + _box.min.z) / 2 - actor.position.z };
    footprints.set(actor, f);
  }
  return f;
}

/** [from, to] along the road for every building block on one side (the street's own blocks and the taller blocks behind them). */
function buildingSpans(renderer, side) {
  const spans = [];
  const add = (actor) => {
    const f = footprint(actor);
    if (f && f.half < 40) { const c = actor.position.z + f.off; spans.push([c - f.half, c + f.half]); }
  };
  for (const slot of renderer.buildingSlots || []) if ((slot.side < 0 ? -1 : 1) === side && slot.replaced) add(slot.actor);
  for (const item of renderer.__kanoStreetWall?.items || []) if (item.spec?.side === side) add(item.model);
  return spans;
}

/** The z nearest to `z` (within 40 m) where a board 2.4 m either side of its centre touches no building on its side. */
function clearZ(renderer, side, z) {
  const spans = buildingSpans(renderer, side);
  const clear = (zz) => spans.every(([a, b]) => zz + 2.4 < a || zz - 2.4 > b);
  if (!spans.length || clear(z)) return z;
  for (let d = 2; d <= 40; d += 2) {
    if (clear(z - d)) return z - d;
    if (clear(z + d)) return z + d;
  }
  return z;
}

function settleBoard(renderer, st, board, onlyOutOfSight) {
  const horizon = renderer.mobile ? 112 : 205;
  if (onlyOutOfSight && board.position.z > -horizon) return;
  const side = board.position.x < 0 ? -1 : 1;
  const span = SPACING * st.boards.length;
  board.position.z = clamp(clearZ(renderer, side, board.position.z), 18 - span, 18);
}

function update(system, dt, snap) {
  const renderer = system?.renderer;
  if (!renderer?.world || renderer.disposed) return;
  let st = states.get(system);
  if (!st) {
    st = { group: new THREE.Group(), boards: [], renderer, settledAt: 0 };
    st.group.name = 'KANO_ROADSIDE_ADS';
    const count = renderer.mobile ? 2 : 3;
    for (let i = 0; i < count; i += 1) {
      const side = i % 2 === 0 ? 1 : -1;
      const owner = `board${i}`;
      const board = buildBoard(side, i % SKINS.length, owner);
      board.userData.skin = i % SKINS.length;
      board.userData.owner = owner;
      board.position.z = -70 - i * SPACING;
      st.boards.push(board);
      st.group.add(board);
    }
    renderer.world.add(st.group);
    states.set(system, st);
    lastState = st;
  }
  if (adsState === 'idle') loadAds(st, Boolean(renderer.mobile));
  else if (adsAreReady()) pumpPictures();
  const road = !renderer.lifeScene || renderer.lifeScene === 'road';
  st.group.visible = road && adsAreReady() && !(window.kanoFrameGovernorLevel >= 3);
  for (const hook of frameHooks) { try { hook(renderer, dt, snap, road); } catch (error) { console.warn('[Kano ads] sign skipped', error); } }
  if (!road) return;
  const delta = clamp(dt, 0, 0.05);
  const signed = Number.isFinite(snap?.signedSpeed) ? snap.signedSpeed
    : snap?.reverse ? -Math.abs(Number(snap?.speed) || 0) : Math.abs(Number(snap?.speed) || 0);
  const span = SPACING * st.boards.length;
  const checkNow = (typeof performance !== 'undefined' ? performance.now() : 0) - st.settledAt > 500;
  if (checkNow) st.settledAt = typeof performance !== 'undefined' ? performance.now() : 0;
  for (const board of st.boards) {
    board.position.z += signed * delta * 0.28;
    const before = board.position.z;
    if (board.position.z > 18) board.position.z -= span;
    else if (board.position.z < 18 - span) board.position.z += span;
    if (checkNow || board.position.z !== before) settleBoard(renderer, st, board, true);
    if (board.position.z !== before) {
      // every lap shows the next message, never one another sign is showing
      board.userData.skin = nextFreeAd(board.userData.owner, (Number(board.userData.skin) || 0) + (before > 0 ? 1 : -1), before > 0 ? 1 : -1);
      const face = board.getObjectByName('ruffneck_ad_face');
      if (face) { face.material.map = adTexture(board.userData.owner, board.userData.skin, before > 0 ? 1 : -1); face.material.needsUpdate = true; }
    }
  }
}

if (KanoSceneUpgrade?.prototype && !KanoSceneUpgrade.prototype[PATCH_TAG]) {
  Object.defineProperty(KanoSceneUpgrade.prototype, PATCH_TAG, { value: true });
  const originalUpdate = KanoSceneUpgrade.prototype.update;
  if (typeof originalUpdate === 'function') {
    KanoSceneUpgrade.prototype.update = function updateWithRuffneckAds(dt, state, ...args) {
      const result = originalUpdate.call(this, dt, state, ...args);
      try { update(this, dt, state); } catch (error) { console.warn('[Kano ads] skipped', error); }
      return result;
    };
  }
  const originalDispose = KanoSceneUpgrade.prototype.dispose;
  if (typeof originalDispose === 'function') {
    KanoSceneUpgrade.prototype.dispose = function disposeRuffneckAds(...args) {
      const st = states.get(this);
      if (st) { st.group.parent?.remove(st.group); states.delete(this); if (lastState === st) lastState = null; }
      return originalDispose.apply(this, args);
    };
  }
}
