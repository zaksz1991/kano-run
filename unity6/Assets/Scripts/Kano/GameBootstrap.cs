// Drop-in scene. No scene file is needed: this class creates everything when Play is pressed.
// It loads the exported data, spawns Hassan's own keke GLB, then starts three systems:
//   WorldBuilder          the endless road with buildings, neem trees, props and street lights
//   EnvironmentController the day cycle, season, weather and street events
//   PlaySession           roadside stops, passengers, fares, fuel, potholes and traffic
// plus a chase camera and the touch / keyboard input.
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
        PlaySession play;
        Transform cam;
        string status = "Loading…";

        IEnumerator Start()
        {
            // Phone friendly defaults. 30 fps keeps a Mali-G52 cool; raise it after you measure on the device.
            Application.targetFrameRate = 30;
            QualitySettings.vSyncCount = 0;
            QualitySettings.shadows = ShadowQuality.Disable;

            string error = null;
            yield return KanoData.LoadAll(e => error = e);
            if (!KanoData.Ready) { status = "Data failed: " + (error ?? "empty files") + ". Run tools/export-for-unity.mjs."; yield break; }

            GameObject camGo = Camera.main != null ? Camera.main.gameObject : new GameObject("Camera", typeof(Camera));
            camGo.tag = "MainCamera";
            cam = camGo.transform;
            Camera camera = camGo.GetComponent<Camera>();

            keke = new GameObject("Player").AddComponent<KekeDriver>();
            keke.driver = KanoData.Driver("ruffneck");
            keke.mode = KekeMode.Career;
            keke.gameObject.AddComponent<KanoInput>().driver = keke;
            cam.position = keke.transform.position + new Vector3(0f, 3.1f, -6.4f);

            bool high = KanoTier.High;
            var world = new GameObject("World").AddComponent<WorldBuilder>();
            world.Begin(keke.transform, high);

            var environment = new GameObject("Environment").AddComponent<EnvironmentController>();
            environment.Begin(keke, camera, world, high);

            var route = KanoData.Routes[Random.Range(0, KanoData.Routes.Length)];
            play = new GameObject("Play").AddComponent<PlaySession>();
            play.Begin(keke, environment, camera, route);

            // The real keke GLB, one of the catalog's variants.
            var task = KanoModelLoader.Spawn("keke", 0, keke.transform);
            while (!task.IsCompleted) yield return null;
            status = task.Result == null ? "Keke GLB missing. Copy assets/models to Assets/StreamingAssets/Models." : "";
        }

        void LateUpdate()
        {
            if (keke == null || cam == null) return;
            Vector3 kp = keke.transform.position;
            Vector3 want = kp + new Vector3(0f, 3.1f, -6.4f);
            cam.position = Vector3.Lerp(cam.position, want, 1f - Mathf.Exp(-6f * Time.deltaTime));
            cam.LookAt(kp + new Vector3(0f, 1.0f, 6f));
            if (play != null && play.Shake > 0.01f) cam.position += Random.insideUnitSphere * (play.Shake * 0.18f);
        }

        void OnGUI()
        {
            if (play != null && string.IsNullOrEmpty(status)) return;      // PlaySession draws the HUD once the game is running
            int size = Mathf.Max(18, Screen.height / 28);
            var style = new GUIStyle(GUI.skin.label) { fontSize = size };
            GUI.Label(new Rect(16, Screen.height - size * 2.4f, Screen.width - 32, size * 2), status, style);
        }
    }
}
