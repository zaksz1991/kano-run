# Driving model (Phase 5, "arcade realism")

`js/KanoDrivingModel.mjs` holds every number as plain functions (no browser), tested in `tests/driving-model.test.mjs`
(18 tests) and wired into the game in `tests/driving-integration.test.mjs` (11 tests).

| Part | What it does | Where it is used |
|---|---|---|
| Engine | Four gears. Strong pull from rest, fading towards top speed, a little less pull and a short jolt at each gear change. A full load pulls ~28% slower. | `game.js` `tick` (speed) |
| Brakes | The pedal ramps in over 0.13 s. Stopping power is limited by the road's grip, so wet and mud stop longer; a full load stops longer. | `game.js` `tick` |
| Coasting | Engine braking and drag, instead of the old near-instant stop when you lift off the gas. | `game.js` `tick` |
| Traction | The rear wheels can push only as hard as the road allows (weight shifts back under power). Beyond that: wheelspin (`drive.slip`), slower pull, a small wiggle. Hard braking on a slippery road locks the wheels (`drive.lock`) and stops longer. | `KanoDrivingModel.mjs` |
| Steering | A damped spring from where the keke is to the lane you chose: eases in (limited push, limited build-up), settles without overshoot, capped sideways speed. Less agile at speed, on a slippery road, loaded, and for 0.25-0.6 s after a knock. | `game.js` `tick` (replaces the old instant first-order lag) |
| Body | Soft springs on heave, pitch and roll. Braking dips the nose, pulling away squats it, a lane change rolls the body outwards, passengers sag it, rough road and potholes bounce it. | `renderer3d.js`, `KanoGameplayPresentationRepair.js` |
| Collisions | Same momentum rule as before (a truck stops you, a motorbike barely slows you, never a gain in speed), plus a sideways push away from the other vehicle, a body kick and a short moment of reduced steering. Replaces the old teleport sideways. | `KanoCrashPhysics.js` |
| Surfaces | grip and roughness for `clear`, `harmattan`, `rainPuddles`, `muddy`, `badRoad`. | `SURFACES` |

## Measured in the model (Node, 60 fps)

- 0-40 km/h 2.4 s, 0-60 3.9 s, 0-100 9.0 s, top speed ~12 s. A full load: 0-60 in 5.0 s. (Before: 0-60 in under half a second.)
- 60 km/h to a stop: 1.7 s / about 14 m on a dry road, 2.5 s / 20 m wet, 3.5 s / 28 m in mud (1.4x and 2x as far). A full load adds about 8%. (Before: well under a second on any road.)
- A one-lane change: 0.55-0.70 s to settle, no overshoot, peak sideways speed 2.4-3.4 lanes/s depending on speed.
  The old rule jumped to 6.6 lanes/s on the first frame.

## Switch back

`?drive=classic` on the address (or `window.kanoGame.driveModel = 'classic'` in the console) brings back the old feel.
Everything above is skipped and the old fixed lean is used.

## Tuning

All constants are in `TUNING` and `SURFACES` at the top of `KanoDrivingModel.mjs`. The ones that change the feel most:
`launchAccel` (pull), `accelCurve`, `brakeMax`, `steerOmega` (how quickly it changes lane), `steerAccMax` / `steerJerk`
(how gently a lane change starts), and the spring frequencies `heave`, `pitch`, `roll`.

## Not done

- **Wheel spin you can see.** Your keke model (keke-5) has no separate wheels: the tyres are part of the body meshes.
  Wheel spin and lock are simulated (`drive.slip`, `drive.lock`, used for traction, braking and the wiggle) but nothing
  rotates on screen. Wheel steering/spin on named wheels in `KekeDynamics.js` is unchanged and still works for models that have them.
- **Real-phone feel.** This was measured in Node and in a software-rendered browser, not on a phone.
- **Engine sound.** `drive.rpm` and `drive.gear` are available for the engine sound; the sound itself is unchanged.
