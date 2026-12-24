import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAINTS, ROUTES } from '../js/config.js';
import { KEKE_CLASSES } from '../js/KanoProgression.mjs';
import {
  CATALOG, auditCatalog, catalogById, SEASON_LABELS, seasonWindows, activeSeasons, nextSeasonStart, isAvailable,
  emptyEntitlements, cleanEntitlements, ownsItem, priceFor, whyNotBuyable, buyWithNaira, grantItem, equipSkin, equipNameplate, setPlateFrame,
  createPaymentGateway, SPONSOR_POLICY, validateCampaign, activeCampaigns, resolveBillboards, PARTNERSHIP_TEMPLATES,
  revenueModel, NAMEPLATE_PHRASES, CASH_LIMITS,
} from '../js/KanoMonetization.mjs';
import { bulbPositions, pennantAnchors, PLATE, KEKE, PENNANT_COLOURS } from '../js/KanoKekeSkinLayout.mjs';
import { equippedSignature } from '../js/KanoKekeSkins.js';

const ctx = { paints: PAINTS, routes: ROUTES, classes: KEKE_CLASSES.map((c) => c.id) };
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const day = (y, m, d) => new Date(Date.UTC(y, m - 1, d, 12));
const byId = catalogById();
const wallet = (money, extra = {}) => ({ money, unlockedPaints: ['gold'], entitlements: emptyEntitlements(), ...extra });

// ---------------------------------------------------------------- fairness

test('the shipped catalog passes the fairness audit', () => {
  const result = auditCatalog(CATALOG, ctx);
  assert.deepEqual(result.problems, []);
  assert.equal(result.ok, true);
});

test('every item has a whole-number naira price, so all of it can be earned in play', () => {
  for (const entry of CATALOG) assert.ok(Number.isInteger(entry.naira) && entry.naira > 0, entry.id);
});

test('cash prices stay inside the limits and are multiples of 50', () => {
  for (const entry of CATALOG) {
    if (!entry.cash) continue;
    assert.ok(entry.cash.ngn >= CASH_LIMITS.minNgn && entry.cash.ngn <= CASH_LIMITS.maxNgn, entry.id);
    assert.equal(entry.cash.ngn % 50, 0, entry.id);
  }
});

test('the audit rejects anything that would be pay-to-win, random, limited or unearnable', () => {
  const base = CATALOG.find((c) => c.id === 'skin-underglow');
  const bad = (patch) => auditCatalog([{ ...base, ...patch }], ctx).problems.length > 0;
  assert.equal(bad({}), false);
  assert.equal(bad({ effect: { type: 'accessory', accessory: 'x', fareMultiplier: 1.1 } }), true, 'fare boost');
  assert.equal(bad({ effect: { type: 'accessory', accessory: 'x', fuelUse: 0.9 } }), true, 'fuel');
  assert.equal(bad({ effect: { type: 'accessory', accessory: 'x', damageTaken: 0.8 } }), true, 'damage');
  assert.equal(bad({ xpBoost: 2 }), true, 'xp boost');
  assert.equal(bad({ effect: { type: 'speed' } }), true, 'non-cosmetic effect type');
  assert.equal(bad({ random: true }), true, 'randomised');
  assert.equal(bad({ odds: [0.1, 0.9] }), true, 'odds');
  assert.equal(bad({ expiresAt: '2027-01-01' }), true, 'expiry');
  assert.equal(bad({ limited: true }), true, 'limited');
  assert.equal(bad({ naira: undefined }), true, 'cash-only item');
  assert.equal(bad({ cash: { ngn: 50000 } }), true, 'cash price too high');
  assert.equal(bad({ cash: { ngn: 120 } }), true, 'cash price too low');
  assert.equal(bad({ season: 'new-year' }), true, 'unknown season');
  assert.equal(bad({ kind: 'class' }), true, 'unknown kind');
});

test('keke classes, levels and XP cannot be sold', () => {
  for (const cls of KEKE_CLASSES) assert.equal(auditCatalog([{ ...byId.get('skin-underglow'), id: cls.id }], ctx).ok, false, cls.id);
  const ids = CATALOG.map((c) => c.id).join(' ');
  assert.doesNotMatch(ids, /xp|level|fare|fuel|speed|class/);
});

