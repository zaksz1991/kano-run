# Performance report: Phase 2 (fix344, fix346)

Measured on the same machine, before (fix343) and after (fix344). Raw numbers are in `docs/perf/`.

**Read this first.** This workspace has no phone and no graphics chip. The game ran in Chromium with a *software* renderer (SwiftShader), at 412×785 with the pixel density of a phone, with the device set to look like a Mali-G52 class phone (4 cores, 3 GB). That is good for counting *what the game asks the chip to do* (draw calls, triangles, texture memory, downloaded bytes, JavaScript time). It is **not** a way to measure frames per second on a phone: the software renderer ran at about 5 to 6 FPS both before and after, and the difference between the two runs is noise. **No FPS target (60 / 45 / 30) was verified here.** The game also sheds scenery on its own when the frame rate drops (`KanoFrameGovernor`, `KanoAdaptiveQuality`); both were switched off for these runs (`?fixedQuality`) so the full scene was measured.

## What changed

| Item | Result |
|---|---|
| Textures inside your `.glb` models | 28 models had pictures larger than a phone ever shows (people, cars, buses, the stop sign). They were resized (same format, same models, same animations). The player's keke was not touched. |
| Frustum culling for instanced scenery | Market stalls, neem trees, kerbs and signs were always drawn, even behind the camera. They are now culled by their live positions. Picture identical in 20 of 20 test frames, pixel by pixel. |
| Benchmark and budget tooling | `scripts/optimize-glb-textures.py` (shrinks, `--check` for limits) and `tests/glb-texture-budget.test.mjs` (fails if a new model brings an oversized texture). |

## Memory (the clear win)

| | Before | After | Change |
|---|---|---|---|
| Texture memory in the driving scene (estimated: width × height × 4 bytes × 1.33 for the smaller copies) | 78.1 MB | 55.7 MB | **−29%** |
| Largest single texture | 2048×2048 stop-sign picture, 22.3 MB | none over 2 MB | |
| Texture memory if *every* model were loaded | 626 MB | 177 MB | **−72%** |
| JavaScript heap after garbage collection | 22.9 MB | 23.9 MB | no change (run to run noise) |
| Page DOM nodes | ~8,850 | ~8,850 | no change |

The estimate counts the textures the camera's scene actually uses. It is a calculation, not a reading from a phone.

## Download size

| | Before | After | Change |
|---|---|---|---|
| All 145 model files | 35.7 MB | 31.9 MB | −11% |
| Pictures inside the models | 9.7 MB | 5.9 MB | −39% |
| The 47 models the game fetches in its first minute of play (unthrottled) | 8,851 KB | 8,210 KB | −7% |
| Start-up scripts (brotli, 102 files) | 345.9 KB | 347.7 KB | **+1.8 KB** (the new culling module) |

Time until the game is ready on the 40 KB/s link did not change (39.7 s before, 39.8 s after) and neither did the time the keke arrives (48.5 s, 48.6 s): the first 40 seconds on a slow link are spent downloading scripts, and these changes did not touch scripts. The test server does not compress, so script times here are longer than on Vercel.

## Per-frame work

| | Before | After | Note |
|---|---|---|---|
| Draw calls | 196.1 | 192.2 | culling on/off in the *same* frame, 20 frames: −1.9% (up to 5 fewer in a frame) |
| Triangles | 190,224 | 184,650 | same A/B: −2.9% on average, up to −7.5% in a frame |
| Picture compared pixel by pixel | | 20 of 20 frames identical | |
| JavaScript ms per frame (average of 2 runs) | 9.6 | 9.5 | no real change |
| `renderer.render()` JavaScript ms | 4.7 | 4.3 | within noise |

Comparing separate runs of the whole game (before 183 calls and 173k triangles, after 227 and 215k) is not meaningful: the world is different every run, and the second set happened to draw more people. Only the same-frame A/B above isolates the culling.

## Your list, item by item

| Asked | Status |
|---|---|
| Lazy loading | Already in (fix324, fix326, fix327): start-up list trimmed, life scripts and models load in priority order. Unchanged. |
| Texture compression | Pictures were **resized**, which cuts download and memory. GPU-compressed textures (KTX2 / Basis) were **not** done: this workspace cannot run the encoder (no `toktx`, and the package registry is blocked). |
| Asset streaming | Already in (model download queue by priority). Unchanged. |
| LOD | Already in (phone pedestrians are baked, `KanoAdaptiveQuality` hides distant decoration when slow). **New in fix346:** far people and vehicles are skipped by the renderer (see above): -18% triangles, -17% draw calls. Lighter model versions at distance are still not made. |
| Frustum culling | **New** for instanced scenery. |
| Occlusion culling | **Not done.** three.js has none built in, and on a straight road lined with low buildings very little hides behind anything else. |
| GPU instancing | Already used for kerbs, stalls, trees, signs. Unchanged. |
| Memory cleanup | Done earlier (fix321, fix322). The heap stays flat at about 23 MB. |
| Scene optimisation | A shorter camera far plane that follows the fog was tried: it changed a few hundred pixels near the horizon, so it was **dropped**. |
| Bundle optimisation | **Not done.** There is no bundler or minifier here and the package registry is blocked, and minifying the source would make your GitHub web edits harder. The start-up scripts are 348 KB with brotli (Vercel compresses them). |

