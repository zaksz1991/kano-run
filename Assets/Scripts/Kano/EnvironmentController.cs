// Time of day, season, weather and street events, ported from js/KanoAtmosphere.js, js/renderer3d.js (sky and fog)
// and js/game.js (updateEnvironment). Numbers come from StreamingAssets/Kano/environment.json.
//
//   Clock       (408 + seconds * 1.1) minutes, wraps every 24 h. Day parts: morning 5-11, afternoon 11-16, evening 16-19, else night.
//   Sky / fog   Same overrides the web renderer applies every frame: clear, harmattan haze, rain, night, night rain.
//   Events      One every 72-104 s, lasting 18-28 s: market, wedding, harmattan, badRoad, muddy, fuelQueue, juma, schoolGate,
//               mosqueJunction, rainPuddles. Muddy, rain, school and mosque change KekeDriver.environment (speed caps, grip).
//   Weather     Rain streaks, harmattan dust, and flat puddle / mud patches on the road.
//
// Light units differ between three.js and Unity, so ambientScale and sunScale below are starting points; tune them by eye on a phone.
using System;
using System.Collections.Generic;
using UnityEngine;

namespace Kano
{
    public class EnvironmentController : MonoBehaviour
    {
        public KekeDriver keke;
        public Camera cam;
        public WorldBuilder world;
        public bool highTier;

        [Header("Look (tune on a device)")]
        public float ambientScale = 0.5f;
        public float sunScale = 0.45f;
        public string season = "hotDry";            // hotDry, harmattan, rainy, cool

        [Header("State (read only)")]
        public float clockMinutes;
        public string dayPart = "morning";
        public string activeEvent = "";
        public float eventSecondsLeft;

        public event Action<string, string> EventStarted;   // id, message
        public event Action<string> EventEnded;             // id

        EnvironmentDef env;
        Light sun;
        float elapsed;
        float nextEventIn;
        string lastEvent = "";
        System.Random rng = new System.Random();

        Color skyNow, fogNow;
        float nearNow = 60f, farNow = 195f;
        bool lookReady;

        Cloud rain, dust;
        Puddles puddles;
        Material rainMaterial, dustMaterial;

        // ------------------------------------------------------------------------------------------------ public reads

        public bool IsNight { get { return FareCalculator.IsNight(clockMinutes); } }
        public bool Raining { get { return season == "rainy" || activeEvent == "rainPuddles"; } }
        public bool Hazy { get { return season == "harmattan" || activeEvent == "harmattan" || activeEvent == "badRoad" || activeEvent == "muddy"; } }
        public bool Muddy { get { return activeEvent == "muddy"; } }
        public bool Wedding { get { return activeEvent == "wedding"; } }
        public bool PotholeEvent { get { return activeEvent == "badRoad" || activeEvent == "rainPuddles"; } }

        // Traffic slows on Juma'a and on mud (js/game.js roadFactor).
        public float TrafficRoadFactor { get { return activeEvent == "juma" ? 0.78f : activeEvent == "muddy" ? 0.84f : 1f; } }

        public RoadEnvironment RoadEnv
        {
            get
            {
                switch (activeEvent)
                {
                    case "muddy": return RoadEnvironment.Muddy;
                    case "rainPuddles": return RoadEnvironment.RainPuddles;
                    case "schoolGate": return RoadEnvironment.SchoolGate;
                    case "mosqueJunction": return RoadEnvironment.MosqueJunction;
                    default: return RoadEnvironment.Clear;
                }
            }
        }

        // ------------------------------------------------------------------------------------------------ setup

