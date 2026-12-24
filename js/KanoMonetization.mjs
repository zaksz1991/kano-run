/**
 * Monetization framework (Phase 8). Cosmetic only, by construction.
 *
 * What this file is: plain data and pure functions (no DOM, no network), so every rule can be tested in Node.
 * - CATALOG: the cosmetic items (premium paints, skins, nameplate, seasonal bundles) and the planned route packs.
 * - auditCatalog(): the fairness check. It fails the test run if an item could change fares, speed, fuel, damage, passenger
 *   odds, XP, reputation or anything else that affects how well you play, if anything is random, expires or cannot be earned
 *   with in-game naira.
 * - SEASONS: Sallah, Independence, Democracy Day and Harmattan windows. A season only decides when an item can be BOUGHT.
 *   Anything you own stays yours and comes back every year.
 * - Entitlements: what a player owns and has equipped (`save.entitlements`).
 * - Sponsor rules: how many billboards may be sponsored, the "AD" disclosure, how a campaign is checked.
 * - A payment adapter that is OFF by default. Nothing in the game takes real money until a provider is configured and the
 *   server verifies the receipt (see docs/MONETIZATION.md). The client never grants a paid item on its own say-so.
 * - revenueModel(): a transparent calculator for the owner. It makes no predictions; the inputs are yours.
 *
 * Currency: in-game naira (`save.money`) is the live currency. `cash.ngn` is the RECOMMENDED real price, used only if a
 * payment provider is configured. Real money buys the same item sooner. It never buys anything naira cannot.
 */

export const VERSION = 1;

// ---------------------------------------------------------------------------------------------------------------------
// Fairness rules
// ---------------------------------------------------------------------------------------------------------------------

/** The only kinds of effect an item may have. All are about how the keke or the road LOOKS. */
export const COSMETIC_EFFECTS = Object.freeze(['paint', 'accessory', 'nameplate', 'plate-frame']);

/** An item may never carry any key that matches one of these (in its effect or anywhere in the item). */
export const FORBIDDEN_KEY_PATTERN = /fare|speed|accel|fuel|damage|armou?r|capacity|seat|xp|exp(?:erience)?$|level|coin|money|income|reput|rating|chance|odds|boost|mult|discount|bonus|loot|crate|gacha|random|roll|drop|skip|revive|save[sS]aver|streak|unlock[A-Z]|class/;

/** Item kinds. Route packs are content, not power: the routes already in the game stay free. */
export const ITEM_KINDS = Object.freeze(['paint', 'skin', 'nameplate', 'bundle', 'route-pack']);

export const TIERS = Object.freeze({
  standard: { label: 'Standard', blurb: 'Earned in a few good runs' },
  premium: { label: 'Premium', blurb: 'A finish to be proud of' },
  collector: { label: 'Collector', blurb: 'Seasonal, returns every year' },
  supporter: { label: 'Supporter', blurb: 'Backs the game; same cosmetic rules' },
});

/** Hard limits for any real-money price, so a typo cannot make an item expensive. */
export const CASH_LIMITS = Object.freeze({ minNgn: 300, maxNgn: 5000 });

// ---------------------------------------------------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------------------------------------------------

/** Short phrases for the rear nameplate. Fixed list on purpose: no free text, so nothing needs moderating. */
export const NAMEPLATE_PHRASES = Object.freeze([
  Object.freeze({ id: 'sannu', text: 'SANNU DA ZUWA', meaning: 'Welcome' }),
  Object.freeze({ id: 'kiyaye', text: 'ALLAH YA KIYAYE', meaning: 'May God protect us' }),
  Object.freeze({ id: 'tafi', text: 'MU TAFI', meaning: "Let's go" }),
  Object.freeze({ id: 'kanorun', text: 'KANO RUN', meaning: 'The game' }),
]);

const item = (value) => Object.freeze({ status: 'live', season: null, cash: null, ...value });

/**
 * Prices: `naira` is the in-game price (what a keeper pays with banked wallet money). `cash` is the recommended real price,
 * only shown when a payment provider is configured. Paint items point at entries in config.js PAINTS (premium: true); those are
 * bought with the existing paint flow so the garage and the store never disagree about what is owned.
 */
