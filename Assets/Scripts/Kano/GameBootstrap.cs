// Drop-in test scene. No scene file is needed: this class creates everything when Play is pressed.
// It loads the exported data, spawns Hassan's own keke GLB, a few of his own buildings, a simple road strip,
// a chase camera, and runs a one-passenger trip loop so you can feel the speed, load, fuel and fare rules.
// The road strip and ground are plain test surfaces; replace them with your Kano road GLBs for a real build.
using System.Collections;
using UnityEngine;

namespace Kano
{
    public class GameBootstrap : MonoBehaviour
    {
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void Boot()
        {
            if (FindFirstObjectByType<GameBootstrap>() != null) return;
            new GameObject("KanoGame").AddComponent<GameBootstrap>();
        }

        KekeDriver keke;
        Transform cam;
        Transform ground;
        string status = "Loading…";
        string trip = "";
        int earnings;
        float elapsed;
        System.Random rng = new System.Random();

        RouteDef route;
        float tripStartKm;
        float tripLengthKm = 0.5f;
        int fare;
        int seats;
        bool onBoard;

        static readonly string[] BuildingKeys = { "buildingFlatA", "buildingFlatD", "buildingFlatR", "building", "industrialBuilding" };

        IEnumerator Start()
        {
            // Phone friendly defaults. 30 fps keeps a Mali-G52 cool; raise it after you measure on the device.
            Application.targetFrameRate = 30;
            QualitySettings.vSyncCount = 0;
            QualitySettings.shadows = ShadowQuality.Disable;

            string error = null;
            yield return KanoData.LoadAll(e => error = e);
            if (!KanoData.Ready) { status = "Data failed: " + (error ?? "empty files") + ". Run tools/export-for-unity.mjs."; yield break; }

            BuildWorld();
            keke = new GameObject("Player").AddComponent<KekeDriver>();
            keke.driver = KanoData.Driver("ruffneck");
            keke.mode = KekeMode.Career;
            keke.gameObject.AddComponent<KanoInput>().driver = keke;

            // Real keke model, one of the catalog's variants.
            var task = KanoModelLoader.Spawn("keke", 0, keke.transform);
            while (!task.IsCompleted) yield return null;
            if (task.Result == null) status = "Keke GLB missing. Copy assets/models to Assets/StreamingAssets/Models.";
            else status = "";

            // A few real buildings along both sides.
            for (int i = 0; i < 16; i++)
            {
                string key = BuildingKeys[i % BuildingKeys.Length];
                if (KanoData.Model(key) == null) continue;
                var t = KanoModelLoader.Spawn(key, i % 3, null);
                while (!t.IsCompleted) yield return null;
                if (t.Result == null) continue;
                float side = (i % 2 == 0) ? -1f : 1f;
                t.Result.transform.position = new Vector3(side * 14f, 0f, 20f + (i / 2) * 26f);
                t.Result.transform.rotation = Quaternion.Euler(0f, side > 0 ? -90f : 90f, 0f);
            }

            NewPassenger();
        }

        void BuildWorld()
        {
            var camGo = Camera.main != null ? Camera.main.gameObject : new GameObject("Camera", typeof(Camera));
            camGo.tag = "MainCamera";
            cam = camGo.transform;
            Camera c = camGo.GetComponent<Camera>();
            c.clearFlags = CameraClearFlags.SolidColor;
            c.backgroundColor = new Color(0.78f, 0.84f, 0.92f);
            c.farClipPlane = 220f;
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.Linear;
            RenderSettings.fogColor = c.backgroundColor;
            RenderSettings.fogStartDistance = 90f;
            RenderSettings.fogEndDistance = 200f;

            var group = new GameObject("Ground");
            ground = group.transform;
            MakeStrip("Verge", new Vector3(0f, -0.02f, 0f), new Vector3(60f, 1f, 400f), new Color(0.62f, 0.54f, 0.40f));
            MakeStrip("Road", new Vector3(0f, 0f, 0f), new Vector3(10.5f, 1f, 400f), new Color(0.16f, 0.16f, 0.17f));

            if (FindFirstObjectByType<Light>() == null)
            {
                var l = new GameObject("Sun").AddComponent<Light>();
                l.type = LightType.Directional;
                l.shadows = LightShadows.None;
                l.transform.rotation = Quaternion.Euler(50f, -30f, 0f);
            }
        }

        void MakeStrip(string name, Vector3 pos, Vector3 scale, Color color)
        {
            var go = GameObject.CreatePrimitive(PrimitiveType.Plane);
            go.name = name;
            go.transform.SetParent(ground, false);
            go.transform.localPosition = pos;
            go.transform.localScale = new Vector3(scale.x / 10f, 1f, scale.z / 10f);
            Destroy(go.GetComponent<Collider>());
            var r = go.GetComponent<Renderer>();
            r.material.color = color;            // the primitive already carries the project's default material, so no Shader.Find
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        }

        void NewPassenger()
        {
            route = KanoData.Routes[rng.Next(KanoData.Routes.Length)];
            seats = 1 + rng.Next(2);
            bool night = FareCalculator.IsNight((408f + elapsed * 1.1f) % 1440f);
            fare = FareCalculator.Fare(route, keke.driver, night, false, false, false, 1f, rng);
            keke.seatsLoaded = seats;
            tripStartKm = keke.distanceKm;
            tripLengthKm = 0.4f + (float)rng.NextDouble() * 0.5f;
            onBoard = true;
            trip = "Passenger to " + route.name + " · fare N" + fare + " · " + tripLengthKm.ToString("0.0") + " km";
        }

        void Update()
        {
            if (keke == null) return;
            elapsed += Time.deltaTime;

            Vector3 kp = keke.transform.position;
            Vector3 want = kp + new Vector3(0f, 3.1f, -6.4f);
            cam.position = Vector3.Lerp(cam.position, want, 1f - Mathf.Exp(-6f * Time.deltaTime));
            cam.LookAt(kp + new Vector3(0f, 1.0f, 6f));

            // Keep the ground under the keke, snapped so the texture-less strips never show an edge.
            ground.position = new Vector3(0f, 0f, Mathf.Floor(kp.z / 100f) * 100f);

            if (onBoard && keke.distanceKm - tripStartKm >= tripLengthKm)
            {
                earnings += fare;
                onBoard = false;
                keke.seatsLoaded = 0;
                StartCoroutine(NextPassengerSoon());
            }
            if (keke.TankEmpty && keke.speed < 0.5f) keke.Refuel();   // test scene only: free fuel when it runs dry
        }

        IEnumerator NextPassengerSoon()
        {
            trip = "Dropped off. Next passenger…";
            yield return new WaitForSeconds(2f);
            NewPassenger();
        }

        void OnGUI()
        {
            if (keke == null) { GUI.Label(new Rect(16, 16, Screen.width - 32, 60), status); return; }
            int size = Mathf.Max(18, Screen.height / 28);
            var style = new GUIStyle(GUI.skin.label) { fontSize = size };
            GUI.Label(new Rect(16, 12, Screen.width - 32, size * 2), Mathf.RoundToInt(keke.speed) + " km/h   fuel " + Mathf.RoundToInt(keke.fuel) + "%   earned N" + earnings, style);
            GUI.Label(new Rect(16, 12 + size * 1.4f, Screen.width - 32, size * 2), trip, style);
            if (!string.IsNullOrEmpty(status)) GUI.Label(new Rect(16, 12 + size * 2.8f, Screen.width - 32, size * 2), status, style);
        }
    }
}
