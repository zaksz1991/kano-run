# Kano Run: monetization framework (Phase 8)

**One rule: nothing in the store changes how well you play.** No item touches fares, speed, fuel, damage, passengers, XP, reputation or
streaks. Nothing is random (no crates, no odds), nothing expires, and everything can be earned with the naira you collect driving.
`npm test` enforces this: `auditCatalog()` in `js/KanoMonetization.mjs` fails the build if an item breaks the rule.

No real money is taken anywhere in the game today. The framework is built so that it can be, safely, when you decide.

## What is in the game now

| Part | What it is | Where |
|---|---|---|
| Premium paints | Kantin Kwari Magenta, Ankara Lime, Zaria Copper, Harbour Sky (naira only) | `js/config.js` PAINTS, KEKE STORE in the Garage |
| Skins | Sallah Lights, Durbar Pennants, Independence Bunting, Night Underglow | `js/KanoKekeSkins.js`, `js/KanoKekeSkinLayout.mjs` |
| Nameplate | A Hausa phrase on the rear plate (Sannu da zuwa, Allah ya kiyaye, Mu tafi, Kano Run), plus a gold Founder's Frame | `js/KanoKekeSkins.js` |
| Seasons | Sallah, Independence, Democracy Day, Harmattan windows; a season only decides when an item can be **bought**. Owned items stay yours. | `seasonWindows()` |
| Bundle | Sallah Bundle (lights + pennants, 15% cheaper than buying both; the audit caps a discount at 20%, and a player who owns one part pays only for the other) | catalog |
| Route packs | Old City, Sharada & Bompai, Zaria Road. **Planned**, not for sale. The routes in the game now stay free. | catalog (`status: 'planned'`) |
| Sponsor billboards | Roadside boards read `public/sponsors.json`. It ships empty, so only Ruffneck's own ads show. | `js/KanoRoadsideAdsUpgrade.js` |
| Sponsored routes | Three challenge routes with made-up sponsors and naira prizes from the game | `js/KanoSponsoredRoutes.js` |
| Payments | A gateway adapter that is **off**. The Garage shows no cash buttons. | `createPaymentGateway()` |

The Garage "SKINS & NAMEPLATE" section loads only when the Garage opens (`js/KanoStorePanel.js`), so it adds nothing to the first download.

## Pricing recommendations

Two prices exist for every item. **Naira** is the in-game price, paid from the wallet. **Cash** is the recommended real price, shown only if a payment provider is configured. Real money buys the same item sooner; it never buys anything naira cannot.

| Tier | Items | In-game naira | Recommended cash |
|---|---|---|---|
| Standard | Rear nameplate | 2,500 | 400 |
| Collector (seasonal) | Durbar Pennants, Independence Bunting / Sallah Lights | 3,500 / 4,500 | 500 / 600 |
| Collector bundle | Sallah Bundle | 6,800 | 900 |
| Premium | Night Underglow | 8,000 | 1,000 |
| Premium paints | Magenta, Lime / Copper / Sky | 9,500 / 11,000 / 12,000 | 700 / 800 / 900 |
| Supporter | Founder's Frame | 20,000 | 1,500 |
| Route packs (planned) | Old City, Sharada & Bompai / Zaria Road | 15,000 / 18,000 | 1,200 / 1,400 |

Why these numbers (they are recommendations, not measured prices):
- **Cash prices stay between 300 and 5,000 naira** (the audit enforces it). Players here pay small amounts; a 500 to 1,000 naira impulse purchase is the target.
- **Naira prices are meant to be reachable by a regular free player.** I have not measured how fast players earn naira, so check your own players' earnings and tune. If everyone buys with cash because earning is too slow, lower the naira prices.
- **Seasonal items are cheaper** because they are timed. They return every year, so nobody is punished for missing a season.
- **The founder's frame is the only "support the game" item**, and it is only a gold border.

## Upgrade paths

1. **Play free:** every route, every mission, every driver level, paints from levels.
2. **Earn with naira:** premium paints, skins and the nameplate from the wallet you build driving.
3. **Seasons:** each festival brings its items back. Buy once, keep forever.
4. **Support the game:** when payments open, paying gets the same cosmetics sooner. A Founder's Frame shows you backed it.
5. **Partners:** a brand can sponsor a billboard, a route, a livery or a street-day. Players never pay for that and never lose anything.

## Future DLC roadmap (a plan, not a promise)

