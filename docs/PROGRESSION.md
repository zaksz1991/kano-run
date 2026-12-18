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