        public void Begin(KekeDriver player, Camera camera, WorldBuilder builder, bool high)
        {
            keke = player; cam = camera; world = builder; highTier = high;
            env = KanoData.Env;
            clockMinutes = env.clockStartMinutes;
            nextEventIn = Range(env.eventGapMin, env.eventGapMax);

            sun = FindSun();
            RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Trilinear;
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.Linear;
            if (cam != null) { cam.clearFlags = CameraClearFlags.SolidColor; cam.farClipPlane = highTier ? 260f : 200f; }

            Material baseRain = Resources.Load<Material>("KanoRain");      // optional transparent material (see README)
            rainMaterial = baseRain != null ? baseRain : KanoMaterials.Make(Color.Lerp(Hex.Parse(env.skyRain), Hex.Parse(env.rainColor), 0.55f));
            dustMaterial = KanoMaterials.Make(Color.Lerp(Hex.Parse(env.skyHarmattan), Hex.Parse(env.dustColor), 0.5f));

            rain = new Cloud("Rain", highTier ? env.rainCountHigh : env.rainCountPhone, new Vector3(13f, 10f, 44f), 0.02f, rainMaterial, true, rng);
            rain.speedMin = env.rainSpeedMin; rain.speedMax = env.rainSpeedMax;
            rain.lengthMin = env.rainLengthMin; rain.lengthMax = env.rainLengthMax;
            dust = new Cloud("Dust", highTier ? env.dustCountHigh : env.dustCountPhone, new Vector3(14f, 6f, 40f), 0.07f, dustMaterial, false, rng);
            dust.speedMin = -0.05f; dust.speedMax = 0.05f; dust.lengthMin = 0.06f; dust.lengthMax = 0.1f;
            dust.drift = new Vector3(0.6f, 0f, -0.35f);

            puddles = new Puddles(env, rng);
            enabled = true;
        }

        static Light FindSun()
        {
            Light found = RenderSettings.sun;
            if (found == null)
            {
                foreach (Light l in FindObjectsByType<Light>(FindObjectsSortMode.None))
                    if (l.type == LightType.Directional) { found = l; break; }
            }
            if (found == null)
            {
                found = new GameObject("Sun").AddComponent<Light>();
                found.type = LightType.Directional;
            }
            found.shadows = LightShadows.None;       // shadows are the first thing to cut on a Mali-G52
            // The web sun sits at (-8, 14, 5) looking at the origin. Unity looks down +Z, so z flips.
            Vector3 from = new Vector3(-8f, 14f, -5f);
            found.transform.rotation = Quaternion.LookRotation(-from.normalized);
            return found;
        }

        // ------------------------------------------------------------------------------------------------ frame

        void Update()
        {
            if (env == null || cam == null) return;
            float dt = Time.deltaTime;
            elapsed += dt;
            clockMinutes = (env.clockStartMinutes + elapsed * env.clockMinutesPerSecond + skippedMinutes) % 1440f;
            dayPart = DayPartFor(clockMinutes);

            TickEvents(dt);
            ApplyLook(dt);
            if (keke != null) keke.environment = RoadEnv;

            Vector3 camPos = cam.transform.position;
            rain.Visible = Raining;
            dust.Visible = Hazy;
            rain.Step(cam, dt, Vector3.zero);
            dust.Step(cam, dt, dust.drift);

            bool showPuddles = Raining || Muddy;
            puddles.Step(camPos.z, showPuddles, Muddy && !Raining);

            if (world != null && world.Asphalt != null)
            {
                Color dry = Hex.Parse(KanoData.World.road.asphaltColor);
                world.Asphalt.color = Color.Lerp(world.Asphalt.color, Raining ? dry * 0.78f : dry, 1f - Mathf.Exp(-2f * dt));
                if (world.Asphalt.HasProperty("_Smoothness")) world.Asphalt.SetFloat("_Smoothness", Raining ? 0.6f : 0.05f);
            }
        }

        static string DayPartFor(float minutes)
        {
            float h = minutes / 60f;
            if (h >= 5f && h < 11f) return "morning";
            if (h >= 11f && h < 16f) return "afternoon";
            if (h >= 16f && h < 19f) return "evening";
            return "night";
        }

        TimeProfile TimeProfileFor(string id)
        {
            for (int i = 0; i < env.times.Length; i++) if (env.times[i].id == id) return env.times[i];
            return env.times[0];
        }

        SeasonProfile SeasonProfileFor(string id)
        {
            for (int i = 0; i < env.seasons.Length; i++) if (env.seasons[i].id == id) return env.seasons[i];
            return env.seasons[0];
        }

