// The play loop: roadside stops, passengers, fares, fuel, potholes and traffic.
// Rules are ported from js/game.js (spawnZone, moveZones, pickup, drop, refuel, hitPothole, moveTraffic, hit, spawnTraffic)
// with the numbers from StreamingAssets/Kano/play.json.
//
// Distances: the web game measures things in "depth" (1.0 = 88 m ahead). Depth 0 sits 2 m in front of the keke's centre.
// Zones stand still in the world; traffic keeps its distance from that point and closes at (keke speed - traffic speed).
//
// Not ported: two-way oncoming traffic, passenger seating and walking animation, KAROTA checkpoints, missions, daily goals,
// saving, the fare-haggling and breakfast systems, fatigue, hunger, engine heat and punctures.
using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;

namespace Kano
{
    public enum ZoneKind { Pickup, Drop, Fuel, Pothole }

    public class PlaySession : MonoBehaviour
    {
        public KekeDriver keke;
        public EnvironmentController environment;
        public Camera cam;
        public RouteDef route;

        // Read by the camera so a crash or pothole shakes the view.
        public float Shake { get; private set; }

        // Totals shown on the HUD.
        public int Fares { get; private set; }
        public int Drops { get; private set; }
        public int Pickups { get; private set; }
        public int Score { get; private set; }

        const float OriginAhead = 2f;
        const float KerbStopX = 5.7f;           // where waiting passengers stand, just outside the kerb

        PlayDef P;
        DriverDef driver;
        readonly System.Random rng = new System.Random();

        class Passenger
        {
            public string name, dest;
            public int seats, fare;
            public bool group, vip, female, special;
            public int collisions, potholeHits, nearMisses;
            public float fuel, distanceKm, tyres, engine, condition, elapsed;
        }

        class Zone
        {
            public ZoneKind kind;
            public int lane, side, seats;
            public bool hub, warned;
            public string dest, stopName, label, prop;
            public float z, depth, retryAt;
            public GameObject root;
        }

        class Vehicle
        {
            public string type;
            public int lane;
            public float speed;                 // km/h, same direction as the keke
            public float rel;                   // metres ahead of depth 0
            public float halfLength, halfWidth;
            public bool passed, contactSeen, closingSeen, nearMissPending;
            public float minGap = 99f;
            public GameObject root;
        }

        readonly List<Zone> zones = new List<Zone>();
        readonly List<Vehicle> traffic = new List<Vehicle>();
        readonly List<Passenger> onboard = new List<Passenger>();

        float elapsed, toastCooldown, refillCooldown, invuln, pullOverHold;
        int collisions, potholeHits, nearMisses, streak, safeTripStreak, matchedDrops, combo;
        float passengerTrust = 50f;
        float comboTimer;

        struct Toast { public string text; public float until; }
        readonly List<Toast> toasts = new List<Toast>();

        static readonly string[] PeopleKeys = { "passenger", "passengerWoman", "passengerMan", "hijabWomanA", "pedestrian", "pedestrianWoman" };

        // ------------------------------------------------------------------------------------------------ setup

        public void Begin(KekeDriver player, EnvironmentController env, Camera camera, RouteDef startRoute)
        {
            keke = player; environment = env; cam = camera; route = startRoute;
            P = KanoData.Play;
            driver = keke.driver;
            if (environment != null)
            {
                environment.EventStarted += OnEventStarted;
                environment.EventEnded += OnEventEnded;
            }
            for (int i = 0; i < P.initialZones; i++) SpawnZone(i);
            int count = TrafficTarget();
            for (int i = 0; i < count; i++) SpawnTraffic(i);
            enabled = true;
        }

        void OnDestroy()
        {
            if (environment != null)
            {
                environment.EventStarted -= OnEventStarted;
                environment.EventEnded -= OnEventEnded;
            }
        }

        int TrafficTarget() { return KanoTier.High ? 8 : P.traffic.initialCount; }

        void OnEventStarted(string id, string message)
        {
            ShowToast(message);
            if (id == "wedding")
            {
                // A slow convoy of three SUVs, one per lane.
                for (int i = 0; i < 3; i++) AddVehicle("suv", i, 1.05f + i * 0.12f, 12f + i * 2f);
            }
            else if (id == "badRoad" || id == "rainPuddles")
            {
                int count = id == "rainPuddles" ? 1 : 2;
                for (int i = 0; i < count; i++)
                {
                    int lane = rng.Next(0, 3);
                    AddZone(new Zone
                    {
                        kind = ZoneKind.Pothole, lane = lane, side = lane == 0 ? -1 : 1, dest = route.name,
                        label = "BAD ROAD", prop = i == 0 ? "dirtmound" : "cone",
                    }, 1.1f + i * 0.4f);
                }
            }
        }

