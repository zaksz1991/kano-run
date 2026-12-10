# Kano Life: Unity 6 project (embedded in this repo)

This folder is a real Unity 6 project that lives inside the web game's repo. It drives your own keke GLB with your own game
rules. It never touches the web game and it is **not part of the Vercel deploy** (`.vercelignore` and `vercel.json` both keep
`/unity6` out of kano-run.vercel.app).

## The decision

- **The web game stays the main product.** Your players' connections run at 3 to 18 KB/s. A Unity WebGL build is several
  megabytes before any model or texture loads, so it would not start for them.
- **Unity 6 is the route for a native Android app** (Play Store or sideload). The app is installed once, so its size is
  paid once, and it can use ASTC textures, the GPU on the phone and a stable frame rate.
- Keep the data in one place. `scripts/export-for-unity.mjs` reads the web game's `js/config.js`, `js/ModelManager.js`,
  `js/game.js` and `js/KanoAtmosphere.js` and writes the JSON in `Assets/StreamingAssets/Kano`. `npm test` fails if those
  files no longer match the web game, so routes, drivers, missions and the model list never drift apart.
- The models are not copied into git twice. The project reads the web game's `public/assets/models`.

## Open it

1. Unity Hub: install **Unity 6 (6000.0 LTS or newer)** with **Android Build Support** (OpenJDK and SDK/NDK included).
2. Unity Hub, Add, **Add project from disk**, choose this `unity6` folder. If Hub offers a newer 6000.0 patch release, accept it.
   The first open downloads glTFast (`com.unity.cloud.gltfast` 6.10.1, set in `Packages/manifest.json`) and imports the scripts.
3. On first open `Assets/Editor/KanoProjectSetup.cs` copies `../public/assets/models` (about 84 MB) into
   `Assets/StreamingAssets/Models` (git-ignored) and sets the Android player settings: IL2CPP, ARM64, Vulkan then OpenGLES3.
   Both can be run again from the **Kano** menu in the editor.
4. Open any scene and press Play. `GameBootstrap` creates the rest. Drive with W/A/S/D or the arrow keys.
   Pull up beside a waiting passenger (outer lane, below 12 km/h) to board, then stop at the matching drop-off.
5. Android: File, Build Profiles, Android, Build and Run with the phone plugged in. The project uses the Built-in render
   pipeline (nothing to configure). Texture compression defaults to ASTC.
6. After changing routes, drivers, missions, models or the street numbers in the web game, run
   `node scripts/export-for-unity.mjs` from the repo root, then commit the changed JSON.

Unity writes `.meta` files next to every file and folder the first time the project opens. Commit them: they keep the
asset ids stable. `Library/`, `Temp/`, `Logs/`, `UserSettings/` and the copied models are git-ignored by `unity6/.gitignore`.

## What is in the project

| File | What it does |
|---|---|
| `../scripts/export-for-unity.mjs` | Writes the JSON files below from the web repo. Re-run it whenever the web data changes. |
| `Assets/Editor/KanoProjectSetup.cs` | Editor only. Copies the web game's models into the project and applies the Android settings on first open. |
| `Assets/StreamingAssets/Kano/*.json` | Already exported: 66 routes, 7 drivers, 6 modes, 25 missions, 21 daily missions, radio, paints, achievements, dialect lines, and the 57-key model catalog (108 GLB files that really ship; the web catalog also lists 24 candidate files that are not in `public/assets/models`, and the export leaves those out so Unity never asks for a missing model). |
| `Assets/Scripts/Kano/KanoData.cs` | Loads those JSON files (works inside an Android APK). |
| `Assets/Scripts/Kano/KanoModelLoader.cs` | Loads your GLBs with glTFast and sizes them like `ModelManager.js` (height target, feet on the ground, centred). |
| `Assets/Scripts/Kano/KekeDriver.cs` | The handling rules from `js/game.js`: top speed per mode and driver, engine and condition power, load effect on pull and braking, lane steering, reverse by holding brake, fuel burn, speed caps for mud, rain, school gates and mosque junctions. |
| `Assets/Scripts/Kano/FareCalculator.cs` | The fare roll: route base fare, night, VIP, hub, breakfast, mood and driver multiplier. |
| `Assets/Scripts/Kano/KanoInput.cs` | Multi-touch (right bottom = gas, left bottom = brake, tap top left or right = lane) plus keyboard. |
| `Assets/Scripts/Kano/GameBootstrap.cs` | Builds the scene by itself on Play: your keke, chase camera with crash shake, then starts the three systems below. |
| `Assets/Scripts/Kano/WorldBuilder.cs` | The endless Kano road along +Z in 100 m chunks (2 ahead, 1 behind): asphalt, grey shoulders, kerbs, lane dashes and dividers as one mesh per chunk, plus your buildings, neem trees, market stalls, benches, bus stops, traffic lights, stop signs and street lights placed with the web game's spacings, sides and heights. |
| `Assets/Scripts/Kano/EnvironmentController.cs` | Game clock and day parts, season, the sky and fog colours and distances the web renderer uses, sun and ambient light, the 10 street events (every 72 to 104 s, lasting 18 to 28 s), rain streaks, harmattan dust, puddles and mud patches, wet road. Sets `KekeDriver.environment` for mud, rain, school gate and mosque junction. |
| `Assets/Scripts/Kano/PlaySession.cs` | The play loop: pickup, drop-off, fuel and pothole zones with the web game's depths, alignment and stop speeds, the pull-in assist and kerb slide, passengers, fares and every bonus, the safe-trip chain and trust, traffic with collisions, near misses and damage, wedding convoy, bad-road and rain potholes, HUD and toasts. |
| `Assets/Scripts/Kano/KanoWorldTypes.cs`, `KanoMaterials.cs`, `KanoTier.cs` | Data shapes for the new JSON, plain coloured materials without `Shader.Find`, and the phone / high tier switch. |
| `Assets/StreamingAssets/Kano/world.json`, `environment.json`, `play.json` | The world, environment and play numbers, exported from the web game's source by `scripts/export-for-unity.mjs`. |

