# Kano Life: Unity 6 starter kit

A small, separate Unity 6 project scaffold that drives your own keke GLB with your own game rules.
It does not touch the web game and is not part of the Vercel deploy.

## The decision

- **The web game stays the main product.** Your players' connections run at 3 to 18 KB/s. A Unity WebGL build is several
  megabytes before any model or texture loads, so it would not start for them.
- **Unity 6 is the route for a native Android app** (Play Store or sideload). The app is installed once, so its size is
  paid once, and it can use ASTC textures, the GPU on the phone and a stable frame rate.
- Keep the data in one place. `tools/export-for-unity.mjs` reads the web game's `js/config.js` and `js/ModelManager.js`
  and writes JSON for Unity, so routes, drivers, missions and the model list never drift apart.

## What is in the kit

| File | What it does |
|---|---|
| `tools/export-for-unity.mjs` | Writes the JSON files below from the web repo. Re-run it whenever the web data changes. |
| `Assets/StreamingAssets/Kano/*.json` | Already exported: 66 routes, 7 drivers, 6 modes, 25 missions, 21 daily missions, radio, paints, achievements, dialect lines, and the 57-key model catalog (161 GLB files). |
| `Assets/Scripts/Kano/KanoData.cs` | Loads those JSON files (works inside an Android APK). |
| `Assets/Scripts/Kano/KanoModelLoader.cs` | Loads your GLBs with glTFast and sizes them like `ModelManager.js` (height target, feet on the ground, centred). |
| `Assets/Scripts/Kano/KekeDriver.cs` | The handling rules from `js/game.js`: top speed per mode and driver, engine and condition power, load effect on pull and braking, lane steering, reverse by holding brake, fuel burn, speed caps for mud, rain, school gates and mosque junctions. |
| `Assets/Scripts/Kano/FareCalculator.cs` | The fare roll: route base fare, night, VIP, hub, breakfast, mood and driver multiplier. |
| `Assets/Scripts/Kano/KanoInput.cs` | Multi-touch (right bottom = gas, left bottom = brake, tap top left or right = lane) plus keyboard. |
| `Assets/Scripts/Kano/GameBootstrap.cs` | Builds a test scene by itself on Play: road strip, your keke, a few of your buildings, chase camera, and a passenger and fare loop. |

## Setup

1. Unity Hub: install **Unity 6 (6000.0 LTS or newer)** with **Android Build Support** (OpenJDK and SDK/NDK included).
2. New project from the **Universal 3D** template.
3. Package Manager, `+`, **Add package by name**: `com.unity.cloud.gltfast`.
4. Copy this kit's `Assets/` folder into the project (merge with the existing `Assets`).
5. Copy your web repo's `assets/models` folder (about 84 MB) to `Assets/StreamingAssets/Models`, so that
   `Assets/StreamingAssets/Models/vehicles/keke/keke-3.glb` exists.
6. Open any scene and press Play. `GameBootstrap` creates the rest. Drive with W/A/S/D or the arrow keys.
7. Android: File, Build Profiles, Android. Scripting backend **IL2CPP**, architecture **ARM64**, graphics APIs
   **Vulkan then OpenGLES3**, texture compression **ASTC**. Build and Run with the phone plugged in.

## Phone settings already applied in code

30 fps target, vSync off, shadows off, no shadow casting on loaded models, linear fog at 90 to 200 m, far clip 220 m.
Raise the frame rate only after you measure on a real Mali-G52 phone.

## Read this before you trust it

- **This kit has not been compiled.** There is no Unity or .NET on the machine that built it, and no C# parser could be
  installed there, so only bracket balance was checked. Expect a few small compile errors on first open. They will be
  quick to fix, and the Console shows the exact line.
- **Never run on a device yet.** The numbers in `KekeDriver.cs` come straight from `js/game.js`, but the feel needs a
  play test.
- **Runtime GLB loading is for testing.** For the release build, drag the GLBs into the Unity project so they import as
  prefabs. That includes their shaders in the build, compresses textures to ASTC, and lets you pack them with
  Addressables. If a runtime-loaded model shows pink on a phone, that is shader stripping; see glTFast's runtime import notes.
- **Yaw fixes.** `models.json` has the rotation fixes for the Bedford truck, the Nagoya bus and the box truck. If one sits
  sideways in Unity, change the sign of `YawSign` in `KanoModelLoader.cs`.
- **Not ported yet:** engine temperature, tyre punctures, fatigue and hunger, potholes, traffic, pedestrians, KAROTA
  checkpoints, missions and saving. The road and ground are plain test strips. The web game has the working versions
  of every one of these, so port them one at a time and compare against the web build.
- HUD money shows `N` instead of the naira sign because Unity's default font may not draw it. Use a font that has it.

## Suggested order for a real port

1. Get the scaffold running on a phone and measure fps.
2. Replace the test road with your road and flyover GLBs, imported as prefabs.
3. Bake the traffic vehicles into instanced batches (the web game's `KanoMobileGlbTraffic` approach; in Unity, GPU instancing or a pooled prefab set).
4. Port potholes, passengers and the mission system.
5. Add saving, then Play Store setup.