        void OnEventEnded(string id) { }

        // ------------------------------------------------------------------------------------------------ frame

        void Update()
        {
            if (keke == null || P == null) return;
            float dt = Time.deltaTime;
            elapsed += dt;
            toastCooldown = Mathf.Max(0f, toastCooldown - dt);
            refillCooldown = Mathf.Max(0f, refillCooldown - dt);
            invuln = Mathf.Max(0f, invuln - dt);
            Shake = Mathf.Max(0f, Shake - dt * 1.4f);
            if (comboTimer > 0f) { comboTimer -= dt; if (comboTimer <= 0f) combo = 0; }

            // Pull-over eases toward the kerb after a stop, then back to the lane.
            pullOverHold = Mathf.Max(0f, pullOverHold - dt);
            if (pullOverHold <= 0f || keke.reverse) keke.pullOverTarget = 0f;

            UpdateZones();
            UpdateTraffic(dt);

            while (zones.Count < P.initialZones) SpawnZone(-1);
            while (traffic.Count < TrafficTarget()) SpawnTraffic(-1);

            int seats = 0;
            for (int i = 0; i < onboard.Count; i++) seats += onboard[i].seats;
            keke.seatsLoaded = seats;

            for (int i = toasts.Count - 1; i >= 0; i--) if (toasts[i].until < Time.time) toasts.RemoveAt(i);
        }

        float Depth(float worldZ) { return (worldZ - keke.transform.position.z - OriginAhead) / P.metresPerDepth; }
        float ZFromDepth(float depth) { return keke.transform.position.z + OriginAhead + depth * P.metresPerDepth; }

        // ------------------------------------------------------------------------------------------------ zones

        bool AnyZone(ZoneKind kind)
        {
            for (int i = 0; i < zones.Count; i++) if (zones[i].kind == kind) return true;
            return false;
        }

        bool AnyMatchingDrop()
        {
            for (int i = 0; i < zones.Count; i++)
            {
                if (zones[i].kind != ZoneKind.Drop) continue;
                for (int j = 0; j < onboard.Count; j++) if (onboard[j].dest == zones[i].dest) return true;
            }
            return false;
        }

        string Choose(string[] list) { return list[rng.Next(list.Length)]; }
        float Range(float a, float b) { return a + (float)rng.NextDouble() * (b - a); }

        string ChooseDestination(ZoneKind kind)
        {
            if (kind == ZoneKind.Drop && onboard.Count > 0) return onboard[rng.Next(onboard.Count)].dest;
            if (kind == ZoneKind.Drop && rng.NextDouble() < 0.58) return route.name;
            return KanoData.Routes[rng.Next(KanoData.Routes.Length)].name;
        }

        void SpawnZone(int initialIndex)
        {
            string ev = environment != null ? environment.activeEvent : "";
            float roll = (float)rng.NextDouble();
            ZoneKind kind;
            if ((ev == "market" || ev == "schoolGate") && roll < 0.62f) kind = ZoneKind.Pickup;
            else if (ev == "rainPuddles" && roll < 0.06f) kind = ZoneKind.Pothole;
            else if (ev == "fuelQueue")
                kind = roll < 0.42f ? ZoneKind.Pickup : roll < 0.70f ? ZoneKind.Drop : roll < 0.96f ? ZoneKind.Fuel : ZoneKind.Pothole;
            else
            {
                float fuelCut = keke.fuel < 35f ? 0.94f : keke.fuel < 60f ? 0.82f : 0.78f;
                kind = roll < 0.42f ? ZoneKind.Pickup : roll < 0.76f ? ZoneKind.Drop : roll < fuelCut ? ZoneKind.Fuel : roll < 0.99f ? ZoneKind.Pickup : ZoneKind.Pothole;
            }

            // One bad patch at a time.
            if (kind == ZoneKind.Pothole && AnyZone(ZoneKind.Pothole)) kind = ZoneKind.Pickup;

            if (kind != ZoneKind.Drop && onboard.Count > 0 && !AnyMatchingDrop() && rng.NextDouble() < 0.6) kind = ZoneKind.Drop;
            else if (kind == ZoneKind.Pickup && keke.fuel < 30f && rng.NextDouble() < 0.45) kind = ZoneKind.Fuel;

            int side = rng.NextDouble() < 0.5 ? -1 : 1;
            bool hub = kind == ZoneKind.Pickup && rng.NextDouble() < P.hubChance;
            int lane = kind == ZoneKind.Pothole ? rng.Next(0, 3) : side < 0 ? 0 : 2;
            string dest = ChooseDestination(kind);
            int seats = kind == ZoneKind.Pickup ? (hub ? rng.Next(2, 5) : 1) : 0;
            string stop = (hub || kind == ZoneKind.Pickup) ? Choose(P.stopNames) : "";
            string label = hub ? stop.ToUpper() + " KEKE STOP · " + dest
                : kind == ZoneKind.Pickup ? "PICK UP · " + stop + " → " + dest
                : kind == ZoneKind.Drop ? "DROP OFF · " + dest
                : kind == ZoneKind.Fuel ? "FUEL STATION · NNPC / MRS" : "BAD ROAD";

            float depth = initialIndex >= 0 ? P.initialFirstDepth + initialIndex * P.initialDepthStep : Range(P.spawnDepthMin, P.spawnDepthMax);
            AddZone(new Zone { kind = kind, lane = lane, side = kind == ZoneKind.Pothole ? (lane == 0 ? -1 : 1) : side, hub = hub, seats = seats, dest = dest, stopName = stop, label = label }, depth);
        }