## Phone settings already applied in code

30 fps target, vSync off, shadows off, no shadow casting on loaded models. Phones get the web game's "phone" tier:
building spacing 14 m, tree spacing 46 m, prop spacing 75 m, 6 street lights per side, 7 traffic vehicles, 120 rain
streaks, 100 dust specks, fog 38 to 105 m (harmattan 16 to 70, rain 30 to 92), far clip 200 m. Desktop, the editor and
devices with 6 GB or more get the "high" tier. Only the first 3 variants of each model are used on a phone (5 on high),
because every loaded GLB variant stays in memory. To force a tier for testing, call `KanoTier.Force(true or false)` before the scene starts.
Raise the frame rate only after you measure on a real Mali-G52 phone.

## Tuning the look on a device

- `EnvironmentController.ambientScale` (0.5) and `sunScale` (0.45): three.js and Unity light units differ, so these two
  numbers are starting points. If the scene looks dark or washed out, change them first.
- Rain is drawn as thin streaks with a plain colour by default. For see-through rain, make a transparent URP/Unlit material
  and save it as `Assets/Resources/KanoRain.mat`; it is picked up automatically.
- Puddles and mud are opaque flat patches (the web game uses a transparent one at 78% for mud).
- In the editor and in development builds a small "Env" button appears at the bottom right. It forces any street event, cycles the season
  and jumps the clock 3 hours. It is compiled out of release builds, so players never see it.

## Read this before you trust it

- **This project has not been opened in Unity.** There is no Unity or .NET on the machine that built it, and no C# parser
  could be installed there. Checked: brackets balance in every C# file, and every key in `world.json`, `environment.json`
  and `play.json` has a matching C# field (and the reverse). `Packages/manifest.json` and `ProjectSettings/ProjectVersion.txt`
  were written by hand: the glTFast version (6.10.1) is a release listed in Unity's changelog, and the editor version
  (6000.0.57f1) is a published 6000.0 release, but Unity itself has not read either file. If Package Manager reports a
  problem with glTFast, add `com.unity.cloud.gltfast` by name. Expect a few small compile errors on first open. They will
  be quick to fix, and the Console shows the exact line. `Assets/Editor/KanoProjectSetup.cs` is also uncompiled.
- **Never run on a device yet.** The numbers come straight from `js/game.js`, `js/renderer3d.js` and
  `js/KanoAtmosphere.js`, but the feel, the light level and the frame rate need a play test on a real phone. The world
  places about 70 GLB copies at any time; if the phone struggles, raise the spacings in `world.json` first.
- **Runtime GLB loading is for testing.** For the release build, drag the GLBs into the Unity project so they import as
  prefabs. That includes their shaders in the build, compresses textures to ASTC, and lets you pack them with
  Addressables. If a runtime-loaded model shows pink on a phone, that is shader stripping; see glTFast's runtime import notes.
- **Yaw fixes.** `models.json` has the rotation fixes for the Bedford truck, the Nagoya bus and the box truck. If one sits
  sideways in Unity, change the sign of `YawSign` in `KanoModelLoader.cs`.
- **Chosen, not ported.** A few numbers the web code does not fix in one place were set by judgement: the dark pothole patch,
  the waiting passengers standing 5.7 m from the centre line, the road dividers (0.18 x 0.28 x 1.1 m blocks), how the
  pull-over eases back after a stop (1.6 s hold), and the camera shake. Everything else in `PlaySession` follows the
  web code line by line; compare the two if a number feels off.
- **Not ported yet:** two-way oncoming traffic and the median, the flyover and roundabout, passengers sitting in the keke and walking,
  KAROTA checkpoints, missions and daily goals, saving, fare haggling, breakfast, engine temperature, tyre punctures,
  fatigue and hunger, the radio and sounds, and traffic signals. The kit has one carriageway with traffic going the same way.
- **Day cycle, not a menu.** The season is `hotDry` unless you change `EnvironmentController.season`.
- HUD money shows `N` instead of the naira sign because Unity's default font may not draw it. Use a font that has it.

## Suggested order for a real port

1. Get the kit running on a phone, then measure fps and memory with the Profiler (Development Build, Autoconnect Profiler).
2. Tune `ambientScale` and `sunScale`, then the spacings in `world.json` until it holds 30 fps.
3. Import the GLBs as prefabs instead of loading them at runtime, and pool the traffic vehicles.
4. Port the oncoming carriageway and flyover, then missions, daily goals and saving.
5. Passenger seating and animation, sounds and radio, then Play Store setup.