        void ApplyLook(float dt)
        {
            bool night = IsNight;
            bool raining = Raining;
            bool hazy = Hazy;

            Color skyTarget = night ? Hex.Parse(raining ? env.skyNightRain : env.skyNight)
                : hazy ? Hex.Parse(env.skyHarmattan)
                : raining ? Hex.Parse(env.skyRain)
                : Hex.Parse(env.skyDay);
            Color fogTarget = night ? Hex.Parse(raining ? env.fogNightRain : env.fogNight) : skyTarget;

            FogSet fog = highTier ? env.fogHigh : env.fogPhone;
            float nearTarget = hazy ? fog.harmattanNear : raining ? fog.rainNear : fog.clearNear;
            float farTarget = hazy ? fog.harmattanFar : raining ? fog.rainFar : fog.clearFar;

            if (!lookReady) { skyNow = skyTarget; fogNow = fogTarget; nearNow = nearTarget; farNow = farTarget; lookReady = true; }
            float k = 1f - Mathf.Exp(-1.6f * dt);                   // events fade in rather than snap
            skyNow = Color.Lerp(skyNow, skyTarget, k);
            fogNow = Color.Lerp(fogNow, fogTarget, k);
            nearNow = Mathf.Lerp(nearNow, nearTarget, k);
            farNow = Mathf.Lerp(farNow, farTarget, k);

            cam.backgroundColor = skyNow;
            RenderSettings.fogColor = fogNow;
            RenderSettings.fogStartDistance = nearNow;
            RenderSettings.fogEndDistance = farNow;

            // Lights: time-of-day profile times season profile, as in KanoAtmosphere.profileFor.
            TimeProfile time = TimeProfileFor(dayPart);
            SeasonProfile seasonProfile = SeasonProfileFor(season);
            float hemi = env.hemiBase * time.hemi * seasonProfile.hemi * ambientScale;
            Color sky = Hex.Parse(env.hemiSky) * hemi;
            Color ground = Hex.Parse(env.hemiGround) * hemi;
            RenderSettings.ambientSkyColor = Clamp(sky);
            RenderSettings.ambientGroundColor = Clamp(ground);
            RenderSettings.ambientEquatorColor = Clamp(Color.Lerp(sky, ground, 0.5f));
            if (sun != null)
            {
                sun.color = Color.Lerp(Hex.Parse(env.sun), Hex.Parse(time.light), 0.65f);
                sun.intensity = env.sunBase * time.directional * seasonProfile.directional * sunScale;
            }
        }

        static Color Clamp(Color c) { return new Color(Mathf.Min(c.r, 1.5f), Mathf.Min(c.g, 1.5f), Mathf.Min(c.b, 1.5f), 1f); }

        // ------------------------------------------------------------------------------------------------ events

        float skippedMinutes;

        void TickEvents(float dt)
        {
            if (activeEvent != "")
            {
                eventSecondsLeft -= dt;
                if (eventSecondsLeft <= 0f) EndEvent();
                return;
            }
            nextEventIn -= dt;
            if (nextEventIn <= 0f && env.events.Length > 0)
            {
                StreetEvent pick = env.events[rng.Next(env.events.Length)];
                if (pick.id == lastEvent) pick = env.events[(Array.IndexOf(env.events, pick) + 1) % env.events.Length];
                StartEvent(pick);
            }
        }

        void StartEvent(StreetEvent e)
        {
            activeEvent = e.id;
            lastEvent = e.id;
            eventSecondsLeft = Range(env.eventLengthMin, env.eventLengthMax);
            EventStarted?.Invoke(e.id, e.message);
        }

        void EndEvent()
        {
            string id = activeEvent;
            activeEvent = "";
            eventSecondsLeft = 0f;
            nextEventIn = Range(env.eventGapMin, env.eventGapMax);
            EventEnded?.Invoke(id);
        }

        public void Force(string id)
        {
            if (env == null) return;
            if (activeEvent != "") EndEvent();
            foreach (StreetEvent e in env.events) if (e.id == id) { StartEvent(e); return; }
        }