        void AddZone(Zone zone, float depth)
        {
            zone.z = ZFromDepth(depth);
            zone.depth = depth;
            zone.root = new GameObject("Zone " + zone.kind);
            zone.root.transform.position = new Vector3(0f, 0f, zone.z);
            zones.Add(zone);
            Dress(zone);
        }

        void RemoveZoneAt(int index)
        {
            if (zones[index].root != null) Destroy(zones[index].root);
            zones.RemoveAt(index);
        }

        // Waiting passengers, a bus stop for a drop, the forecourt for fuel, a dark patch with a cone for a pothole.
        // Everything is one of Hassan's own GLBs except the patch, which is flat and dark like the web game's.
        async void Dress(Zone z)
        {
            try
            {
                Transform t = z.root.transform;
                float edge = z.side < 0 ? -1f : 1f;
                float facing = edge < 0 ? 90f : -90f;
                switch (z.kind)
                {
                    case ZoneKind.Pickup:
                        int people = z.hub ? Mathf.Clamp(z.seats, 2, 4) : 1;
                        for (int i = 0; i < people; i++)
                        {
                            string key = PeopleKeys[rng.Next(PeopleKeys.Length)];
                            int variant = rng.Next(KanoTier.Variants(key));
                            Vector3 p = new Vector3(edge * (KerbStopX + (i % 2) * 0.5f), 0f, (i - (people - 1) * 0.5f) * 0.95f);
                            if (z.root == null) return;
                            await KanoModelLoader.Clone(key, variant, t, p, facing);
                        }
                        break;
                    case ZoneKind.Drop:
                        await KanoModelLoader.Clone("busStop", 0, t, new Vector3(edge * 7.05f, 0f, 0f), facing);
                        break;
                    case ZoneKind.Fuel:
                        await KanoModelLoader.Clone("fuelStation", 0, t, new Vector3(edge * 8f, 0f, 0f), facing);
                        break;
                    case ZoneKind.Pothole:
                        float x = (z.lane - 1) * 3f;
                        var patch = new GameObject("pothole");
                        patch.transform.SetParent(t, false);
                        patch.transform.localPosition = new Vector3(x, 0.02f, 0f);
                        patch.transform.localScale = new Vector3(1.5f, 1f, 2.1f);
                        patch.AddComponent<MeshFilter>().sharedMesh = PatchMesh();
                        var r = patch.AddComponent<MeshRenderer>();
                        r.sharedMaterial = PatchMaterial();
                        r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                        r.receiveShadows = false;
                        string prop = string.IsNullOrEmpty(z.prop) ? "cone" : z.prop;
                        await KanoModelLoader.Clone(prop, 0, t, new Vector3(x + 0.9f, 0f, 1.3f), 0f);
                        break;
                }
            }
            catch (Exception e)
            {
                Debug.LogWarning("Kano: zone visual failed: " + e.Message);
            }
        }

        static Mesh patchMesh;
        static Material patchMaterial;
        static Mesh PatchMesh() { if (patchMesh == null) patchMesh = KanoMeshes.Disc(12); return patchMesh; }
        static Material PatchMaterial() { if (patchMaterial == null) patchMaterial = KanoMaterials.Make(new Color(0.085f, 0.08f, 0.075f)); return patchMaterial; }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics() { patchMesh = null; patchMaterial = null; }

