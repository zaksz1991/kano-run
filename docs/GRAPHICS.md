# Graphics presets (fix347)

Settings > **Graphics**: Auto, Low, Medium, High, Ultra. Auto picks a level for the device and the choice is saved on the phone.
`?graphics=low|medium|high|ultra` in the address overrides it for one visit (for testing).

| | LOW | MEDIUM | HIGH | ULTRA |
|---|---|---|---|---|
| Sky with clouds, stars, moon, sun glow that meets the fog | | yes | yes | yes |
| Day/night changes fade over ~1 s instead of snapping | | yes | yes | yes |
| Sun that moves with the game clock (low and warm at dawn/dusk) | | yes | yes | yes |
| Reflections on vehicles and glass (sky + sun environment map) | | yes | yes | yes |
| Reflections on buildings, sky mirror on a wet road | | | yes | yes |
| Sharper road and ground texture at a slant | | 4x | 8x | 16x |
| Sun shadows (keke, vehicles, people, trees, stalls, nearby buildings) | | | 1024 | 2048 |
| Bloom, ambient occlusion, sharper resolution | | | | yes |

**LOW is the game exactly as before this phase.** It does not even download the visual module (`js/KanoVisualUpgrade.js`);
only the small loader `js/KanoGraphics.js` and the detection table `js/KanoGraphicsPresets.js` are in the start-up list.

## What Auto picks

`detectTier()` in `KanoGraphicsPresets.js` reads the GPU name (WEBGL_debug_renderer_info), core count, memory and phone/desktop.

- Software renderer, Mali-G52/G57, Adreno up to 62x, PowerVR, old Apple, unknown phone with few cores or little memory: **LOW**
- Mali-G53 to G75, Adreno 63x to 69x, iPhones, strong unknown phones: **MEDIUM**
- Mali-G76 and up, Immortalis, Adreno 7xx with 8 cores and 6 GB or more: **HIGH**
- Desktop: RTX, Apple M, RX 5700+, GTX 1070+/1660+, Arc A5/A7: **ULTRA**; other dedicated cards and Xe: **HIGH**; Intel HD/UHD: **MEDIUM**

In Auto, if the frame rate stays under about 24 for a few seconds (after a 12 s settle), the game steps down one level and
remembers it (`localStorage kano-graphics-cap`). Picking a level by hand clears that and is never lowered.

## Shadows and the curved road

The game bends the road with a shared vertex patch (`KanoCurvedWorld.js`). The shadow-map depth shaders did not include
the two uniforms it needs, so any shadow pass failed to compile. `KanoCurvedWorld.js` now declares them for the depth
shaders and switches the bend and the two-way-road shift off for depth passes (shadows are cast in true world space).
Because the oncoming side is drawn 9.5 m to the left of where it really is, things left of x = -5.7 cast no shadow while
that shift is on.

## Exposure

A low sun lights a flat road less, so while drawing the sun is scaled up (0.75x to 2x) to keep the road about as bright as
on LOW, then put back. Nothing else sees the scaled value.

## Not verified

- Real phone and real GPU: nothing here has run on one. The numbers in `docs/PERFORMANCE.md` come from a software renderer.
- ULTRA bloom and ambient occlusion: the three.js `postprocessing` add-ons are not available in the test workspace, so that path
  only ran as far as its silent fallback (it keeps ULTRA's shadows and sharper picture and logs `stats.errors`).
- The wet-road mirror was checked by forcing the wet flag, not by a real rain event.