test('bundles never cost more than their parts and discounts stay under 20%', () => {
  const bundle = byId.get('bundle-sallah');
  const sum = bundle.contents.reduce((a, id) => a + byId.get(id).naira, 0);
  assert.ok(bundle.naira <= sum && bundle.naira >= sum * 0.8);
  assert.equal(auditCatalog([...CATALOG.filter((c) => c.id !== 'bundle-sallah'), { ...bundle, naira: sum + 1 }], ctx).ok, false);
  assert.equal(auditCatalog([...CATALOG.filter((c) => c.id !== 'bundle-sallah'), { ...bundle, naira: Math.floor(sum * 0.5) }], ctx).ok, false);
});

test('route packs are planned only, and never include a route that is already free', () => {
  const packs = CATALOG.filter((c) => c.kind === 'route-pack');
  assert.ok(packs.length >= 3);
  for (const pack of packs) assert.equal(pack.status, 'planned', pack.id);
  const taken = auditCatalog([{ ...packs[0], routes: [ROUTES[0].id] }], ctx);
  assert.equal(taken.ok, false);
  const state = wallet(1_000_000);
  assert.equal(buyWithNaira(state, packs[0].id, day(2027, 3, 1)).ok, false, 'a planned pack cannot be bought');
  assert.equal(state.money, 1_000_000);
});