        void UpdateZones()
        {
            bool forward = !keke.reverse && keke.speed > 0.05f;
            float steer = keke.steer;
            for (int i = zones.Count - 1; i >= 0; i--)
            {
                Zone zone = zones[i];
                float previousDepth = zone.depth;
                zone.depth = Depth(zone.z);
                float depth = zone.depth;

                bool pothole = zone.kind == ZoneKind.Pothole;
                bool aligned = Mathf.Abs(steer - (zone.lane - 1)) <= (pothole ? P.potholeAlignTolerance : P.alignTolerance);
                bool inRange = depth <= P.interactFar && depth >= P.interactNear;
                bool inApproach = depth <= P.approachFar && depth > P.interactFar;
                float permitted = zone.hub ? P.hubStopSpeed : P.stopSpeed;

                if (forward && inApproach && !pothole && aligned && keke.speed > permitted && !zone.warned && zone.retryAt <= elapsed)
                {
                    ShowToast(zone.hub ? (string.IsNullOrEmpty(zone.stopName) ? "KEKE STOP" : zone.stopName) + " AHEAD · brake and pull into the stop"
                                       : "Roadside stop ahead · slow and pull to the shoulder");
                    zone.warned = true;
                    zone.retryAt = elapsed + 3.2f;
                }

                // Pull-in assist: a driver lining up with a stop eases off, so the stop never needs a hard brake.
                if (forward && aligned && !pothole && depth <= P.approachFar && depth >= P.interactNear && keke.speed > 2f)
                {
                    float crawl = permitted * 0.8f;
                    float allowed = depth <= P.interactFar
                        ? crawl
                        : crawl + (depth - P.interactFar) * ((120f - crawl) / (P.approachFar - P.interactFar));
                    if (keke.speed > allowed) keke.speed = Mathf.Max(2f, allowed);
                }

                if (forward && pothole && aligned && keke.speed > 0.5f)
                {
                    bool crossed = previousDepth > P.potholeImpactDepth && depth <= P.potholeImpactDepth;
                    bool inBand = depth <= P.potholeContactMax && depth >= P.potholeContactMin;
                    if (crossed || inBand)
                    {
                        HitPothole();
                        RemoveZoneAt(i);
                        SpawnZone(-1);
                        continue;
                    }
                }

                if (forward && !pothole && aligned && inRange && keke.speed <= permitted)
                {
                    keke.pullOverTarget = zone.side != 0 ? zone.side : (zone.lane == 0 ? -1 : 1);
                    pullOverHold = 1.6f;
                    bool handled = true;
                    if (zone.kind == ZoneKind.Pickup) handled = Pickup(zone);
                    else if (zone.kind == ZoneKind.Drop) handled = Drop(zone);
                    else if (zone.kind == ZoneKind.Fuel) handled = Refuel();
                    if (handled)
                    {
                        RemoveZoneAt(i);
                        SpawnZone(-1);
                        continue;
                    }
                }

                if (depth < P.removeBehindDepth || depth > P.removeAheadDepth)
                {
                    RemoveZoneAt(i);
                    SpawnZone(-1);
                }
            }
        }

        // ------------------------------------------------------------------------------------------------ pickup, drop, fuel

        bool Pickup(Zone zone)
        {
            int occupied = 0;
            for (int i = 0; i < onboard.Count; i++) occupied += onboard[i].seats;

            float luck = driver != null && driver.luck > 0f ? driver.luck : 1f;
            bool special = zone.hub && rng.NextDouble() < 0.10 * luck;
            bool female = rng.NextDouble() < 0.58;
            bool large = zone.hub && !special && rng.NextDouble() < 0.30;
            bool group = zone.hub && !special && !large;
            bool vip = rng.NextDouble() < 0.10;
            int requested = zone.hub ? (special || large ? 2 : Mathf.Clamp(zone.seats, 2, 4)) : 1;

            if (occupied + requested > keke.Capacity)
            {
                if (toastCooldown <= 0f)
                {
                    ShowToast(zone.hub ? "Checkpoint group needs more seats · clear space first" : "Keke full · drop a passenger first");
                    toastCooldown = 3f;
                }
                return false;
            }

            if (driver != null && driver.id == "mayen-mata" && !female && rng.NextDouble() < 0.25)
            {
                ShowToast("Mayen Mata prioritises women passengers · this pickup is skipped.");
                return true;
            }

            string name = special ? P.names.special
                : large ? Choose(P.names.large)
                : group ? Choose(P.names.group)
                : Choose(P.names.single);

            bool night = environment != null ? environment.IsNight : false;
            int fare = FareCalculator.Fare(route, driver, night, vip, zone.hub, false, 1f, rng);

            onboard.Add(new Passenger
            {
                name = name, dest = zone.dest, seats = requested, fare = fare,
                group = zone.hub, vip = vip, female = female, special = special,
                collisions = collisions, potholeHits = potholeHits, nearMisses = nearMisses,
                fuel = keke.fuel, distanceKm = keke.distanceKm, tyres = keke.tyres, engine = keke.engine, condition = keke.condition, elapsed = elapsed,
            });
            Pickups++;
            ShowToast(name + " on board · going to " + zone.dest + " · fare N" + fare.ToString("N0"));
            return true;
        }

