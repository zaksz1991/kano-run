# Kano Run: release notes

**Release candidate fix362 · 26 December 2026**
Everything below is built and covered by automated checks (2,121 pass). Nothing has been tested on a real phone yet; see "Known limits".

## Driving

- **New driving feel.** Four gears with strong pull from a standstill, braking that dips the nose, pulling away that squats the body, and lane changes that lean the keke and turn its nose into the move. Weight, loaded passengers and slippery roads all change how it handles. Bumps from potholes and collisions push the keke away instead of teleporting it. Add `?drive=classic` to the address to get the old feel back.
- **Your real napep.** The keke on the road and on the title screen is your own napep model at its real size, with the right yellow body and a seated driver and passengers.
- **Camera.** Lower and closer behind the keke, looking further down the road. The picture is no longer stretched on tall phones.

## The city

- **A road that looks like a road.** Worn asphalt with patches, polished wheel tracks, faint oil, red dust along the edge line, and a raised paved sidewalk on both sides.
- **Taller 3D buildings** with baked shading, set back behind the sidewalk, plus extra market stalls in market districts.
- **People who live there.** Pedestrians walk the pavement and come back to the road ahead; they stand at stalls, bus stops and benches; at a signalled junction they wait at the kerb and cross on red. At red lights some work the gaps in front of waiting cars.
- **Traffic that behaves.** Vehicles queue, slow behind each other, honk, and pull into a free lane. Other drivers honk from where they really are, with your own horn recording. The junction warden whistles as a light turns green.
- **Passengers wait on the sidewalk,** beside the pick-up sign, and board and leave at the kerb. Pick-up, drop-off and fuel tags are larger and readable on a phone.

## Passengers, money and your business

- **Ratings and reputation.** Each passenger rates the ride (stars and a comment); a ride-quality score and your reputation decide how often people hail you.
- **Daily ledger.** Fares, tips, bonuses, fuel, repairs and fines are totalled each game day, graded A to D, with a daily target bonus.
- **Grow your business.** Buy a second keke with a hired driver, a fleet of three, and a keke park. They earn while you drive and pay out when the day closes.

## Progression

- **XP and driver levels** (Learner to Kano legend). Every level pays naira; levels unlock paints and keke classes (Comfort, Reinforced, Park Special).
- **Daily rewards and streaks** with milestones at 3, 7, 14, 21, 30, 60 and 100 days, and streak savers that cover one missed day. A welcome-back gift if you have been away.
- **Weekly challenges, a getting-started list, and 30 achievements.**
- **MY LIFE opens at level 5.** Before that a card shows your progress.

## Store and sponsors (no pay-to-win)

- **Cosmetic store** paid in in-game naira: paints, underglow, nameplates and seasonal items (Eid, Harmattan and more). Nothing affects fares, speed, fuel, damage, passengers, XP or reputation, and a test fails the build if anything ever does.
- **Sponsored routes** with their own boards: Zoo Road, Sabon Gari and Kano Market Rush.
- **Billboards** are always marked AD, never make sound and never change gameplay. No real-money purchase is switched on.

## Looks and graphics

- **Graphics level** in Settings: Auto, Low, Medium, High, Ultra. Auto picks for your phone and steps down by itself if the game cannot hold about 24 frames per second. Higher levels add sun and shadows, a day and night sky, bloom, reflections on a wet road and richer materials. Low is the game as before.
- **A real title screen.** The live 3D street fills the phone, with the KANO RUN logo, one setup panel and one big START DRIVING button. It also fits phones held sideways.

## Sound

- The game plays only your own recordings: your horn, whistle, engine and radio. Each radio station has its own volume. Sounds you have no recording for stay silent. The market, street, traffic and prayer-call layers will play when you add recordings (see `docs/CITY.md`).

## Accessibility

- **Colour-blind modes** (red-green, blue-yellow) including the pick-up and drop-off markers, **high contrast**, **large buttons**, **reduced motion**.
- **Keyboard:** Tab through every screen, Esc closes, focus returns where you were. Press **I** to hear speed, fuel, condition, passengers and score.
- **Screen readers:** screens are named dialogs; boarding, drop-offs, low fuel and level-ups are announced.
- **Pinch-zoom** works again in menus.

## Speed and stability

- Texture memory 29% lower; scenery behind you and far people not drawn (about 18% fewer triangles); several memory leaks fixed so long sessions stay steady.
- Your keke downloads first on slow connections; the life and career layers load after it arrives.
- Developer-only tools are no longer sent to players or reachable on the site.

## Privacy and security

- **Anonymous statistics** (counts only, no ID, no cookie) help find slow phones and show whether people come back. Switch them off in Life & Career → Settings, or on the Privacy page. They are off automatically if your browser sends Do Not Track.
- **Security headers:** the page can only run scripts from this site and the 3D library host, cannot be framed by another site, and is served over HTTPS only.
- The Privacy page now describes exactly what is counted.

## Search and sharing

- Crawlable About page, `robots.txt`, sitemap, social cards for WhatsApp, Facebook and X, and structured data for search.

## Known limits

- **Not tested on a real phone** (speed, touch, sound, memory) or with a screen reader.
- **Frame rate is unmeasured on real devices.** On a very slow phone the game lowers its own quality; Low is the lightest.
- **First visit on a slow connection is long** (the models are about 5 MB). It is saved afterwards.
- **No recordings yet** for market, street, traffic and prayer-call sound; pickup, crash and button sounds are silent.
- **Not yet done:** riders' hands on the handlebars, vendors behind stalls, hawkers carrying goods, a visible wheel spin, oncoming traffic in one-way mode, GPU-compressed textures, and a lighter model for mid-distance stalls and people.
- **The shared leaderboard trusts the phone** that sends the score (it checks the score is plausible). Do not rely on it for prizes.
- **Real-money purchases are off.** The store uses naira only.