export const CATALOG = Object.freeze([
  // Premium paints (config.js PAINTS carries the colour; `effect.paintId` links them)
  item({ id: 'paint-kantin-kwari-magenta', kind: 'paint', tier: 'premium', name: 'Kantin Kwari Magenta', blurb: 'Textile-market pink, loud and proud', naira: 9500, cash: { ngn: 700 }, effect: { type: 'paint', paintId: 'kantin-kwari-magenta' } }),
  item({ id: 'paint-ankara-lime', kind: 'paint', tier: 'premium', name: 'Ankara Lime', blurb: 'Fresh lime from the cloth stalls', naira: 9500, cash: { ngn: 700 }, effect: { type: 'paint', paintId: 'ankara-lime' } }),
  item({ id: 'paint-zaria-copper', kind: 'paint', tier: 'premium', name: 'Zaria Copper', blurb: 'Warm copper, like a polished calabash', naira: 11000, cash: { ngn: 800 }, effect: { type: 'paint', paintId: 'zaria-copper' } }),
  item({ id: 'paint-harbour-sky', kind: 'paint', tier: 'premium', name: 'Harbour Sky', blurb: 'Clear-morning sky blue', naira: 12000, cash: { ngn: 900 }, effect: { type: 'paint', paintId: 'harbour-sky' } }),

  // Skins: accessories on the keke
  item({ id: 'skin-sallah-lights', kind: 'skin', tier: 'collector', season: 'sallah', name: 'Sallah Lights', blurb: 'A string of twinkling bulbs along the canopy', naira: 4500, cash: { ngn: 600 }, effect: { type: 'accessory', accessory: 'sallah-lights' } }),
  item({ id: 'skin-durbar-pennants', kind: 'skin', tier: 'collector', season: 'sallah', name: 'Durbar Pennants', blurb: 'Gold, green and red flags along the rear', naira: 3500, cash: { ngn: 500 }, effect: { type: 'accessory', accessory: 'durbar-pennants' } }),
  item({ id: 'skin-independence-bunting', kind: 'skin', tier: 'collector', season: 'independence', name: 'Independence Bunting', blurb: 'Green-white-green bunting for 1 October', naira: 3500, cash: { ngn: 500 }, effect: { type: 'accessory', accessory: 'independence-bunting' } }),
  item({ id: 'skin-underglow', kind: 'skin', tier: 'premium', name: 'Night Underglow', blurb: 'A soft glow under the keke after dark', naira: 8000, cash: { ngn: 1000 }, effect: { type: 'accessory', accessory: 'underglow' } }),

  // Nameplate and supporter frame
  item({ id: 'plate-phrases', kind: 'nameplate', tier: 'standard', name: 'Rear Nameplate', blurb: 'A Hausa phrase on your back plate: Sannu da zuwa, Allah ya kiyaye, Mu tafi', naira: 2500, cash: { ngn: 400 }, effect: { type: 'nameplate' } }),
  item({ id: 'plate-founder-frame', kind: 'nameplate', tier: 'supporter', name: "Founder's Frame", blurb: 'A gold frame on your nameplate. Backs the game.', naira: 20000, cash: { ngn: 1500 }, requires: ['plate-phrases'], effect: { type: 'plate-frame' } }),

  // Seasonal bundles (cheaper together; every item in them is also sold alone)
  item({ id: 'bundle-sallah', kind: 'bundle', tier: 'collector', season: 'sallah', name: 'Sallah Bundle', blurb: 'Sallah Lights and Durbar Pennants together', naira: 6800, cash: { ngn: 900 }, contents: ['skin-sallah-lights', 'skin-durbar-pennants'] }),

  // Route packs: planned content (no purchase yet). The routes already in the game stay free.
  item({ id: 'route-pack-old-city', kind: 'route-pack', tier: 'premium', status: 'planned', name: 'Old City Pack', blurb: 'Kofar Mata to Kurmi through the walled city. Planned.', naira: 15000, cash: { ngn: 1200 }, routes: ['old-city'] }),
  item({ id: 'route-pack-industrial', kind: 'route-pack', tier: 'premium', status: 'planned', name: 'Sharada & Bompai Pack', blurb: 'Factory roads and dock-side traffic. Planned.', naira: 15000, cash: { ngn: 1200 }, routes: ['sharada-bompai'] }),
  item({ id: 'route-pack-zaria', kind: 'route-pack', tier: 'premium', status: 'planned', name: 'Zaria Road Pack', blurb: 'The long road north. Planned.', naira: 18000, cash: { ngn: 1400 }, routes: ['zaria-road'] }),
]);

export const catalogById = (catalog = CATALOG) => new Map(catalog.map((entry) => [entry.id, entry]));