        bool Drop(Zone zone)
        {
            if (onboard.Count == 0)
            {
                ShowToast("No passengers onboard");
                return true;
            }

            // Whoever asked for THIS place gets out first.
            int askedHere = onboard.FindIndex(p => p.dest == zone.dest);
            if (askedHere > 0) { Passenger moved = onboard[askedHere]; onboard.RemoveAt(askedHere); onboard.Insert(0, moved); }
            Passenger passenger = onboard[0];
            bool matched = passenger.dest == zone.dest;
            bool matchDrop = keke.mode == KekeMode.MatchDrop;

            if (!matched && !matchDrop)
            {
                if (toastCooldown <= 0f)
                {
                    ShowToast(passenger.name + ": \"Ba nan ba! Not " + zone.dest + ". Take me to " + passenger.dest + "!\"");
                    toastCooldown = 3f;
                }
                return false;
            }

            float fare = passenger.fare;

            bool safeTrip = collisions <= passenger.collisions && potholeHits <= passenger.potholeHits && nearMisses <= passenger.nearMisses;

            float fuelUsed = Mathf.Max(0f, passenger.fuel - keke.fuel);
            float tripKm = Mathf.Max(0f, keke.distanceKm - passenger.distanceKm);
            bool fuelEfficient = tripKm >= 0.025f && fuelUsed <= 1.25f + tripKm * 8.5f;

            float wear = Mathf.Max(0f, passenger.tyres - keke.tyres) + Mathf.Max(0f, passenger.engine - keke.engine) + Mathf.Max(0f, passenger.condition - keke.condition);
            bool careful = safeTrip && wear <= 2f && keke.tyres >= 55f && keke.engine >= 55f;
            int careBonus = 0, masteryBonus = 0, fuelBonus = 0, marketBonus = 0, loyaltyBonus = 0, tip = 0;
            if (careful)
            {
                careBonus = Mathf.Min(350, Mathf.Max(35, Mathf.FloorToInt(fare * 0.05f)));
                fare += careBonus;
                ShowToast("Keke care bonus · +N" + careBonus.ToString("N0") + " · protected your vehicle");
            }

            passengerTrust = Mathf.Clamp(passengerTrust + (safeTrip ? 4f : -6f), 0f, 100f);
            fare = Mathf.Floor(fare * (0.9f + passengerTrust / 100f * 0.3f));

            // A trip that drags far beyond what the distance needs earns a cut fare, up to 30%.
            float seconds = Mathf.Max(0f, elapsed - passenger.elapsed);
            float allowedSeconds = 30f + tripKm * 75f;
            if (tripKm >= 0.05f && seconds > allowedSeconds * 1.4f)
            {
                float cut = Mathf.Clamp((seconds / allowedSeconds - 1.4f) * 0.25f, 0.05f, 0.3f);
                float before = fare;
                fare = Mathf.Floor(fare * (1f - cut));
                ShowToast("Passenger: \"Driver, we have been on this road forever!\" · fare cut by N" + (before - fare).ToString("N0"));
            }

            if (matched) streak++; else streak = 0;

            if (matchDrop)
            {
                fare = Mathf.Floor(fare * (matched ? 1.75f : 0.35f));
                if (matched) { matchedDrops++; ShowToast("Correct destination! x" + streak); }
                else ShowToast("Wrong stop · reduced fare");
            }
            else if (matched)
            {
                fare = Mathf.Floor(fare * 1.25f);
                matchedDrops++;
            }

            if (matched && (streak == 3 || streak == 5 || streak == 8 || streak == 12))
            {
                float rate = streak == 3 ? 0.08f : streak == 5 ? 0.12f : streak == 8 ? 0.16f : 0.20f;
                masteryBonus = Mathf.Max(60, Mathf.FloorToInt(passenger.fare * rate));
                fare += masteryBonus;
            }
            if (fuelEfficient)
            {
                fuelBonus = Mathf.Min(500, Mathf.Max(30, Mathf.FloorToInt(fare * 0.08f)));
                fare += fuelBonus;
                ShowToast("Fuel-smart trip · +N" + fuelBonus.ToString("N0") + " · saved " + fuelUsed.ToString("0.0") + " fuel");
            }
            if (passenger.group && matched && safeTrip)
            {
                marketBonus = Mathf.Min(450, Mathf.Max(40, Mathf.FloorToInt(fare * 0.07f)));
                fare += marketBonus;
                ShowToast("Market service bonus · +N" + marketBonus.ToString("N0") + " · safe delivery to the hub");
            }
            if (safeTrip && passengerTrust >= 80f)
            {
                loyaltyBonus = Mathf.Min(600, Mathf.Max(50, Mathf.FloorToInt(fare * 0.06f)));
                fare += loyaltyBonus;
                ShowToast("Trusted-driver loyalty · +N" + loyaltyBonus.ToString("N0") + " · passengers trust your keke");
            }
            if (matched && safeTrip && passengerTrust >= 65f)
            {
                tip = Mathf.Min(200, Mathf.Max(20, Mathf.FloorToInt(passenger.fare * 0.04f)));
                fare += tip;
                ShowToast("Passenger gratitude tip · +N" + tip.ToString("N0") + " · respectful, safe service");
            }

            if (safeTrip)
            {
                safeTripStreak = Mathf.Min(10, safeTripStreak + 1);
                int baseSafe = Mathf.Max(25, Mathf.FloorToInt(fare * 0.12f));
                float chainRate = Mathf.Min(0.10f, Mathf.Max(0, safeTripStreak - 1) * 0.02f);
                int chain = Mathf.FloorToInt(fare * chainRate);
                fare += baseSafe + chain;
                string tier = passengerTrust >= 80f ? "trusted driver" : passengerTrust >= 60f ? "good reputation" : "building trust";
                ShowToast("Safe trip · +N" + (baseSafe + chain).ToString("N0") + " · trust " + Mathf.RoundToInt(passengerTrust) + "/100 (" + tier + ")"
                          + (safeTripStreak > 1 ? " · safe streak " + safeTripStreak : ""));
            }
            else
            {
                ShowToast(safeTripStreak >= 2
                    ? "Safe-trip streak ended at " + safeTripStreak + " · passenger trust " + Mathf.RoundToInt(passengerTrust) + "/100"
                    : "Rough trip · passenger trust " + Mathf.RoundToInt(passengerTrust) + "/100 · drive more carefully");
                safeTripStreak = 0;
            }

            onboard.RemoveAt(0);
            Drops++;
            int paid = Mathf.FloorToInt(fare);
            Fares += paid;
            bool night = environment != null && environment.IsNight;
            Score += Mathf.FloorToInt(paid * (night ? 1.15f : 1f));
            combo = Mathf.Min(20, combo + 1);
            comboTimer = 5f;
            ShowToast(passenger.name + " dropped · +N" + paid.ToString("N0") + (masteryBonus > 0 ? " · route mastery +N" + masteryBonus + " (" + streak + " correct stops)" : ""));
            return true;
        }