        float Range(float a, float b) { return a + (float)rng.NextDouble() * (b - a); }

        // ------------------------------------------------------------------------------------------------ debug panel (editor and development builds only)

#if UNITY_EDITOR || DEVELOPMENT_BUILD
        bool panel;
        void OnGUI()
        {
            if (env == null) return;
            int size = Mathf.Max(14, Screen.height / 45);
            var style = new GUIStyle(GUI.skin.button) { fontSize = size };
            if (GUI.Button(new Rect(Screen.width - size * 4f, Screen.height - size * 2.4f, size * 3.6f, size * 2f), panel ? "Env x" : "Env", style)) panel = !panel;
            if (!panel) return;
            float y = Screen.height - size * 2.4f;
            float x = Screen.width - size * 11f;
            foreach (StreetEvent e in env.events)
            {
                y -= size * 1.8f;
                if (GUI.Button(new Rect(x, y, size * 10.6f, size * 1.7f), e.id, style)) Force(e.id);
            }
            y -= size * 1.8f;
            if (GUI.Button(new Rect(x, y, size * 10.6f, size * 1.7f), "Season: " + season, style))
            {
                int i = Array.FindIndex(env.seasons, s => s.id == season);
                season = env.seasons[(i + 1) % env.seasons.Length].id;
            }
            y -= size * 1.8f;
            if (GUI.Button(new Rect(x, y, size * 10.6f, size * 1.7f), "+3 h  (" + dayPart + ")", style)) skippedMinutes += 180f;
        }
#endif

        // ------------------------------------------------------------------------------------------------ rain and dust

        // A cloud of camera-facing quads around the camera, rebuilt each frame into one dynamic mesh (one draw call).
        class Cloud
        {
            public float speedMin, speedMax, lengthMin, lengthMax;
            public Vector3 drift;
            public bool Visible { set { if (go.activeSelf != value) { go.SetActive(value); if (value) seeded = false; } } }

            readonly GameObject go;
            readonly Mesh mesh;
            readonly Vector3[] pos, verts;
            readonly float[] fall, length;
            readonly Vector3 extent;
            readonly float width;
            readonly bool streak;
            readonly int count;
            bool seeded;

            public Cloud(string name, int count, Vector3 extent, float width, Material material, bool streak, System.Random rng)
            {
                this.count = count; this.extent = extent; this.width = width; this.streak = streak;
                pos = new Vector3[count]; verts = new Vector3[count * 4];
                fall = new float[count]; length = new float[count];
                go = new GameObject(name);
                mesh = new Mesh { name = name };
                mesh.MarkDynamic();
                var tris = new int[count * 6];
                for (int i = 0; i < count; i++)
                {
                    int v = i * 4, t = i * 6;
                    tris[t] = v; tris[t + 1] = v + 1; tris[t + 2] = v + 2;
                    tris[t + 3] = v; tris[t + 4] = v + 2; tris[t + 5] = v + 3;
                }
                mesh.vertices = new Vector3[count * 4];
                mesh.triangles = tris;
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                var r = go.AddComponent<MeshRenderer>();
                r.sharedMaterial = material;
                r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                r.receiveShadows = false;
                go.SetActive(false);
                this.rng = rng;
            }
            readonly System.Random rng;

            float R() { return (float)rng.NextDouble(); }

            void Seed(Vector3 c)
            {
                for (int i = 0; i < count; i++)
                {
                    pos[i] = new Vector3(c.x + (R() * 2f - 1f) * extent.x, R() * extent.y, c.z - 6f + R() * extent.z);
                    fall[i] = speedMin + R() * (speedMax - speedMin);
                    length[i] = lengthMin + R() * (lengthMax - lengthMin);
                }
                seeded = true;
            }

