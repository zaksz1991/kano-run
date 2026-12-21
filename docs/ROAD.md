# Road surface

The player's carriageway is one 27 m wide plane (10 m scaled 2.7 across) covered by a 256 px tarmac tile from your
road-pack model, repeated every 1.25 m. `js/KanoDustyRoadLook.js` applies that tile; `js/KanoRoadSurface.mjs` shades it.

## What the shader adds (no extra objects)

| Layer | Where | Notes |
|---|---|---|
| Soft lighter and darker tarmac | everywhere | A 128 px tiling "wear" picture repeats every 24 m, so it hides the 1.25 m repeat of the grit |
| Second look at the grit | MEDIUM and above | The same tile read again at another scale and offset; LOW skips it |
| Polished wheel tracks | two per lane, 0.8 m either side of each lane centre (-3, 0, 3) | Broken up along the road by the wear picture |
| Oil drips | between the tracks | Faint, scattered |
| Red-brown dust | along the white edge line (x about 3.5 to 4.5) | Up to 20 % |
| Hard shoulder | beyond the edge line (|x| > 4.55), both sides | Same tarmac, 38 % darker, fading to sand towards the kerb |

The six translucent tyre-wear planes that `KanoRoadDetail.js` used to draw are hidden once the shader is on
(`renderer.__kanoRoadSurface`), which removes 6 draw calls and their blended overdraw.

## Changing it

All numbers are at the top of `js/KanoRoadSurface.mjs` (`SURFACE`). The shader text is built from them, and
`trackMask`, `shoulderMix` and `dustMix` repeat its arithmetic so `tests/road-surface.test.mjs` can check the geometry
without a graphics card. After a change, look at the road at dawn, noon and in rain on a phone-size screen.

Rules that matter on phones: every `smoothstep` must have its first edge below the second (otherwise it is undefined in
GLSL), and the second grit read must stay inside `#ifdef USE_MAP`.

## Not changed

Lane markings, kerbs, zebra crossings, potholes, collisions and the oncoming carriageway of the two-way road.
