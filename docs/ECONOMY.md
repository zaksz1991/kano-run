# Ride economy (Phase 6)

Everything here is in `js/KanoRideEconomy.mjs` (pure rules, no DOM) and is tested in `tests/ride-economy*.test.mjs`.
`game.js` calls it at each drop-off, each frame and at day close. It loads on demand after the keke arrives; if it
fails to load the game plays exactly as before.

## What a player sees
- **Ride receipt** after every drop-off (`js/KanoRideEconomyUi.js`): stars, the passenger's words, the money, reputation.
- **Day card** when a game day closes, and **Today's ledger** on the run report.
- **Garage > Business & reputation** (`js/KanoBusinessPanel.js`): reputation tier, last day, daily target, business growth.

## Ride quality score (0-100, then 1-5 stars)
Starts at 100. `PENALTY` in `KanoRideEconomy.mjs` takes points off per collision, near miss, pothole, hard brake,
swerve and wrong stop (each has a cap), plus a slow-trip penalty and a wear penalty. Stars: 90+ = 5, 75+ = 4, 55+ = 3,
35+ = 2, else 1 (`STAR_CUTS`).

## Money per ride
- 5 stars: tip (6% of the fare, at least N30, at most N400). 4 stars: 3% (min N15, max N250). 3: nothing. 2: -4%. 1: -10%.
- Reputation bonus: the fare multiplier of your tier and business level.
- Five-star streak bonus at 3 / 5 / 8 / 12 in a row (`FIVE_STAR_STREAK_BONUS`).
- Daily target bonus: 10% of the target, once per day.

## Driver reputation
Points per rating: 5 stars +14, 4 +7, 3 +1, 2 -8, 1 -18 (`REPUTATION_POINTS`). Tiers (`TIERS`): Newcomer 0,
Known on the road 120, Trusted driver 350, Kano favourite 750, Park legend 1,400. Each tier raises fares (2% to 12%)
and the chance that people hail you (`demandMult`, used by `KanoPassengerDemandRhythmUpgrade.js`).

## Daily ledger
One game day is about 22 real minutes (`KanoDayCycle`). The ledger keeps fares, tips, bonuses and fleet income against
fuel, repairs and fines, then grades the day A-D. Fuel, repairs and fines are not new charges: the game already takes
them from run cash, and `ExpenseSorter` only files each payment under the right heading.
The daily target is `6000 + 1500 x reputation level + 2500 x business level` (`dailyTarget`).

## Business growth (`BUSINESS`)
| Level | Name | Cost | Needs | Earns per game day |
|---|---|---|---|---|
| 1 | Second keke, hired driver | N45,000 | Known on the road | N3,000 |
| 2 | Fleet of three kekes | N150,000 | Trusted driver | N9,000 |
| 3 | Your own keke park and workshop | N400,000 | Kano favourite | N22,000 |

Fleet income (x0.8 to x1.2 with reputation) builds up while you drive and is paid to the wallet when the day closes or
the run ends. Buying is in the Garage and is paid from the banked wallet.

## Saved data
`save.economy` (normalised on load, so older saves work): `reputation`, `business.level`, last 7 closed `days`, `totals`.

## Tuning
All numbers are constants at the top of `KanoRideEconomy.mjs`. Change one and run `npm test`.
