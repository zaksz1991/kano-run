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

## Pavement and flyover (fix358)

**Pavement** (`js/KanoPavement.js`). A raised strip of paving slabs on each side, from the kerb (x = 5.0) to x = 8.0 and 9 cm above the road, with a dark gutter stain on the kerb side and windblown dust on the outer edge. Two planes, one shared material, one draw call each. The slabs scroll with the road through `renderer.__kanoRoadGritScroll`. Numbers are in `PAVEMENT` at the top of the file. Three things in this game will quietly break a long flat plane, and the module guards against each:
- The curved-world shader bends every *vertex* by `k * depth^2`, so a plane with four vertices over 250 m shears across the road. The pavement is cut into 100 segments.
- `KanoSignClarity.js` enlarges every canvas-textured plane between 1.5 m and 8 m wide by 50% (meant for sign boards). The pavement sets `userData.kanoSignBoosted` so it is left alone.
- The road plane is drawn with a polygon offset of -2 / -2, which beats anything only 9 cm above it at a shallow angle. The pavement uses -6 / -6.

**Flyover deck** (`js/KanoFlyoverDriveabilityUpgrade.js`). The model is no longer squeezed into 10.8 m. Its deck top is scaled to 12.6 m (`GLB_DECK_HALF_WIDTH = 6.3`), so the three lanes (x = -3, 0, 3) ride on the carriageway with a footway beside each outer lane. The model's own sideways drift (about 2.5 m each way over its length) is removed by `straightenDeckModel`, which works on a per-flyover copy of the geometry. A thin ribbon laid over the carriageway (`KANO_FLYOVER_LANE_RIBBON`, one draw call) draws the three-lane markings: dashed dividers at x = ±1.8 like the ground road, and solid edge lines. The painted parapet blocks (`KanoFlyoverTrim.js`) follow the deck edge through `record.deckHalf`.

## Kerb stops and the street wall (fix360)

**Where a stopped keke parks.** The pavement (x 5.0 to 8.0) stands beyond the kerb line (x 4.86). A keke in the side lane
is drawn 4.2 m from the road centre (`KERB_LANE_X` in `js/renderer3d.js`), so its outer edge is on the kerb line, and a stop
only nudges it 12 cm further (`KERB_NUDGE_X`). Before, a stop pulled it to x 5.4, on the pavement, with the waiting passenger
inside its body. Traffic passing a parked keke eases sideways in the picture only (`kerbYieldTarget`); game logic is unchanged.

**Buildings.** The renderer's own ring of low blocks (`Renderer3D.buildingSlots`) is kept. `js/KanoStreetWall.js` adds:
- a tall building (your models) in the middle of each gap between low blocks on phones, a row behind the ring on desktop,
  and a skyline row on stronger devices (`js/KanoStreetWallLayout.mjs` has the counts, distances and sizes per device class);
- a baked "dust and shade" vertex colour on every building model (dark and dusty at the foot, none on roofs), free per frame;
- a pass that keeps every low block's nearest wall at least 8.6 m from the road centre, behind the pavement.
`window.kanoStreetWall.disable()` / `.enable()` / `.status()` switch it for testing. The earlier left and right frontage
modules are removed: their 40 m spacing left an 80 m hole on phones and drifted into the ring's blocks.
