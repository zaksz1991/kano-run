# Your models in `public/assets/models/models/`

Those 35 files are your originals. The game does not load that folder directly, because most are too heavy for a phone
(`child_seller.glb` is 52 MB, `bottle_pills.glb` 9.5 MB). A model is used through a **game-ready copy** made by one of two scripts.

| Your file | Used as | Game-ready copy | Made with |
|---|---|---|---|
| `Karota.glb` (96,000 triangles, built in centimetres) | the KAROTA officers at checkpoints and on the roadside | `characters/officers/karota-officer-khaki.glb` (10,000 triangles, 1.82 m) | `scripts/decimate-glb.py ... --tris 10000 --scale 0.01` |
| `police_truck.glb` (32,000 triangles) | the KAROTA vehicle at checkpoints and in the chase | `vehicles/special/karota-truck.glb` (10,462 triangles) | `scripts/decimate-glb.py ... --tris 10500 --flat` |
| `roadside_food_stall.glb` (600 triangles, 9 materials) | a sixth market stall type | `world/market/market-stall-food.glb` (1 material) | `scripts/atlas-glb.py` |

The older KAROTA vehicle and officer stay in the catalog as fallbacks, so the game still works if a copy is missing.

## Limits the game enforces (`js/ModelManager.js`)
* People and vehicles: at most 12,000 triangles, or the model is skipped with a console warning.
* Any model taller than 120 units is rejected, so a model built in centimetres needs `--scale 0.01`.
* A stall in the instanced market must be one mesh with one material (the market draws only the first mesh), so a stall with
  several materials goes through `atlas-glb.py` first.

## Using another of your models
1. Look at it (a model viewer, or `scripts/decimate-glb.py` prints its size and triangle count).
2. Too many triangles: `python3 scripts/decimate-glb.py IN.glb OUT.glb --tris 10000` (add `--flat` for hard-edged, palette-coloured
   models such as the police truck, `--scale 0.01` for centimetres).
3. Many materials on a prop: `python3 scripts/atlas-glb.py IN.glb OUT.glb`.
4. Put the result in the matching folder, add its path first in the matching list in `CATALOG` (`js/ModelManager.js`) and add
   a `TARGET_HEIGHT` entry if it is a new key.
5. `python3 scripts/optimize-glb-textures.py --write` keeps the pictures phone-sized; `npm test` checks the limits above.

Both scripts need `pip install numpy pillow meshoptimizer`.

## Not used yet
`police_man`, `workers` (three construction workers), `fuel_pump`, `atm`, `keke_stop`, `fuel_station`, `motel`, the police
stations, motorcycles and riders, pills, weapons and the USDZ files are not wired into the game. `child_seller.glb` is
980,000 triangles and would need thinning to about 10,000 first.
