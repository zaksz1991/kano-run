# Progression: MY LIFE lock, keke store, sponsored routes

## MY LIFE opens at mission level 5
- Rule and text: `js/KanoLifeGate.js` (`LIFE_UNLOCK_LEVEL = 5` in `js/config.js`). Change the number there.
- Before level 5 the start screen shows a lock card with a progress bar instead of the People and Life & Career buttons. Settings stay reachable from that card and from the pause menu.
- Players who already have a saved game with runs, earnings or a mission level above 1 are opened once on their first start after this update (`lifeUnlocked`, stamped by `migrateLifeGate`). Fresh saves start locked.
- Reaching level 5 shows MY LIFE in the unlock message after the level-complete message.

## Life panels that wait for a tap
Only four screens exist purely as panels (Skills, Parenthood, Lefe negotiation, Social network). In `index.html` they carry `data-click="life"` and load the first time an unlocked player opens MY LIFE or the social menu. Everything else in the life layer patches the world or the game while you drive, so it still loads after the keke arrives.

## Keke store
Seven paints in `PAINTS` (`js/config.js`) have `store: true` and a `collection` name. They are bought with in-game naira in the garage under KEKE STORE, never unlocked by a mission level. Add a paint by adding an entry; the napep recolouring handles any hex colour.

## Sponsored routes and boards
- Challenges: `js/KanoSponsoredRoutes.js` (Zoo Road, Sabon Gari, Kano Market Rush). Sponsors are made-up names; rewards are in-game naira only.
- Card on CHALLENGES and the in-run badge: `js/KanoSponsoredRoutesUi.js`, loaded the first time the CHALLENGES page opens.
- Boards: the phone keeps its own top 5 per challenge. A finished challenge is also sent to `/api/leaderboard` with a `challenge` id; the server (`api/leaderboard.js`) accepts only the three ids above and applies the same plausibility check as other runs. A score that can't be sent is kept (up to 10) and retried.
- `js/GlobalLeaderboardBridge.js` is not loaded by the page (it pulls in the unfinished cloud-save panel), so challenge scores are sent by the sponsored-routes module itself.

# Phase 7: XP, driver levels, streaks, weekly challenges, achievements

All of it is on the MISSIONS tab (the goals hub) and in the Garage ("KEKE CLASS"). The numbers are first guesses. Every one
sits at the top of `js/KanoStreak.mjs` or `js/KanoProgression.mjs`, which are plain functions with no browser code.

## Three loops

| Return | What brings the player back | Where |
|---|---|---|
| Day 1 | Five "Getting started" goals pay ₦2,000, 200 XP and a streak saver. The daily reward card says what tomorrow pays. | `STARTER_GOALS`, `STARTER_REWARD` |
| Day 7 | A 7-day streak pays ₦2,000 and a saver. Three weekly challenges (one volume, one skill, one habit) reset every Monday and open a ₦4,000 bonus when all three are claimed. | `STREAK_MILESTONES`, `WEEKLY_POOL`, `WEEKLY_BONUS` |
| Day 30 | A 30-day streak pays ₦12,000, two savers and the Golden Keke paint. The level track runs to level 30 and beyond, and 30 achievements sit on top. | `STREAK_MILESTONES`, `SPECIAL_LEVELS`, `ACHIEVEMENT_LIST` |

## Streaks
- The daily reward is ₦500 + ₦100 per streak day, up to day 7 (₦1,200).
- Milestones: 3, 7, 14, 21, 30, 60 and 100 days. 14, 30, 60 and 100 also unlock a paint (Festival Orange, Golden Keke, Durbar Crimson, Sallah Teal).
- A **streak saver** covers exactly one missed day. A player holds at most 2. Savers come from milestones, level rewards, the weekly bonus and the starter goals.
- A gap of 3 days or more earns a welcome-back gift (₦1,000, or ₦2,500 and a saver after a week). The streak restarts at 1.
- If the save cannot be written, the claim is rolled back completely (money, streak, savers, paints).

## Driver levels
Career XP and levels already existed (`xpRequiredForLevel(l) = 300 + (l - 1) * 125`). Phase 7 adds a reward at every level: ₦(200 + 40 x level) rounded to ₦10, plus the special unlocks below. Existing players are paid for the levels they have already reached the first time the game starts with this version.

| Level | Reward |
|---|---|
| 4 / 8 / 12 | paints Kano Taxi / Harmattan Sand / Indigo Dye Pit |
| 6 / 14 / 24 | keke classes Comfort / Reinforced / Park Special |
| 2, 5, 10, 20, 30 | a streak saver |
| 10, 16, 20, 25, 30 | extra naira |

Titles: Learner, Rookie driver (5), Regular (10), Experienced driver (15), Oga driver (20), Park chief (30), Kano legend (40).

## Keke classes (the unlockable "vehicles")
The game has one real napep model, so a class changes the numbers, not the model: Comfort +4% fares, Reinforced -15% damage,
Park Special +3% fares and -8% damage. They stack with the driver you picked. The choice is made in the Garage and applies from
the next run (`applyClass` in `js/KanoStreak.mjs`, called when a run starts in `js/game.js`).

## Weekly challenges
Nine are in the pool. Each week the same three show for every player (seeded by the week number, Monday to Sunday, Lagos time). Progress comes from `dailyAdd` in `js/game.js`, so it counts exactly what the daily missions count. Each challenge is claimed with its own button, and the bonus opens after all three.

## Achievements
30, in four tiers (bronze ₦300, silver ₦800, gold ₦2,000, platinum ₦5,000, each with XP). They are granted once and stored in `save.achievements`, so the four older achievements still count.

## Where it is saved
`save.progression` (created on first use, repaired by `ensureProgression`). Older saves load unchanged.

## How to change it
- **A reward:** edit the table in `js/KanoProgression.mjs` or `js/KanoStreak.mjs`, run `npm test`.
- **A new weekly challenge:** add a row to `WEEKLY_POOL` with a `key` the game already reports through `dailyAdd`, then add it to the test that lists the keys.
- **A new keke class:** add it to `KEKE_CLASSES` and give it a level in `SPECIAL_LEVELS`.