## Far detail cut (fix346)

On the phone setting the fog is almost opaque past about 70 m, and a person that far away is 10-15 pixels tall. `js/KanoFarDetail.js` leaves people and animals beyond about 68 m and vehicles beyond about 82 m out of the draw call. The distances are 65% and 78% of the fog's far distance, so they shrink in harmattan and rain. Figures keep moving and keep their gameplay state; they are only skipped by the renderer for the frames in which they are that far. Visibility is set just before the renderer draws and restored straight after, so no other script's show/hide logic is touched.

Measured in the running game (phone setting, adaptive systems off, software GL, same frame drawn with the cut off and on, 12 samples while driving at 30 km/h):

| | Cut off | Cut on | Change |
|---|---|---|---|
| Triangles per frame | 169,572 | 138,994 | -18.0% |
| Draw calls per frame | 174.6 | 145.2 | -16.8% |
| Pixels that differ (of 323,420) | | mean 81, worst 136 | 0.025% |

The pixels that differ are the specks of far figures in the fog. FPS on a real phone is still unmeasured.

Before building this I measured what hiding each group would save and change: people beyond 45 m saved 12.8% of triangles but changed 87 pixels, beyond 75 m saved 7.4% for 15 pixels; vehicles beyond 75 m saved 10.7% for 66 pixels. The chosen distances sit where the pixel change is still a few dozen.

Turn it off in the browser console with `window.kanoFarDetail.disable()` (on again with `.enable()`); `window.kanoFarDetail.stats()` shows how many figures are being skipped.

## What is still heavy

The driving scene draws about 190 calls and 190,000 triangles on the phone setting. People are about a third of the triangles and market stalls about a fifth. A Mali-G52 will probably need those cut roughly in half to hold 30 FPS. The next steps, in order of expected effect:

1. Lower-triangle versions of the market stalls and people for anything more than about 20 m away (far people and vehicles are now skipped entirely beyond about 68 m and 82 m, but nothing in between is simplified).
2. Fewer people at once on the lowest phone tier.
3. Measure real frame rate on a phone. Open the game with `?fixedQuality` to see the full scene and without it to see what the game sheds by itself.

## How to repeat

- `python3 scripts/optimize-glb-textures.py` shows what would change; `--write` applies it; `--check` fails if a texture is over its limit. Requires Pillow and numpy.
- `window.kanoViewCulling.disable()` in the browser console turns the new culling off, and `window.__kanoNoViewCulling = true` before the game starts does the same.

## Graphics presets (fix347)

See `docs/GRAPHICS.md`. Cost to every player: the start-up scripts grow from 344.4 KB to 348.7 KB (brotli) for the small loader and
detection table; the visual module is fetched only on MEDIUM and above, so a LOW phone downloads and runs nothing extra and
draws the same frame as fix346 (checked: the light, fog and render wrappers are untouched, `kanoGraphics.stats.loaded` stays false).
The cost of MEDIUM/HIGH/ULTRA on a real phone is not measured; the test workspace has a software renderer only.

## fix350: restored performance features, and a clean test run

`npm test` now passes in full (1862 tests, 0 failures). The 24 old failures were of four kinds:

- **Missing test setup (5):** Node had no browser event shim and no copy of the three.js add-ons, so tests that load game modules crashed. `tests/node-browser-shim.mjs` and `tests/node-three/` fix that; they only affect tests (`/tests` is not deployed).
- **Features that had been dropped from big files (17), now wired back in:**
  - the adaptive quality controller uses `KanoAdaptiveQualityPolicy.js` again, ignores hidden-tab gaps, resume stalls and menu/pause frames, applies distance hysteresis, releases removed actors, includes waiting passengers in LOD, and has the low-tier-phone emergency resolution step (0.82, only when Sharpness is Standard);
  - far idle people on phones are drawn as a baked static pose instead of a skinned mesh (`KanoSkinnedCharacterRenderLOD.js` is connected to the animation manager, with Performance Lab counts);
  - life-scene rigs are only updated for the scene on screen (`KanoLifeRigSceneScheduler.js`), and empty crowd/passenger lists are skipped;
  - GLB traffic instancing is loaded (desktop only; it switches itself off on phones).
- **Tests describing old behaviour (2):** the traffic mix is 50% keke / 30% cars / 20% motorcycles and trucks (no bus until a bus model is supplied), and the radio test now checks the audio files on disk instead of a manifest file that was never in the repo.
- **Start-up size:** the restored code adds about 4 KB to the start-up download (353.0 to 356.8 KB brotli, budget 360). The opt-in keke diagnostics panel (`?debugKeke=1`) is no longer part of it.