        bool Refuel()
        {
            if (refillCooldown > 0f) return false;
            if (keke.fuel >= 98f) { ShowToast("Tank is nearly full"); return true; }
            keke.fuel = Mathf.Min(100f, keke.fuel + P.fuelRefill);
            refillCooldown = P.refuelCooldown;
            ShowToast("Fuel filled · Alhamdulillah");
            return true;
        }

        void HitPothole()
        {
            potholeHits++;
            string ev = environment != null ? environment.activeEvent : "";
            float severity = ev == "badRoad" ? 1.15f : ev == "muddy" ? 1.25f : 1f;
            float mod = driver != null && driver.damageTakenMod > 0f ? driver.damageTakenMod : 1f;
            keke.tyres = Mathf.Max(0f, keke.tyres - 7.5f * severity * mod);
            keke.condition = Mathf.Max(0f, keke.condition - 2.2f * severity * mod);
            keke.engine = Mathf.Max(0f, keke.engine - 0.8f * severity);
            keke.speed *= 0.86f;
            Shake = Mathf.Max(Shake, 0.24f * severity);
            keke.steer = Mathf.Clamp(keke.steer + (rng.NextDouble() < 0.5 ? -0.055f : 0.055f), -1f, 1f);
            ShowToast("POTHOLE! Tyres damaged · " + potholeHits + " hit" + (potholeHits == 1 ? "" : "s"));
        }

        // ------------------------------------------------------------------------------------------------ traffic

        static float Lookup(TypeValue[] table, string type, float fallback)
        {
            for (int i = 0; i < table.Length; i++) if (table[i].type == type) return table[i].value;
            return fallback;
        }