            public void Step(Camera cam, float dt, Vector3 wind)
            {
                if (!go.activeSelf) return;
                Vector3 c = cam.transform.position;
                if (!seeded) Seed(c);
                Vector3 right = cam.transform.right * (width * 0.5f);
                Vector3 up = streak ? Vector3.up : cam.transform.up;
                for (int i = 0; i < count; i++)
                {
                    Vector3 p = pos[i];
                    p += wind * dt;
                    p.y -= fall[i] * dt;
                    if (p.y < 0f) p.y += extent.y;
                    else if (p.y > extent.y) p.y -= extent.y;
                    if (p.x < c.x - extent.x) p.x += extent.x * 2f; else if (p.x > c.x + extent.x) p.x -= extent.x * 2f;
                    if (p.z < c.z - 6f) p.z += extent.z; else if (p.z > c.z - 6f + extent.z) p.z -= extent.z;
                    pos[i] = p;
                    Vector3 half = up * (length[i] * 0.5f);
                    int v = i * 4;
                    verts[v] = p - right - half; verts[v + 1] = p - right + half;
                    verts[v + 2] = p + right + half; verts[v + 3] = p + right - half;
                }
                mesh.vertices = verts;
                mesh.bounds = new Bounds(c, new Vector3(extent.x * 2f, extent.y * 2f, extent.z * 2f));
            }
        }

        // ------------------------------------------------------------------------------------------------ puddles and mud

        // A fixed pool of flat patches that are moved ahead of the driver as the road scrolls by, on a 200 m loop.
        class Puddles
        {
            const int Pool = 12;
            const float Step = 16.5f;
            readonly GameObject root;
            readonly Transform[] items = new Transform[Pool];
            readonly int[] index = new int[Pool];
            readonly Material water, mud;
            readonly MeshRenderer[] renderers = new MeshRenderer[Pool];
            readonly float y;
            int maxIndex;
            bool seeded;
            bool lastMud;

            public Puddles(EnvironmentDef e, System.Random rng)
            {
                y = 0.03f;     // the web draws these at 0.085 over a transparent material; opaque patches sit lower so they do not form a ledge
                water = KanoMaterials.Make(new Color(0.43f, 0.55f, 0.62f), 0.8f);
                mud = KanoMaterials.Make(Hex.Parse(e.mudColor));
                root = new GameObject("Puddles");
                Mesh disc = KanoMeshes.Disc(14);
                for (int i = 0; i < Pool; i++)
                {
                    var go = new GameObject("patch");
                    go.transform.SetParent(root.transform, false);
                    go.AddComponent<MeshFilter>().sharedMesh = disc;
                    renderers[i] = go.AddComponent<MeshRenderer>();
                    renderers[i].sharedMaterial = water;
                    renderers[i].shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                    renderers[i].receiveShadows = false;
                    items[i] = go.transform;
                }
                root.SetActive(false);
            }

            static float Hash(int n, int salt)
            {
                unchecked
                {
                    uint h = (uint)(n * 73856093) ^ (uint)(salt * 19349663);
                    h ^= h >> 13; h *= 1274126177u; h ^= h >> 16;
                    return (h & 0xFFFF) / 65535f;
                }
            }

            void Place(int slot, int n)
            {
                index[slot] = n;
                int lane = ((n * 7 + 3) % 3 + 3) % 3 - 1;
                float w = 1.2f + Hash(n, 3) * 1.5f;
                items[slot].position = new Vector3(lane * 3f + (Hash(n, 2) - 0.5f) * 1.3f, y, n * Step + Hash(n, 1) * 7f);
                items[slot].localScale = new Vector3(w, 1f, w * (1.35f + Hash(n, 4) * 0.8f));
            }

            public void Step(float camZ, bool visible, bool asMud)
            {
                if (root.activeSelf != visible) root.SetActive(visible);
                if (!visible) return;
                if (!seeded)
                {
                    int first = Mathf.FloorToInt((camZ - 10f) / Step);
                    for (int i = 0; i < Pool; i++) Place(i, first + i);
                    maxIndex = first + Pool - 1;
                    seeded = true;
                }
                for (int i = 0; i < Pool; i++)
                {
                    if (items[i].position.z < camZ - 12f) Place(i, ++maxIndex);
                }
                if (asMud != lastMud)
                {
                    for (int i = 0; i < Pool; i++) renderers[i].sharedMaterial = asMud ? mud : water;
                    lastMud = asMud;
                }
            }
        }
    }
}
