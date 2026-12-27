# The road

The road is plain mid-grey asphalt. fix365 removed the worn patches, wheel tracks, oil drips, sandy shoulder and edge dust that fix355 had added.

- **Asphalt:** `js/KanoDustyRoadLook.js`. One fine grain, the asphalt picture from your road-pack model lifted to a normal grey (the raw picture is almost black), the same across the whole width. A procedural grey is the fallback until the picture loads. To make the road lighter or darker change the two numbers `#66696d` (fallback base) and `rgba(134,137,141,0.62)` (how far the pack picture is lifted).
- **Paint:** white dashes between the lanes (`js/renderer3d.js`, `js/KanoTwoWayRoad.js`, colour `0xf4f4f0`). Kerbs are light-grey concrete.
- **Pavement:** `js/KanoPavement.js`. Clean paving slabs on both sides, joints only (no cracks, stains or dust). Passengers wait on it.
- **Gutter:** one dark strip beside the right kerb (`js/KanoRoadDetail.js`). There are no tyre strips.

## Dust
Floating dust is now a few tiny specks (22 on a phone, 40 on desktop) low over the road, and only during a dusty street event (harmattan haze, bad road, mud). The harmattan season on its own no longer turns it on. The sandy horizon haze is also fainter (`js/KanoHarmattanHaze.js`). The numbers are in `js/KanoAtmosphere.js` (`dustCount`, `size`, `opacity`).