        void SpawnTraffic(int initialIndex)
        {
            TrafficRules rules = P.traffic;
            int extra = KanoTier.High && rules.highTierExtra != null ? rules.highTierExtra.Length : 0;
            int pick = rng.Next(rules.types.Length + extra);
            string type = pick < rules.types.Length ? rules.types[pick] : rules.highTierExtra[pick - rules.types.Length];
            int lane = rng.Next(0, 3);
            float depth = initialIndex >= 0 ? rules.initialFirstDepth + initialIndex * rules.initialDepthStep : Range(rules.spawnDepthMin, rules.spawnDepthMax);
            AddVehicle(type, lane, depth, Range(rules.sameDirectionSpeed[0], rules.sameDirectionSpeed[1]));
        }

        void AddVehicle(string type, int lane, float depth, float speed)
        {
            if (KanoData.Model(type) == null) type = "car";
            var v = new Vehicle
            {
                type = type, lane = lane, speed = speed, rel = depth * P.metresPerDepth,
                halfLength = Lookup(P.traffic.halfLength, type, 1.65f), halfWidth = Lookup(P.traffic.halfWidth, type, 0.82f),
            };
            v.root = new GameObject("Traffic " + type);
            v.root.transform.position = new Vector3((lane - 1) * 3f, 0f, ZFromRel(v.rel));
            traffic.Add(v);
            DressVehicle(v);
        }

        float ZFromRel(float rel) { return keke.transform.position.z + OriginAhead + rel; }

        async void DressVehicle(Vehicle v)
        {
            try
            {
                int variant = rng.Next(KanoTier.Variants(v.type));
                await KanoModelLoader.Clone(v.type, variant, v.root != null ? v.root.transform : null, Vector3.zero, 0f);
            }
            catch (Exception e) { Debug.LogWarning("Kano: traffic visual failed: " + e.Message); }
        }

        void UpdateTraffic(float dt)
        {
            float roadFactor = environment != null ? environment.TrafficRoadFactor : 1f;
            float playerX = keke.transform.position.x;
            float playerSpeed = keke.SignedSpeed;
            float pz = keke.transform.position.z;

            for (int i = traffic.Count - 1; i >= 0; i--)
            {
                Vehicle v = traffic[i];
                float previousRel = v.rel;
                float closing = playerSpeed - v.speed;
                v.rel -= closing / 3.6f * dt * roadFactor;

                float combinedHalfLength = v.halfLength + P.playerHalfLength;
                float impactDepth = Mathf.Clamp((v.halfLength + P.playerHalfLength - 2f) / P.metresPerDepth, 0.004f, 0.027f);
                bool crossedImpactPlane = closing > 0f && previousRel / P.metresPerDepth > impactDepth && v.rel / P.metresPerDepth <= impactDepth;
                float sepPrev = OriginAhead + previousRel;
                float sepNow = OriginAhead + v.rel;
                float swept = sepPrev * sepNow <= 0f ? 0f : Mathf.Min(Mathf.Abs(sepPrev), Mathf.Abs(sepNow));
                bool overlap = crossedImpactPlane || swept <= combinedHalfLength;

                float vx = (v.lane - 1) * 3f;
                float lateralGap = Mathf.Abs(vx - playerX);
                float collisionGap = P.playerHalfWidth + v.halfWidth + 0.12f;
                float nearMissGap = collisionGap + 0.72f;

                if (!v.passed && overlap)
                {
                    v.contactSeen = true;
                    v.minGap = Mathf.Min(v.minGap, lateralGap);
                    if (closing > 4f) v.closingSeen = true;
                    if (lateralGap <= collisionGap)
                    {
                        v.passed = true;
                        if (invuln <= 0f) Hit(v, Mathf.Abs(closing));
                    }
                    else if (lateralGap <= nearMissGap) v.nearMissPending = true;
                }
                else if (!v.passed && v.contactSeen)
                {
                    // Finalise a safe pass only after the body has cleared the keke.
                    v.passed = true;
                    if (v.nearMissPending && v.closingSeen && v.minGap <= nearMissGap)
                    {
                        nearMisses++;
                        combo = Mathf.Min(20, combo + 1);
                        comboTimer = 5.5f;
                        int bonus = Mathf.FloorToInt(80f * ComboMultiplier());
                        Score += bonus;
                        ShowToast("Near miss! +" + bonus + " · combo x" + combo);
                    }
                }

                if (v.rel / P.metresPerDepth < -0.12f || v.rel / P.metresPerDepth > 1.9f)
                {
                    if (v.root != null) Destroy(v.root);
                    traffic.RemoveAt(i);
                    continue;
                }
                if (v.root != null) v.root.transform.position = new Vector3(vx, 0f, pz + OriginAhead + v.rel);
            }
        }

