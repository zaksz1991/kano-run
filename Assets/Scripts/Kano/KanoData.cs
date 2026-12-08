// Kano Life data loader. Reads the JSON files that tools/export-for-unity.mjs wrote into StreamingAssets/Kano.
// Works on Android: StreamingAssets lives inside the APK, so it is read with UnityWebRequest, not System.IO.
using System;
using System.Collections;
using UnityEngine;
using UnityEngine.Networking;

namespace Kano
{
    [Serializable] public class Wrap<T> { public T[] items; }

    [Serializable] public class RouteDef { public string id; public string name; public string district; public int baseFare; public string[] landmarks; public float difficulty; }
    [Serializable] public class DriverDef { public string id; public string name; public string blurb; public float speedMod = 1f; public float fareMult = 1f; public int capacityMod; public float damageTakenMod = 1f; public float luck = 1f; }
    [Serializable] public class ModeDef { public string id; public string label; public float target; }          // target is km, 0 = open ended
    [Serializable] public class MissionDef { public string id; public string text; public int target; public string key; public int reward; public string terminal; public int threshold; public int distance; public int maxHits; }
    [Serializable] public class RadioDef { public string name; public string freq; }
    [Serializable] public class PaintDef { public string id; public string name; public string color; public int price; public string blurb; }
    [Serializable] public class AchievementDef { public string id; public string name; }
    [Serializable] public class DialectLine { public string key; public string text; }
    [Serializable] public class DialectDef { public string lang; public DialectLine[] lines; }
    [Serializable] public class ModelEntry { public string key; public string[] files; public bool upright; public float target; public float[] yawFix; }

    public static class KanoData
    {
        public static RouteDef[] Routes = new RouteDef[0];
        public static DriverDef[] Drivers = new DriverDef[0];
        public static ModeDef[] Modes = new ModeDef[0];
        public static MissionDef[] Missions = new MissionDef[0];
        public static MissionDef[] DailyMissions = new MissionDef[0];
        public static RadioDef[] Radio = new RadioDef[0];
        public static PaintDef[] Paints = new PaintDef[0];
        public static AchievementDef[] Achievements = new AchievementDef[0];
        public static DialectDef[] Dialects = new DialectDef[0];
        public static ModelEntry[] Models = new ModelEntry[0];
        public static WorldDef World;
        public static EnvironmentDef Env;
        public static PlayDef Play;

        public static bool Ready;

        public static IEnumerator LoadAll(Action<string> onError = null)
        {
            Ready = false;
            yield return Load<RouteDef>("routes.json", v => Routes = v, onError);
            yield return Load<DriverDef>("drivers.json", v => Drivers = v, onError);
            yield return Load<ModeDef>("modes.json", v => Modes = v, onError);
            yield return Load<MissionDef>("missions.json", v => Missions = v, onError);
            yield return Load<MissionDef>("daily_missions.json", v => DailyMissions = v, onError);
            yield return Load<RadioDef>("radio.json", v => Radio = v, onError);
            yield return Load<PaintDef>("paints.json", v => Paints = v, onError);
            yield return Load<AchievementDef>("achievements.json", v => Achievements = v, onError);
            yield return Load<DialectDef>("dialect.json", v => Dialects = v, onError);
            yield return Load<ModelEntry>("models.json", v => Models = v, onError);
            yield return LoadObject<WorldDef>("world.json", v => World = v, onError);
            yield return LoadObject<EnvironmentDef>("environment.json", v => Env = v, onError);
            yield return LoadObject<PlayDef>("play.json", v => Play = v, onError);
            Ready = Routes.Length > 0 && Drivers.Length > 0 && Models.Length > 0 && World != null && Env != null && Play != null;
        }

        // Files that are one object (world.json, environment.json, play.json) rather than a list.
        static IEnumerator LoadObject<T>(string file, Action<T> assign, Action<string> onError) where T : class
        {
            string path = Application.streamingAssetsPath + "/Kano/" + file;
            if (!path.Contains("://")) path = "file://" + path;
            using (UnityWebRequest req = UnityWebRequest.Get(path))
            {
                yield return req.SendWebRequest();
                if (req.result != UnityWebRequest.Result.Success)
                {
                    onError?.Invoke(file + ": " + req.error);
                    yield break;
                }
                T value = JsonUtility.FromJson<T>(req.downloadHandler.text);
                if (value != null) assign(value);
            }
        }

        static IEnumerator Load<T>(string file, Action<T[]> assign, Action<string> onError)
        {
            string path = Application.streamingAssetsPath + "/Kano/" + file;
            if (!path.Contains("://")) path = "file://" + path;   // desktop and editor paths need a scheme
            using (UnityWebRequest req = UnityWebRequest.Get(path))
            {
                yield return req.SendWebRequest();
                if (req.result != UnityWebRequest.Result.Success)
                {
                    onError?.Invoke(file + ": " + req.error);
                    yield break;
                }
                Wrap<T> wrap = JsonUtility.FromJson<Wrap<T>>(req.downloadHandler.text);
                if (wrap != null && wrap.items != null) assign(wrap.items);
            }
        }

        public static ModelEntry Model(string key)
        {
            for (int i = 0; i < Models.Length; i++) if (Models[i].key == key) return Models[i];
            return null;
        }

        public static DriverDef Driver(string id)
        {
            for (int i = 0; i < Drivers.Length; i++) if (Drivers[i].id == id) return Drivers[i];
            return Drivers.Length > 0 ? Drivers[0] : null;
        }

        public static string Line(string lang, string key)
        {
            for (int i = 0; i < Dialects.Length; i++)
            {
                if (Dialects[i].lang != lang) continue;
                foreach (DialectLine l in Dialects[i].lines) if (l.key == key) return l.text;
            }
            return "";
        }
    }
}