| When | Content | Type |
|---|---|---|
| Mar 2027 | Sallah season (Eid al-Fitr is about 9 March 2027): lights, pennants, bundle return | Season |
| Q2 2027 | **Old City Pack**: Kofar Mata to Kurmi through the walled city (needs new road models) | Route pack |
| Jun 2027 | Democracy Day: a free commemorative paint | Season |
| Sep to Oct 2027 | Independence bunting returns; a new green-white-green livery | Season |
| Q4 2027 | **Sharada & Bompai Pack**: factories and dock-side traffic | Route pack |
| Nov 2027 to Feb 2028 | Harmattan collection: dust-coloured paints, a scarf accessory | Season |
| 2028 | **Zaria Road Pack**: the long road north | Route pack |

A route pack needs real work: new road, new junctions and models you provide. That is why it is last in line, and why existing routes stay free.

## Sponsors and brand partnerships

Policy (in `SPONSOR_POLICY`, enforced in code and tests):
- At most **40%** of the billboard rotation is sponsored.
- Every sponsored board carries an **AD** label.
- No sound, no pop-ups, nothing that blocks play.
- A sponsor pays for **visibility only**. No gameplay advantage, ever. A campaign file that contains a stat key is rejected.
- A campaign runs 7 to 120 days. An invalid campaign is ignored, never shown.

To add a campaign, edit `public/sponsors.json`. `docs/sponsors.example.json` shows every field. Text is upper-cased and limited in length so it fits the board. `link` must be https.

Partnership templates (all off): sponsored route, branded billboard, partner livery (a limited-run paint made with the brand, earned by a challenge or bought like any paint, kept forever), event day. See `PARTNERSHIP_TEMPLATES`.

The game ships with **no real brand**. Use only brands that have agreed to appear.

**Before selling billboards you need numbers.** The game has no analytics yet, so there is no count of how many times a board is seen. Add a privacy-respecting count first, then quote sponsors from real data.

## Revenue model

`revenueModel()` is a calculator, not a forecast:

```
cosmetic net = monthly players x payer rate x average spend per payer x (1 - processor fee)
sponsorship  = boards x (sightings per board / 1000) x price per 1000 sightings + sponsored routes x monthly fee
```

Illustrative scenarios (every input is an assumption to replace with your own data; 12 sightings per player per board per month, a price of 1,000 naira per 1,000 sightings, 3% fee as a placeholder):

| | Starting | Growing | Established |
|---|---|---|---|
| Monthly players | 2,000 | 10,000 | 50,000 |
| Payers (1% / 2% / 3%) | 20 | 200 | 1,500 |
| Spend per payer | 800 | 900 | 1,000 |
| Cosmetic net | 15,520 | 174,600 | 1,455,000 |
| Billboards (2 / 3 / 4) | 48,000 | 360,000 | 2,400,000 |
| Sponsored routes (0 / 1 at 50,000 / 3 at 75,000) | 0 | 50,000 | 225,000 |
| **Total naira per month** | **63,520** | **584,600** | **4,080,000** |

Sponsorship is the larger share in these scenarios because a small payer rate is realistic for free games. That is also why the store is kept friendly: the audience is the asset.

## Turning real-money payments on

Do not enable this until the server side exists.

1. Pick a processor that works for Nigerian customers (for example Paystack or Flutterwave; check their current fees, supported payment methods and merchant requirements).
2. Add a server route on Vercel (`api/store/checkout.js`, `api/store/verify.js`) that creates the checkout with your **secret key** (kept in an environment variable, never in the browser) and, in `verify`, asks the processor whether the reference is paid, and for which item and amount.
3. Provide `window.kanoPaymentProvider = { id, createCheckout(item, buyer), verify(reference) }` (a small script loaded after the game). `createCheckout` returns `{ checkoutUrl, reference }`; `verify` must return `{ serverVerified: true, paid: true, sku, reference }` straight from your server.
4. The game then shows "PAY" buttons. A paid item is granted only when `verify` agrees on the same item and reference, and each reference works once. Editing the page cannot grant anything.
5. Cards and bank details stay on the processor's page; the game never sees them.
6. Talk to an accountant about tax and to a lawyer about Nigerian data-protection duties and refund terms. Update `privacy.html` and `terms.html` first.

Nothing in this repository has been tested with a real processor.

## How to add an item

1. Add it to `CATALOG` in `js/KanoMonetization.mjs` with a whole-number `naira` price (and an optional `cash.ngn`).
2. For a paint, add the colour to `PAINTS` in `js/config.js` and run `node scripts/export-for-unity.mjs`.
3. For a skin, add its shape to `js/KanoKekeSkins.js` (positions in `js/KanoKekeSkinLayout.mjs`).
4. Run `npm test`. If the audit complains, the message says which rule the item broke.

## What is not verified

- Frame rate of the skins on a real phone (each skin is one or two draw calls and under 2,000 triangles).
- Eid dates are approximate (the moon decides); windows are padded, 10 days before and 7 days after.
- No real payment has been made, and no analytics exist to measure sightings.