test('premium paints in the catalog match config.js (same price, premium flag, real colour)', () => {
  const paints = CATALOG.filter((c) => c.kind === 'paint');
  assert.equal(paints.length, 4);
  for (const entry of paints) {
    const paint = PAINTS.find((p) => p.id === entry.effect.paintId);
    assert.ok(paint, entry.id);
    assert.equal(paint.premium, true);
    assert.equal(paint.store, true);
    assert.equal(paint.price, entry.naira, `${entry.id} price differs from config.js`);
    assert.match(paint.color, /^#[0-9a-f]{6}$/i);
  }
  const colours = PAINTS.map((p) => p.color.toLowerCase());
  assert.equal(new Set(colours).size, colours.length, 'no two paints share a colour');
});

// ---------------------------------------------------------------- seasons

test('Sallah, Independence, Democracy Day and Harmattan windows', () => {
  assert.ok(activeSeasons(day(2027, 3, 1)).includes('sallah'), 'ten days before Eid');
  assert.ok(activeSeasons(day(2027, 3, 15)).includes('sallah'), 'a week after');
  assert.ok(!activeSeasons(day(2027, 4, 5)).includes('sallah'));
  assert.ok(activeSeasons(day(2027, 5, 10)).includes('sallah'), 'Eid al-Adha 2027');
  assert.ok(activeSeasons(day(2027, 10, 1)).includes('independence'));
  assert.ok(!activeSeasons(day(2027, 10, 20)).includes('independence'));
  assert.ok(activeSeasons(day(2027, 6, 12)).includes('democracy-day'));
  assert.ok(activeSeasons(day(2026, 12, 24)).includes('harmattan'));
  assert.ok(activeSeasons(day(2027, 1, 20)).includes('harmattan'), 'harmattan runs across new year');
  assert.deepEqual(activeSeasons(day(2027, 8, 1)), []);
  assert.deepEqual(activeSeasons(new Date('nope')), []);
});

test('every season in the catalog is known, and every season recurs in the next five years', () => {
  for (const entry of CATALOG) if (entry.season) assert.ok(SEASON_LABELS[entry.season], entry.id);
  for (const id of Object.keys(SEASON_LABELS)) {
    const years = new Set(seasonWindows(2027, 2031).filter((w) => w.id === id).map((w) => new Date(w.start).getUTCFullYear()));
    assert.ok(years.size >= 4, `${id} appears in ${years.size} years`);
  }
  const next = nextSeasonStart('sallah', day(2027, 4, 10));
  assert.ok(next && next > day(2027, 4, 10).getTime());
});

test('a season only decides when an item can be bought: owned items stay owned', () => {
  const lights = byId.get('skin-sallah-lights');
  assert.equal(isAvailable(lights, day(2027, 3, 5)), true);
  assert.equal(isAvailable(lights, day(2027, 8, 1)), false);
  const state = wallet(50_000);
  assert.equal(buyWithNaira(state, lights.id, day(2027, 8, 1)).ok, false, 'out of season');
  assert.equal(state.money, 50_000, 'nothing is charged out of season');
  assert.equal(buyWithNaira(state, lights.id, day(2027, 3, 5)).ok, true);
  assert.equal(state.money, 50_000 - lights.naira);
  assert.equal(ownsItem(state, lights), true);
  assert.equal(equipSkin(state, lights.id).ok, true);
  assert.equal(equipSkin(state, lights.id, CATALOG).ok, true, 'can be worn in any month');
});

// ---------------------------------------------------------------- entitlements

test('cleanEntitlements drops unknown items, bad sources and equipped things the player does not own', () => {
  const dirty = {
    owned: { 'skin-underglow': { at: 5, source: 'naira' }, 'skin-fake': { at: 1, source: 'naira' }, 'skin-sallah-lights': { at: 'x', source: 'hacked' }, 'paint-ankara-lime': { at: 1, source: 'naira' } },
    equipped: { skin: 'skin-durbar-pennants', nameplate: 'sannu', frame: true },
  };
  const clean = cleanEntitlements(dirty);
  assert.deepEqual(Object.keys(clean.owned).sort(), ['skin-sallah-lights', 'skin-underglow']);
  assert.equal(clean.owned['skin-sallah-lights'].source, 'gift');
  assert.equal(clean.owned['skin-sallah-lights'].at, 0);
  assert.equal(clean.equipped.skin, null);
  assert.equal(clean.equipped.nameplate, null);
  assert.equal(clean.equipped.frame, false);
  for (const junk of [null, undefined, 5, 'x', [], { owned: 3, equipped: 'x' }]) assert.deepEqual(cleanEntitlements(junk), emptyEntitlements());
});

test('buying with naira charges once, grants the item and refuses a second purchase', () => {
  const state = wallet(5000);
  const plate = byId.get('plate-phrases');
  assert.match(whyNotBuyable(wallet(10), plate), /^You need/);
  const first = buyWithNaira(state, plate.id, day(2027, 6, 1));
  assert.equal(first.ok, true);
  assert.equal(state.money, 5000 - plate.naira);
  assert.equal(state.entitlements.owned['plate-phrases'].source, 'naira');
  const again = buyWithNaira(state, plate.id, day(2027, 6, 1));
  assert.equal(again.ok, false);
  assert.equal(state.money, 5000 - plate.naira, 'no second charge');
});

test('premium paints go into unlockedPaints (the existing paint list)', () => {
  const state = wallet(20_000);
  const entry = byId.get('paint-ankara-lime');
  assert.equal(buyWithNaira(state, entry.id).ok, true);
  assert.ok(state.unlockedPaints.includes('ankara-lime'));
  assert.equal(ownsItem(state, entry), true);
  assert.equal(state.money, 20_000 - entry.naira);
});

test('a bundle is pro-rated for parts you already own and grants every part', () => {
  const bundle = byId.get('bundle-sallah');
  const full = wallet(20_000);
  assert.equal(priceFor(full, bundle), bundle.naira);
  assert.equal(buyWithNaira(full, bundle.id, day(2027, 3, 5)).ok, true);
  assert.equal(full.money, 20_000 - bundle.naira);
  assert.ok(full.entitlements.owned['skin-sallah-lights'] && full.entitlements.owned['skin-durbar-pennants']);
  assert.equal(buyWithNaira(full, bundle.id, day(2027, 3, 5)).ok, false, 'owning every part means owning the bundle');

  const partial = wallet(20_000);
  grantItem(partial, byId.get('skin-sallah-lights'), 'earned');
  const price = priceFor(partial, bundle);
  assert.ok(price < bundle.naira && price > 0);
  assert.ok(price <= byId.get('skin-durbar-pennants').naira, 'never more than the missing part alone');
  assert.equal(buyWithNaira(partial, bundle.id, day(2027, 3, 5)).ok, true);
  assert.equal(partial.money, 20_000 - price);
});

test("the Founder's Frame needs the nameplate first, and equipping needs ownership", () => {
  const state = wallet(100_000);
  const frame = byId.get('plate-founder-frame');
  assert.match(whyNotBuyable(state, frame), /Needs Rear Nameplate/);
  assert.equal(equipNameplate(state, 'sannu').ok, false);
  assert.equal(setPlateFrame(state, true).ok, false);
  assert.equal(equipSkin(state, 'skin-underglow').ok, false);
  buyWithNaira(state, 'plate-phrases');
  assert.equal(equipNameplate(state, 'nope').ok, false);
  assert.equal(equipNameplate(state, 'sannu').ok, true);
  assert.equal(buyWithNaira(state, frame.id).ok, true);
  assert.equal(setPlateFrame(state, true).ok, true);
  assert.deepEqual(state.entitlements.equipped, { skin: null, nameplate: 'sannu', frame: true });
  assert.equal(equippedSignature(state), '-|sannu|f');
});

test('nameplates are a fixed list of phrases, so there is no free text to moderate', () => {
  assert.equal(NAMEPLATE_PHRASES.length, 4);
  for (const p of NAMEPLATE_PHRASES) assert.match(p.text, /^[A-Z ]{3,16}$/);
});

// ---------------------------------------------------------------- payments

test('payments are off by default: the gateway refuses everything', async () => {
  const gateway = createPaymentGateway();
  assert.equal(gateway.configured, false);
  assert.deepEqual(await gateway.startPurchase(byId.get('skin-underglow')), { ok: false, reason: 'payments-not-configured' });
  const state = wallet(0);
  assert.deepEqual(await gateway.completePurchase(state, byId.get('skin-underglow'), 'ref-1'), { ok: false, reason: 'payments-not-configured' });
  assert.deepEqual(state.entitlements, emptyEntitlements());
  assert.equal(createPaymentGateway({ id: 'half-built' }).configured, false);
});

test('a purchase is granted only when the server verifies the same item and reference, once', async () => {
  const entry = byId.get('skin-underglow');
  const server = {};
  const provider = {
    id: 'test-double',
    async createCheckout(item) { return { checkoutUrl: 'https://pay.example/x', reference: `ref-${item.sku}` }; },
    async verify(reference) { return server[reference]; },
  };
  const gateway = createPaymentGateway(provider);
  assert.equal(gateway.configured, true);
  const started = await gateway.startPurchase(entry);
  assert.equal(started.ok, true);
  const ref = started.checkout.reference;

  const state = wallet(0);
  server[ref] = { paid: true, sku: entry.id, reference: ref };                       // no serverVerified flag
  assert.equal((await gateway.completePurchase(state, entry, ref)).reason, 'not-verified');
  server[ref] = { serverVerified: true, paid: false, sku: entry.id, reference: ref }; // not paid
  assert.equal((await gateway.completePurchase(state, entry, ref)).reason, 'not-verified');
  server[ref] = { serverVerified: true, paid: true, sku: 'skin-sallah-lights', reference: ref }; // someone else's item
  assert.equal((await gateway.completePurchase(state, entry, ref)).reason, 'not-verified');
  assert.equal(ownsItem(state, entry), false);

  server[ref] = { serverVerified: true, paid: true, sku: entry.id, reference: ref };
  assert.equal((await gateway.completePurchase(state, entry, ref)).ok, true);
  assert.equal(state.entitlements.owned[entry.id].source, 'purchase');
  assert.equal((await gateway.completePurchase(state, entry, ref)).reason, 'already-used', 'a reference works once');

  const broken = createPaymentGateway({ ...provider, async verify() { throw new Error('offline'); } });
  assert.equal((await broken.completePurchase(wallet(0), entry, 'r')).reason, 'verify-failed');
  assert.equal((await gateway.startPurchase(byId.get('route-pack-old-city'))).reason, 'not-for-sale', 'planned items cannot be sold');
});

// ---------------------------------------------------------------- sponsors

const campaign = (patch = {}) => ({
  id: 'example-brand', brand: 'Example Brand', headline: 'Stay cool', sub: 'Ask at any kiosk', foot: 'example.example',
  bg: '#0d3b66', fg: '#ffd84a', fg2: '#ffffff', starts: '2027-01-04', ends: '2027-02-01', link: 'https://example.example', ...patch,
});

test('sponsor campaigns are checked field by field', () => {
  const ok = validateCampaign(campaign());
  assert.equal(ok.ok, true, ok.problems.join('; '));
  assert.equal(ok.creative.head, 'STAY COOL');
  assert.equal(ok.creative.sponsored, true);
  assert.equal(ok.creative.label, 'AD');
  const rejects = [
    [{ id: 'X' }, 'id'], [{ headline: 'x'.repeat(40) }, 'headline too long'], [{ bg: 'blue' }, 'colour'],
    [{ starts: '2027-01-04', ends: '2027-01-06' }, 'too short'], [{ starts: '2027-01-04', ends: '2028-01-04' }, 'too long'],
    [{ link: 'http://example.example' }, 'insecure link'], [{ link: 'javascript:alert(1)' }, 'script link'],
    [{ fareMultiplier: 2 }, 'gameplay key'], [{ audio: true }, 'sound'], [{ popup: true }, 'popup'],
  ];
  for (const [patch, why] of rejects) assert.equal(validateCampaign(campaign(patch)).ok, false, why);
  assert.equal(validateCampaign(null).ok, false);
});

test('only valid campaigns inside their dates run, capped at the policy maximum', () => {
  const file = { campaigns: [campaign(), campaign({ id: 'late-brand', starts: '2027-06-01', ends: '2027-06-30' }), campaign({ id: 'bad-brand', bg: 'red' })] };
  assert.deepEqual(activeCampaigns(file, day(2027, 1, 10)).map((c) => c.id), ['example-brand']);
  assert.deepEqual(activeCampaigns(file, day(2027, 12, 1)), []);
  assert.deepEqual(activeCampaigns({}, day(2027, 1, 10)), []);
  assert.deepEqual(activeCampaigns(null, day(2027, 1, 10)), []);
  const many = { campaigns: Array.from({ length: 12 }, (_, i) => campaign({ id: `brand-${i + 10}` })) };
  assert.equal(activeCampaigns(many, day(2027, 1, 10)).length, SPONSOR_POLICY.maxCampaigns);
});

test('sponsored boards never exceed 40% of the rotation, and no campaigns means house ads only', () => {
  const house = Array.from({ length: 10 }, (_, i) => ({ head: `HOUSE ${i}` }));
  assert.deepEqual(resolveBillboards(house, []), house);
  assert.deepEqual(resolveBillboards(house, undefined), house);
  for (const sponsors of [1, 3, 6, 12]) {
    const list = resolveBillboards(house, Array.from({ length: sponsors }, (_, i) => ({ head: `AD ${i}`, sponsored: true })));
    const sponsored = list.filter((c) => c.sponsored).length;
    assert.ok(sponsored / list.length <= SPONSOR_POLICY.maxSponsoredShare + 1e-9, `${sponsors} requested -> ${sponsored}/${list.length}`);
    assert.equal(list.filter((c) => !c.sponsored).length, house.length, 'every house ad stays');
  }
  const small = resolveBillboards(house.slice(0, 2), Array.from({ length: 5 }, () => ({ sponsored: true })));
  assert.ok(small.filter((c) => c.sponsored).length / small.length <= 0.4 + 1e-9);
});

test('the policy forbids sound, interstitials and gameplay effects, and every partnership template is off', () => {
  assert.equal(SPONSOR_POLICY.audio, false);
  assert.equal(SPONSOR_POLICY.interstitials, false);
  assert.equal(SPONSOR_POLICY.gameplayEffects, false);
  assert.equal(SPONSOR_POLICY.disclosureLabel, 'AD');
  assert.ok(PARTNERSHIP_TEMPLATES.length >= 4);
  for (const t of PARTNERSHIP_TEMPLATES) { assert.equal(t.enabled, false, t.id); assert.ok(t.never, t.id); }
});

test('public/sponsors.json ships with no campaigns, and the documented example is valid', () => {
  const shipped = JSON.parse(read('public/sponsors.json'));
  assert.deepEqual(shipped.campaigns, []);
  const example = JSON.parse(read('docs/sponsors.example.json'));
  assert.ok(example.campaigns.length >= 1);
  for (const c of example.campaigns) assert.equal(validateCampaign(c).ok, true, validateCampaign(c).problems.join('; '));
});

test('the billboard module reads sponsors lazily, marks them AD and does nothing without campaigns', () => {
  const ads = read('js/KanoRoadsideAdsUpgrade.js');
  assert.match(ads, /import\('\.\/KanoMonetization\.mjs'\)/, 'loaded on demand, not at start-up');
  assert.doesNotMatch(ads, /^import .*KanoMonetization/m);
  assert.match(ads, /fetch\('\/sponsors\.json'/);
  assert.match(ads, /skin\.sponsored/);
  assert.match(ads, /skin\.label \|\| 'AD'/);
  assert.match(ads, /next\.length === HOUSE_SKINS\.length\) return/);
  assert.match(ads, /kanoSponsorsEnabled === false/);
});

// ---------------------------------------------------------------- revenue model

test('revenueModel is plain arithmetic on the owner\'s own inputs', () => {
  const r = revenueModel({ monthlyActive: 10000, payerRate: 0.02, arppuNgn: 900, processorFeePct: 3, billboardSlots: 3, monthlyImpressionsPerSlot: 120000, cpmNgn: 1000, sponsoredRoutes: 1, routeFeeNgn: 50000 });
  assert.equal(r.payers, 200);
  assert.equal(r.cosmeticGrossNgn, 180000);
  assert.equal(r.cosmeticNetNgn, 174600);
  assert.equal(r.billboardNgn, 360000);
  assert.equal(r.sponsoredRouteNgn, 50000);
  assert.equal(r.totalNgn, 584600);
  assert.equal(revenueModel().totalNgn, 0);
  assert.equal(revenueModel({ monthlyActive: -5, payerRate: 9, arppuNgn: 100 }).payers, 0);
  assert.equal(revenueModel({ monthlyActive: 100, payerRate: 5, arppuNgn: 10, processorFeePct: 0 }).cosmeticGrossNgn, 1000, 'payer rate is capped at 100%');
});

// ---------------------------------------------------------------- skins

test('skin accessories sit on the keke: bulbs on the roof rim, flags on the canopy edge, plate between the rear lights', () => {
  for (const [x, y, z] of bulbPositions()) {
    assert.ok(Math.abs(x) <= KEKE.halfWidth - 0.1, 'bulbs stay inside the body width');
    assert.ok(y >= 1.4 && y <= KEKE.roofY, 'bulbs on the roof rim');
    assert.ok(z >= KEKE.canopyFrontZ - 0.01 && z <= KEKE.canopyRearZ + 0.05);
  }
  assert.ok(bulbPositions().length >= 30 && bulbPositions().length <= 48, 'a few draw calls, a few thousand triangles at most');
  const flags = pennantAnchors();
  assert.ok(flags.length >= 20 && flags.length <= 40);
  for (const f of flags) { assert.ok(f.at[1] < KEKE.roofY); assert.ok(['rear', 'left', 'right'].includes(f.facing)); }
  assert.ok(PLATE.width / 2 < 0.36, 'the plate fits between the rear lights (x 0.36)');
  assert.ok(PLATE.at[2] > KEKE.canopyRearZ, 'the plate is behind the body');
  assert.deepEqual(PENNANT_COLOURS['independence-bunting'], ['#008751', '#ffffff', '#008751']);
});

test('equippedSignature changes only when the choice does', () => {
  assert.equal(equippedSignature({}), '-|-|-');
  assert.equal(equippedSignature({ entitlements: { owned: { 'skin-underglow': { at: 1, source: 'naira' } }, equipped: { skin: 'skin-underglow' } } }), 'skin-underglow|-|-');
  assert.equal(equippedSignature({ entitlements: { owned: {}, equipped: { skin: 'skin-underglow' } } }), '-|-|-', 'an unowned skin is never worn');
});

// ---------------------------------------------------------------- wiring

test('the store and skins load after the keke arrives, and the start-up list stays out of them', () => {
  const ui = read('js/ui.js');
  assert.match(ui, /import\('\.\/KanoStorePanel\.js'\)\.then\(\(panel\) => panel\.renderStorePanel\(this\)\)/);
  assert.doesNotMatch(ui, /^import .*KanoStorePanel/m);
  const wpi = read('js/KanoWorldPerformanceInstancingUpgrade.js');
  assert.match(wpi, /import '\.\/KanoKekeSkins\.js';/);
  const preload = read('scripts/generate-preload.mjs');
  assert.match(preload, /'js\/KanoStorePanel\.js'/);
  assert.match(preload, /'js\/KanoMonetization\.mjs'/);
  const startup = read('kano-preload.js');
  assert.doesNotMatch(startup, /KanoStorePanel|KanoMonetization|KanoKekeSkins/);
});

test('the store panel shows no cash button unless a payment provider is configured, and says the fairness pledge', () => {
  const panel = read('js/KanoStorePanel.js');
  assert.match(panel, /gateway\.configured && entry\.cash/);
  assert.match(panel, /FAIRNESS_PLEDGE/);
  assert.match(panel, /window\.kanoPaymentProvider \|\| null/);
});

test('the save file keeps skins and nameplates, and the module never touches gameplay numbers', () => {
  const source = read('js/KanoKekeSkins.js') + read('js/KanoStorePanel.js') + read('js/KanoMonetization.mjs');
  assert.doesNotMatch(source, /\.s\.(fare|speed|fuel|damage|xp)|econ\.|game\.s\./);
});