// ---------------------------------------------------------------------------------------------------------------------
// Seasons
// ---------------------------------------------------------------------------------------------------------------------

const DAY = 86_400_000;
const utc = (y, m, d) => Date.UTC(y, m - 1, d);

/**
 * Approximate Eid dates (the moon decides the real day, so each window is padded: 10 days before and 7 days after).
 * Eid al-Fitr and Eid al-Adha, 2026 to 2032.
 */
const EIDS = Object.freeze([
  [2026, 3, 20], [2026, 5, 27], [2027, 3, 9], [2027, 5, 16], [2028, 2, 26], [2028, 5, 5], [2029, 2, 14], [2029, 4, 24],
  [2030, 2, 4], [2030, 4, 13], [2031, 1, 24], [2031, 4, 2], [2032, 1, 14], [2032, 3, 22],
]);

export const SEASON_LABELS = Object.freeze({
  sallah: 'Sallah',
  independence: 'Independence',
  'democracy-day': 'Democracy Day',
  harmattan: 'Harmattan',
});

/** Every window that overlaps [fromYear, toYear], as { id, start, end } in UTC milliseconds. */
export function seasonWindows(fromYear, toYear) {
  const out = [];
  for (const [y, m, d] of EIDS) {
    if (y < fromYear || y > toYear) continue;
    out.push({ id: 'sallah', start: utc(y, m, d) - 10 * DAY, end: utc(y, m, d) + 7 * DAY });
  }
  for (let y = fromYear - 1; y <= toYear; y += 1) {
    out.push({ id: 'independence', start: utc(y, 9, 24), end: utc(y, 10, 8) });
    out.push({ id: 'democracy-day', start: utc(y, 6, 5), end: utc(y, 6, 19) });
    out.push({ id: 'harmattan', start: utc(y, 11, 15), end: utc(y + 1, 2, 15) });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** The seasons running at `now` (a Date or a number). */
export function activeSeasons(now = new Date()) {
  const t = now instanceof Date ? now.getTime() : Number(now);
  if (!Number.isFinite(t)) return [];
  const year = new Date(t).getUTCFullYear();
  const ids = new Set();
  for (const w of seasonWindows(year - 1, year + 1)) if (t >= w.start && t <= w.end) ids.add(w.id);
  return [...ids];
}

/** Start of the next window of `seasonId` after `now`, or null. */
export function nextSeasonStart(seasonId, now = new Date()) {
  const t = now instanceof Date ? now.getTime() : Number(now);
  const year = new Date(t).getUTCFullYear();
  const next = seasonWindows(year, year + 2).filter((w) => w.id === seasonId && w.start > t)[0];
  return next ? next.start : null;
}

/** Can this item be bought right now? Owned items never depend on this. */
export function isAvailable(entry, now = new Date()) {
  if (!entry || entry.status !== 'live') return false;
  if (!entry.season) return true;
  return activeSeasons(now).includes(entry.season);
}

// ---------------------------------------------------------------------------------------------------------------------
// Fairness audit
// ---------------------------------------------------------------------------------------------------------------------

function* walkKeys(value, path = '') {
  if (!value || typeof value !== 'object') return;
  for (const key of Object.keys(value)) {
    yield [key, `${path}${key}`];
    yield* walkKeys(value[key], `${path}${key}.`);
  }
}

/**
 * The fairness check. Returns { ok, problems }. `ctx` supplies what the catalog must agree with:
 * { paints: PAINTS, routes: ROUTES, classes: keke class ids, now }.
 */
export function auditCatalog(catalog = CATALOG, ctx = {}) {
  const problems = [];
  const ids = new Set();
  const byId = catalogById(catalog);
  const paintIds = new Set((ctx.paints || []).map((p) => p.id));
  const routeIds = new Set((ctx.routes || []).map((r) => r.id));
  const classIds = new Set(ctx.classes || []);
  const seasonKnown = new Set(Object.keys(SEASON_LABELS));
  const bad = (entry, text) => problems.push(`${entry && entry.id ? entry.id : '?'}: ${text}`);

  for (const entry of catalog) {
    if (!entry || typeof entry.id !== 'string') { bad(entry, 'missing id'); continue; }
    if (ids.has(entry.id)) bad(entry, 'duplicate id');
    ids.add(entry.id);
    if (!ITEM_KINDS.includes(entry.kind)) bad(entry, `kind "${entry.kind}" is not allowed`);
    if (!TIERS[entry.tier]) bad(entry, `unknown tier "${entry.tier}"`);
    if (!Number.isInteger(entry.naira) || entry.naira <= 0) bad(entry, 'must have a whole-number naira price so it can be earned in play');
    if (entry.cash != null) {
      const ngn = entry.cash.ngn;
      if (!Number.isInteger(ngn) || ngn < CASH_LIMITS.minNgn || ngn > CASH_LIMITS.maxNgn) bad(entry, `recommended cash price must be ${CASH_LIMITS.minNgn} to ${CASH_LIMITS.maxNgn} naira`);
      if (ngn % 50 !== 0) bad(entry, 'recommended cash price should be a multiple of 50 naira');
    }
    if (entry.season && !seasonKnown.has(entry.season)) bad(entry, `unknown season "${entry.season}"`);
    if (entry.expires || entry.expiresAt || entry.limited || entry.stock) bad(entry, 'items may not expire or be limited: seasons return every year');
    if (entry.random || entry.odds || entry.weights || entry.pool || entry.crate) bad(entry, 'randomised rewards are not allowed');

    // no stat keys anywhere in the item
    for (const [key, where] of walkKeys(entry)) {
      if (FORBIDDEN_KEY_PATTERN.test(key) && !['naira', 'season', 'requires', 'routes', 'contents'].includes(key)) bad(entry, `forbidden key "${where}"`);
    }

    if (entry.kind === 'paint' || entry.kind === 'skin' || entry.kind === 'nameplate') {
      if (!entry.effect || !COSMETIC_EFFECTS.includes(entry.effect.type)) bad(entry, 'effect must be one of ' + COSMETIC_EFFECTS.join(', '));
    }
    if (entry.kind === 'paint' && entry.effect) {
      if (ctx.paints && !paintIds.has(entry.effect.paintId)) bad(entry, `paint "${entry.effect.paintId}" is not in the paint list`);
    }
    if (entry.kind === 'bundle') {
      const parts = (entry.contents || []).map((id) => byId.get(id));
      if (!parts.length || parts.some((p) => !p)) bad(entry, 'bundle contains an unknown item');
      else {
        const sum = parts.reduce((a, p) => a + p.naira, 0);
        if (entry.naira > sum) bad(entry, 'a bundle may not cost more than its items');
        if (entry.naira < sum * 0.8) bad(entry, 'bundle discount above 20% pushes people to buy more than they want');
        if (parts.some((p) => p.kind === 'bundle')) bad(entry, 'bundles may not contain bundles');
        if (parts.some((p) => (p.season || null) !== (entry.season || null))) bad(entry, 'a bundle and its items share a season');
      }
    }
    if (entry.kind === 'route-pack') {
      if (entry.status === 'live' && !(entry.routes || []).length) bad(entry, 'a live route pack needs routes');
      for (const r of entry.routes || []) if (routeIds.has(r)) bad(entry, `route "${r}" already ships free in the game`);
    }
    for (const req of entry.requires || []) if (!byId.has(req)) bad(entry, `requires unknown item "${req}"`);
    if (classIds.has(entry.id)) bad(entry, 'keke classes are earned by driver level and are not for sale');
  }

  // Everything has to be reachable with naira alone: no item may be cash-only or gated behind a cash-only item.
  for (const entry of catalog) {
    for (const req of entry.requires || []) {
      const dep = byId.get(req);
      if (dep && !(Number.isInteger(dep.naira) && dep.naira > 0)) bad(entry, `requires "${req}" which cannot be bought with naira`);
    }
  }
  return { ok: problems.length === 0, problems };
}

// ---------------------------------------------------------------------------------------------------------------------
// Entitlements
// ---------------------------------------------------------------------------------------------------------------------

export const SOURCES = Object.freeze(['naira', 'purchase', 'gift', 'earned']);

export function emptyEntitlements() {
  return { v: VERSION, owned: {}, equipped: { skin: null, nameplate: null, frame: false } };
}

/** Turns anything found in a save file into a valid entitlements block. Unknown items and bad data are dropped. */
export function cleanEntitlements(raw, catalog = CATALOG) {
  const out = emptyEntitlements();
  if (!raw || typeof raw !== 'object') return out;
  const byId = catalogById(catalog);
  const owned = raw.owned && typeof raw.owned === 'object' ? raw.owned : {};
  for (const [sku, record] of Object.entries(owned)) {
    const entry = byId.get(sku);
    if (!entry || entry.kind === 'paint' || entry.kind === 'bundle' || entry.kind === 'route-pack') continue; // paints live in unlockedPaints; bundles expand into items
    const at = record && Number.isFinite(record.at) ? Math.floor(record.at) : 0;
    const source = record && SOURCES.includes(record.source) ? record.source : 'gift';
    out.owned[sku] = { at, source };
  }
  const eq = raw.equipped && typeof raw.equipped === 'object' ? raw.equipped : {};
  if (typeof eq.skin === 'string' && out.owned[eq.skin] && byId.get(eq.skin).kind === 'skin') out.equipped.skin = eq.skin;
  if (out.owned['plate-phrases'] && NAMEPLATE_PHRASES.some((p) => p.id === eq.nameplate)) out.equipped.nameplate = eq.nameplate;
  out.equipped.frame = Boolean(eq.frame && out.owned['plate-founder-frame'] && out.owned['plate-phrases']);
  return out;
}

/** Does the save own this catalog item? Paints are read from the existing `unlockedPaints` list. */
export function ownsItem(saveLike, entry) {
  if (!entry) return false;
  if (entry.kind === 'paint') return Boolean(saveLike && Array.isArray(saveLike.unlockedPaints) && saveLike.unlockedPaints.includes(entry.effect.paintId));
  if (entry.kind === 'bundle') return entry.contents.every((id) => Boolean(saveLike && saveLike.entitlements && saveLike.entitlements.owned && saveLike.entitlements.owned[id]));
  if (entry.kind === 'route-pack') return false;
  return Boolean(saveLike && saveLike.entitlements && saveLike.entitlements.owned && saveLike.entitlements.owned[entry.id]);
}

/**
 * What this item costs this player in naira. A bundle is charged only for the parts not owned yet, at the bundle's own
 * discount, so buying one part first never makes the bundle worse value.
 */
export function priceFor(saveLike, entry, catalog = CATALOG) {
  if (!entry) return 0;
  if (entry.kind !== 'bundle') return entry.naira;
  const byId = catalogById(catalog);
  const parts = entry.contents.map((id) => byId.get(id)).filter(Boolean);
  const sum = parts.reduce((a, p) => a + p.naira, 0);
  const unowned = parts.filter((p) => !ownsItem(saveLike, p)).reduce((a, p) => a + p.naira, 0);
  return sum ? Math.round((entry.naira * unowned) / sum) : entry.naira;
}

/** Why an item cannot be bought with naira right now, or null if it can. */
export function whyNotBuyable(saveLike, entry, now = new Date()) {
  if (!entry) return 'Item not found.';
  if (entry.status !== 'live') return 'Coming later.';
  if (ownsItem(saveLike, entry)) return 'You already own this.';
  if (!isAvailable(entry, now)) return `Back for ${SEASON_LABELS[entry.season] || 'its season'}.`;
  for (const req of entry.requires || []) {
    const dep = CATALOG.find((c) => c.id === req);
    if (dep && !ownsItem(saveLike, dep)) return `Needs ${dep.name} first.`;
  }
  const money = Math.floor(Number(saveLike && saveLike.money) || 0);
  const price = priceFor(saveLike, entry);
  if (money < price) return `You need ₦${price.toLocaleString('en-NG')}.`;
  return null;
}

/**
 * Buys `sku` with banked naira. Mutates `saveLike` (money, entitlements, unlockedPaints for paints and bundles' items).
 * Returns { ok, message, item }. The caller persists.
 */
export function buyWithNaira(saveLike, sku, now = new Date(), catalog = CATALOG) {
  const entry = catalogById(catalog).get(sku);
  const reason = whyNotBuyable(saveLike, entry, now);
  if (reason) return { ok: false, message: reason, item: entry || null };
  saveLike.entitlements = cleanEntitlements(saveLike.entitlements, catalog);
  saveLike.money = Math.floor(Number(saveLike.money) || 0) - priceFor(saveLike, entry, catalog);
  grantItem(saveLike, entry, 'naira', now, catalog);
  return { ok: true, message: `${entry.name} is yours.`, item: entry };
}

/** Adds an item (or a bundle's items) to the save without charging. Used after a verified purchase and for gifts. */
export function grantItem(saveLike, entry, source = 'gift', now = new Date(), catalog = CATALOG) {
  const when = now instanceof Date ? now.getTime() : Number(now) || 0;
  const src = SOURCES.includes(source) ? source : 'gift';
  saveLike.entitlements = cleanEntitlements(saveLike.entitlements, catalog);
  const byId = catalogById(catalog);
  const add = (e) => {
    if (e.kind === 'paint') {
      saveLike.unlockedPaints = Array.isArray(saveLike.unlockedPaints) ? saveLike.unlockedPaints : ['gold'];
      if (!saveLike.unlockedPaints.includes(e.effect.paintId)) saveLike.unlockedPaints.push(e.effect.paintId);
    } else if (e.kind === 'bundle') {
      for (const id of e.contents) add(byId.get(id));
    } else if (e.kind === 'skin' || e.kind === 'nameplate') {
      if (!saveLike.entitlements.owned[e.id]) saveLike.entitlements.owned[e.id] = { at: when, source: src };
    }
  };
  add(entry);
  return saveLike;
}

export function equipSkin(saveLike, skuOrNull, catalog = CATALOG) {
  saveLike.entitlements = cleanEntitlements(saveLike.entitlements, catalog);
  if (skuOrNull == null) { saveLike.entitlements.equipped.skin = null; return { ok: true, message: 'Skin removed.' }; }
  const entry = catalogById(catalog).get(skuOrNull);
  if (!entry || entry.kind !== 'skin' || !saveLike.entitlements.owned[skuOrNull]) return { ok: false, message: 'You do not own that skin.' };
  saveLike.entitlements.equipped.skin = skuOrNull;
  return { ok: true, message: `${entry.name} fitted.` };
}

export function equipNameplate(saveLike, phraseIdOrNull, catalog = CATALOG) {
  saveLike.entitlements = cleanEntitlements(saveLike.entitlements, catalog);
  if (phraseIdOrNull == null) { saveLike.entitlements.equipped.nameplate = null; return { ok: true, message: 'Nameplate removed.' }; }
  if (!saveLike.entitlements.owned['plate-phrases']) return { ok: false, message: 'Buy the Rear Nameplate first.' };
  if (!NAMEPLATE_PHRASES.some((p) => p.id === phraseIdOrNull)) return { ok: false, message: 'Unknown phrase.' };
  saveLike.entitlements.equipped.nameplate = phraseIdOrNull;
  return { ok: true, message: 'Nameplate fitted.' };
}

export function setPlateFrame(saveLike, on, catalog = CATALOG) {
  saveLike.entitlements = cleanEntitlements(saveLike.entitlements, catalog);
  if (on && !(saveLike.entitlements.owned['plate-founder-frame'] && saveLike.entitlements.owned['plate-phrases'])) return { ok: false, message: "You do not own the Founder's Frame." };
  saveLike.entitlements.equipped.frame = Boolean(on);
  return { ok: true, message: on ? 'Frame fitted.' : 'Frame removed.' };
}

// ---------------------------------------------------------------------------------------------------------------------
// Payment adapter (off by default)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * A provider is an object { id, createCheckout(item, buyer), verify(reference) }. Nothing is configured by default, so
 * `configured` is false, the store shows no cash buttons and `startPurchase` always refuses.
 *
 * `verify()` must ask YOUR server, which asks the payment company. The game only grants an item when verify() resolves
 * with { serverVerified: true, paid: true, sku, reference } for the same sku, so editing the page cannot give anyone an item.
 */
export function createPaymentGateway(provider = null) {
  const configured = Boolean(provider && typeof provider.createCheckout === 'function' && typeof provider.verify === 'function');
  return {
    configured,
    id: configured ? String(provider.id || 'provider') : null,
    async startPurchase(entry, buyer = {}) {
      if (!configured) return { ok: false, reason: 'payments-not-configured' };
      if (!entry || !entry.cash || entry.status !== 'live') return { ok: false, reason: 'not-for-sale' };
      try {
        const checkout = await provider.createCheckout({ sku: entry.id, ngn: entry.cash.ngn }, buyer);
        return { ok: true, checkout };
      } catch (error) {
        return { ok: false, reason: 'checkout-failed' };
      }
    },
    async completePurchase(saveLike, entry, reference, now = new Date()) {
      if (!configured) return { ok: false, reason: 'payments-not-configured' };
      if (!entry || !entry.cash || entry.status !== 'live') return { ok: false, reason: 'not-for-sale' };
      let proof;
      try { proof = await provider.verify(reference); } catch (error) { return { ok: false, reason: 'verify-failed' }; }
      if (!proof || proof.serverVerified !== true || proof.paid !== true || proof.sku !== entry.id || proof.reference !== reference) {
        return { ok: false, reason: 'not-verified' };
      }
      saveLike.paymentRefs = Array.isArray(saveLike.paymentRefs) ? saveLike.paymentRefs : [];
      if (saveLike.paymentRefs.includes(reference)) return { ok: false, reason: 'already-used' };
      saveLike.paymentRefs.push(reference);
      saveLike.paymentRefs = saveLike.paymentRefs.slice(-50);
      grantItem(saveLike, entry, 'purchase', now);
      return { ok: true, item: entry };
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Sponsor placements and brand partnerships
// ---------------------------------------------------------------------------------------------------------------------

export const SPONSOR_POLICY = Object.freeze({
  maxSponsoredShare: 0.4,      // at most 40% of the billboard rotation may be sponsored
  maxCampaigns: 6,
  disclosureLabel: 'AD',       // drawn on every sponsored board
  audio: false,                // no sound from sponsors, ever
  interstitials: false,        // nothing that blocks play
  gameplayEffects: false,      // a sponsor can pay for visibility, never for an advantage
  minDays: 7,
  maxDays: 120,
});

const HEX = /^#[0-9a-f]{6}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Checks one campaign from public/sponsors.json. Returns { ok, problems, creative }. */
export function validateCampaign(c) {
  const problems = [];
  const text = (value, max, name) => {
    if (typeof value !== 'string' || !value.trim() || value.length > max) problems.push(`${name} must be 1 to ${max} characters`);
    return typeof value === 'string' ? value.trim().slice(0, max).toUpperCase() : '';
  };
  if (!c || typeof c !== 'object') return { ok: false, problems: ['not an object'], creative: null };
  if (typeof c.id !== 'string' || !/^[a-z0-9-]{3,40}$/.test(c.id)) problems.push('id must be 3-40 lowercase letters, digits or dashes');
  const brand = text(c.brand, 40, 'brand');
  const head = text(c.headline, 28, 'headline');
  const sub = text(c.sub, 44, 'sub');
  const foot = text(c.foot, 40, 'foot');
  for (const key of ['bg', 'fg', 'fg2']) if (!HEX.test(String(c[key] || ''))) problems.push(`${key} must be a #rrggbb colour`);
  if (!ISO.test(String(c.starts || '')) || !ISO.test(String(c.ends || ''))) problems.push('starts and ends must be YYYY-MM-DD');
  else {
    const days = (Date.parse(`${c.ends}T00:00:00Z`) - Date.parse(`${c.starts}T00:00:00Z`)) / DAY;
    if (!(days >= SPONSOR_POLICY.minDays && days <= SPONSOR_POLICY.maxDays)) problems.push(`a campaign runs ${SPONSOR_POLICY.minDays} to ${SPONSOR_POLICY.maxDays} days`);
  }
  if (c.link != null && !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s]*)?$/i.test(String(c.link))) problems.push('link must be https');
  for (const key of Object.keys(c)) if (FORBIDDEN_KEY_PATTERN.test(key)) problems.push(`forbidden key "${key}": sponsors cannot touch gameplay`);
  if (c.audio || c.sound || c.popup || c.interstitial) problems.push('sponsors may not use sound or pop-ups');
  const creative = problems.length ? null : {
    id: c.id, brand, bg: c.bg, fg: c.fg, fg2: c.fg2, head, sub, foot, sponsored: true, label: SPONSOR_POLICY.disclosureLabel,
  };
  return { ok: problems.length === 0, problems, creative };
}

/** Campaigns running on `now` (valid, inside their dates, capped). Invalid campaigns are skipped, never shown. */
export function activeCampaigns(file, now = new Date()) {
  const list = file && Array.isArray(file.campaigns) ? file.campaigns : [];
  const t = now instanceof Date ? now.getTime() : Number(now);
  const out = [];
  for (const c of list) {
    const checked = validateCampaign(c);
    if (!checked.ok) continue;
    const start = Date.parse(`${c.starts}T00:00:00Z`);
    const end = Date.parse(`${c.ends}T23:59:59Z`);
    if (t >= start && t <= end) out.push(checked.creative);
    if (out.length >= SPONSOR_POLICY.maxCampaigns) break;
  }
  return out;
}

/**
 * Builds the billboard rotation: the house ads with sponsored ones spread between them, never more than
 * SPONSOR_POLICY.maxSponsoredShare of the list. With no campaigns the result is exactly the house list.
 */
export function resolveBillboards(house, campaigns) {
  const base = Array.isArray(house) ? house.slice() : [];
  const sponsors = Array.isArray(campaigns) ? campaigns.slice() : [];
  if (!sponsors.length || !base.length) return base;
  // s / (h + s) <= share  =>  s <= share * h / (1 - share)
  const cap = Math.floor((SPONSOR_POLICY.maxSponsoredShare * base.length) / (1 - SPONSOR_POLICY.maxSponsoredShare));
  const use = sponsors.slice(0, Math.max(0, cap));
  if (!use.length) return base;
  const out = [];
  const every = Math.max(1, Math.floor(base.length / use.length));
  let s = 0;
  base.forEach((entry, i) => {
    out.push(entry);
    if (s < use.length && (i + 1) % every === 0) { out.push(use[s]); s += 1; }
  });
  while (s < use.length) { out.push(use[s]); s += 1; }
  return out;
}

/** Brand-partnership templates. All are off. A partner pays for visibility or a shared event, never for an advantage. */
export const PARTNERSHIP_TEMPLATES = Object.freeze([
  Object.freeze({ id: 'sponsored-route', enabled: false, what: 'A route challenge with the partner named on the card and a naira prize from the game', never: 'a gameplay advantage' }),
  Object.freeze({ id: 'branded-billboard', enabled: false, what: 'Billboards on the roadside, marked AD', never: 'sound or a pop-up' }),
  Object.freeze({ id: 'partner-livery', enabled: false, what: 'A limited-run paint made with the brand, earned by a challenge or bought like any paint, and kept forever', never: 'a stat change' }),
  Object.freeze({ id: 'event-day', enabled: false, what: 'A themed street day (market day, Sallah) with the partner credited', never: 'real-money prizes' }),
]);

// ---------------------------------------------------------------------------------------------------------------------
// Revenue model (owner's calculator)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * monthly revenue in naira = cosmetic sales + sponsorship. No prediction is made: every input is the owner's.
 * - monthlyActive: players who open the game in a month
 * - payerRate: share of them who spend any real money in a month (0..1)
 * - arppuNgn: average real money per paying player per month
 * - billboardSlots: sponsored boards running
 * - monthlyImpressionsPerSlot: times a board is seen per month, all players together
 * - cpmNgn: price for 1000 sightings
 * - sponsoredRoutes, routeFeeNgn: monthly fee per sponsored route
 * - processorFeePct: payment company fee taken from cosmetic sales (percentage)
 */
export function revenueModel(input = {}) {
  const n = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const mau = Math.max(0, n(input.monthlyActive));
  const payerRate = Math.min(1, Math.max(0, n(input.payerRate)));
  const arppu = Math.max(0, n(input.arppuNgn));
  const fee = Math.min(100, Math.max(0, n(input.processorFeePct, 3)));
  const gross = mau * payerRate * arppu;
  const net = gross * (1 - fee / 100);
  const ads = Math.max(0, n(input.billboardSlots)) * (Math.max(0, n(input.monthlyImpressionsPerSlot)) / 1000) * Math.max(0, n(input.cpmNgn));
  const routes = Math.max(0, n(input.sponsoredRoutes)) * Math.max(0, n(input.routeFeeNgn));
  const total = net + ads + routes;
  return {
    payers: Math.round(mau * payerRate),
    cosmeticGrossNgn: Math.round(gross),
    cosmeticNetNgn: Math.round(net),
    billboardNgn: Math.round(ads),
    sponsoredRouteNgn: Math.round(routes),
    totalNgn: Math.round(total),
    perPlayerNgn: mau ? Math.round((total / mau) * 100) / 100 : 0,
  };
}

/** The paths a player can take, from free to supporter. Shown in the store and in docs/MONETIZATION.md. */
export const UPGRADE_PATHS = Object.freeze([
  Object.freeze({ id: 'free', title: 'Play free', text: 'Every route, every mission and every driver level. Paints unlock as you level.' }),
  Object.freeze({ id: 'earn', title: 'Earn with naira', text: 'Premium paints, skins and the nameplate are all bought with the wallet you earn driving.' }),
  Object.freeze({ id: 'season', title: 'Seasons', text: 'Sallah, Independence, Democracy Day and Harmattan items return every year. Own them once, keep them forever.' }),
  Object.freeze({ id: 'support', title: 'Support the game', text: 'When real-money payments open, paying only gets the same cosmetics sooner. A Founder\'s Frame says you backed the game.' }),
]);

export const FAIRNESS_PLEDGE = 'Nothing in the store changes fares, speed, fuel, damage, passengers, XP or reputation. Everything can be earned with naira.';