        float ComboMultiplier() { return combo >= 12 ? 2f : combo >= 8 ? 1.6f : combo >= 5 ? 1.3f : combo >= 3 ? 1.15f : 1f; }

        void Hit(Vehicle v, float relativeSpeed)
        {
            collisions++;
            bool heavy = v.type == "truck" || v.type == "bus";
            float mod = driver != null && driver.damageTakenMod > 0f ? driver.damageTakenMod : 1f;
            float severity = Mathf.Clamp((relativeSpeed - 4f) / 48f, 0.08f, 1.1f);
            float bodyBase = heavy ? 15f : v.type == "keke" ? 5f : 7.5f;

            keke.speed *= 1f - (heavy ? 0.28f : 0.16f) * severity;
            keke.condition = Mathf.Max(0f, keke.condition - bodyBase * severity * mod);
            keke.engine = Mathf.Max(0f, keke.engine - (heavy ? 5.5f : 2.2f) * severity * mod);
            keke.tyres = Mathf.Max(0f, keke.tyres - (heavy ? 4.5f : 1.8f) * severity * mod);
            invuln = 1.15f;
            combo = 0;
            Shake = Mathf.Max(Shake, Mathf.Clamp(relativeSpeed / 65f, 0.2f, 1f));
            keke.steer = Mathf.Clamp(keke.steer + (rng.NextDouble() < 0.5 ? -1f : 1f) * 0.06f * severity, -1f, 1f);
            ShowToast(heavy ? "Heavy bump · check the keke, then keep going" : "Traffic scrape · ease off and recover");
        }

        // ------------------------------------------------------------------------------------------------ HUD

        void ShowToast(string text)
        {
            toasts.Add(new Toast { text = text, until = Time.time + 4f });
            if (toasts.Count > 4) toasts.RemoveAt(0);
        }

        GUIStyle hudLabel, hudBanner, zoneTag;

        void OnGUI()
        {
            if (keke == null || P == null) return;
            int size = Mathf.Max(18, Screen.height / 28);
            if (hudLabel == null || hudLabel.fontSize != size)
            {
                hudLabel = new GUIStyle(GUI.skin.label) { fontSize = size };
                hudBanner = new GUIStyle(GUI.skin.label) { fontSize = Mathf.RoundToInt(size * 0.85f), alignment = TextAnchor.UpperCenter, wordWrap = true };
                zoneTag = new GUIStyle(GUI.skin.label) { fontSize = Mathf.RoundToInt(size * 0.7f), alignment = TextAnchor.MiddleCenter, wordWrap = true };
            }

            int seats = 0;
            for (int i = 0; i < onboard.Count; i++) seats += onboard[i].seats;
            GUI.Label(new Rect(16, 10, Screen.width * 0.6f, size * 1.6f),
                Mathf.RoundToInt(keke.speed) + " km/h   fuel " + Mathf.RoundToInt(keke.fuel) + "%   earned N" + Fares.ToString("N0"), hudLabel);
            GUI.Label(new Rect(16, 10 + size * 1.3f, Screen.width * 0.6f, size * 1.6f),
                "seats " + seats + "/" + keke.Capacity + (onboard.Count > 0 ? "   to " + onboard[0].dest : "   looking for passengers"), hudLabel);
            if (environment != null)
            {
                int minutes = Mathf.FloorToInt(environment.clockMinutes);
                GUI.Label(new Rect(16, 10 + size * 2.6f, Screen.width * 0.6f, size * 1.6f),
                    (minutes / 60).ToString("00") + ":" + (minutes % 60).ToString("00") + "  " + environment.dayPart, hudLabel);
            }

            float y = size * 0.4f;
            for (int i = 0; i < toasts.Count; i++)
            {
                GUI.Label(new Rect(Screen.width * 0.25f, y, Screen.width * 0.5f, size * 2.4f), toasts[i].text, hudBanner);
                y += size * 1.2f;
            }

            // Stop labels float over the next zones.
            if (cam == null) return;
            for (int i = 0; i < zones.Count; i++)
            {
                Zone z = zones[i];
                if (z.depth > 0.55f || z.depth < 0.0f || string.IsNullOrEmpty(z.label)) continue;
                float x = z.kind == ZoneKind.Pothole ? (z.lane - 1) * 3f : (z.side < 0 ? -5.5f : 5.5f);
                Vector3 s = cam.WorldToScreenPoint(new Vector3(x, 2.9f, z.z));
                if (s.z <= 0f) continue;
                float w = Screen.width * 0.34f;
                GUI.Label(new Rect(s.x - w * 0.5f, Screen.height - s.y - size, w, size * 2f), z.label, zoneTag);
            }
        }
    }
}
