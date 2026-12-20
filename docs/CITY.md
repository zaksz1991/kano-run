# Kano Run: living city (Phase 4)

Four small modules make the street behave like a street. All of them load after the keke has arrived (they are
dynamic imports from `KanoWorldPerformanceInstancingUpgrade.js`), so they add nothing to the start-up download.
Every one is wrapped so a fault skips a step and never stops the game.

| Module | What it does |
|---|---|
| `js/KanoCityLifeRules.mjs` | The rules, as plain functions with no browser in them (following distance, who may change lane, where the market is, when the market is open, how many horns a minute). Tested in Node. |
| `js/KanoCityFlow.js` | **Traffic.** Vehicles keep a gap to the one in front, ease off instead of driving through it, honk when held up, and a held-up car or keke pulls into a free lane (the nose turns as it goes). Trucks and buses stay in lane. In the market district more pick-ups are spawned. |
| `js/KanoCityLife.js` | **People and market.** Roadside pedestrians are put back on the road ahead when they fall behind you (they used to vanish after about 300 m). They choose a place to be: a stall, the bus stop, a bench, or the kerb of a signalised junction, where they wait and cross on red, or (3 in 10) work as a hawker: once the light has been red a moment they walk out into the gaps in front of the waiting cars, stand a few seconds facing the drivers, move to another gap, and are back on the kerb before the light turns green (at most 2 at a junction). They are the same people models as everyone else; they carry nothing. A market stretch adds extra stalls (2 a side on phones, 4 on desktop) in market districts, only during market hours. |
| `js/KanoCityAmbience.js` | **Sound.** Other drivers honk from where they really are (panned, duller when far, different pitch) using your `horn.mp3`; the junction warden whistles as a light turns green using your `whistle.mp3`; optional recorded beds, see below. |

Also changed: `js/renderer3d.js` (a vehicle's `visualYaw` turns its nose), `js/KanoStreetLifeMotionUpgrade.js`
(a person at a stall or kerb faces it), `js/KanoInfrastructureWorldAnchorsUpgrade.js` (a rebuilt set of street people
replaces the old anchor records; before, the new people were never anchored).

## Sound: what is and is not in the game

Nothing is synthesised. The only street sounds are your own `horn.mp3` and `whistle.mp3`.

There are **no recordings of a market, a crowd, street noise or night in the project**, so those layers are silent.
To add them, put the audio files in `public/assets/models/audio/` and list the file names in
`public/assets/models/audio/ambience.json`:

```json
{ "market": ["market-loop.mp3"], "crowd": ["crowd-loop.mp3"], "street": ["street-loop.mp3"], "night": ["night-loop.mp3"] }
```

Use short loops (30 s or less, mono, 64 kbps or lower: players are on 3 to 18 KB/s). The first file in a list is
used. Each layer fades in where it belongs (market stretch, people by the road, daytime traffic, night) and is only
downloaded after the keke has arrived and not on Data Saver or a 2G link.

## Checking it in the browser console

- `window.kanoCityFlow.stats`: `{ overtakes, honks, slowed, errors }`
- `window.kanoCityLife.stats`: `{ recycled, atStall, atBusStop, atBench, atCrossing, crossed, hawkers, hawked, stretchStalls, stretchSkipped, errors }`
- `window.kanoCityLife.tuning.hawkChance` (default 0.3): the share of junction visitors who become hawkers; set it to 1 to test, 0 to switch hawkers off
- `window.kanoCityLife.state()`: the stretch stalls and who is held where
- `window.kanoCityAmbience.state`: horn and whistle counts, beds, errors; `hornNow()` and `wardenNow()` play one

## What was measured (software renderer, not a phone)

- Vehicles overlapping in the same lane: 29 of 90 samples before, 0 of 40 after.
- Roadside people on the road after 0.6 km of driving: 0 of 14 before, 14 of 14 after.
- Market stalls no longer stand on top of each other (fix353). The extra market-stretch stalls (your market-stall models) stand on the left only and slide to the middle between the market street's own stalls (7.5 m from the nearest in the test; 0 overlaps). The roadside vendors on the right are put aside wherever one would stand on a market-street stall (3 of 8 in the test; re-checked each time the vendor ring wraps). Each stall model is about 1,500-1,900 triangles, so this is about 3,400-5,100 triangles from vendors plus 3,500 from the two right-side stretch stalls: roughly 7,000-8,500 triangles a frame on a phone-size screen. Whole-frame totals swing by 30,000 or more from moment to moment, so this is counted per stall, not as a before/after frame total.
- Earlier (fix351): the market stretch added about 5,000 triangles on a phone-size screen (112,016 against 107,026) and no extra draw calls.
- Horns played, the warden whistle played, and recorded beds (tested with a stand-in file, not shipped) faded in with no errors.

## Not done

- Hawkers carrying goods (no model for it), the call to prayer, vendors standing behind stalls.
- Oncoming traffic in the default one-way mode is unchanged.
- No frame rate has been measured on a real phone.
