// Loads one of Hassan's own GLB models at runtime with glTFast and normalises it the way js/ModelManager.js does:
// scaled so its height equals the catalog target, feet on the ground, centred on x and z.
// Package: com.unity.cloud.gltfast (Window > Package Manager > + > Add package by name).
using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using GLTFast;
using UnityEngine;

namespace Kano
{
    public static class KanoModelLoader
    {
        // three.js and Unity both read glTF with the front on +Z, so Unity needs no extra half turn.
        // The yaw fix values in models.json were measured in three.js; if a truck or bus sits sideways, flip this sign.
        const float YawSign = -1f;

        public static string UriFor(string relativePath)
        {
            string[] parts = relativePath.Split('/');
            for (int i = 0; i < parts.Length; i++) parts[i] = Uri.EscapeDataString(parts[i]);
            return Application.streamingAssetsPath + "/Models/" + string.Join("/", parts);
        }

        public static async Task<GameObject> Spawn(string key, int variant, Transform parent)
        {
            ModelEntry entry = KanoData.Model(key);
            if (entry == null || entry.files == null || entry.files.Length == 0)
            {
                Debug.LogWarning("Kano: no model catalog entry for '" + key + "'");
                return null;
            }

            int v = Mathf.Clamp(variant, 0, entry.files.Length - 1);
            string relative = entry.files[v];

            var gltf = new GltfImport();
            bool loaded = await gltf.Load(UriFor(relative));
            if (!loaded)
            {
                Debug.LogWarning("Kano: could not load " + relative);
                return null;
            }

            var holder = new GameObject(key);
            holder.transform.SetParent(parent, false);
            var content = new GameObject("model");
            content.transform.SetParent(holder.transform, false);

            bool placed = await gltf.InstantiateMainSceneAsync(content.transform);
            if (!placed)
            {
                UnityEngine.Object.Destroy(holder);
                return null;
            }

            float yaw = (entry.yawFix != null && v < entry.yawFix.Length) ? entry.yawFix[v] : 0f;
            if (Mathf.Abs(yaw) > 0.0001f) content.transform.localRotation = Quaternion.Euler(0f, YawSign * yaw * Mathf.Rad2Deg, 0f);

            Normalise(holder.transform, content.transform, entry.target);
            return holder;
        }

        // ---- Templates: each GLB is read from disk once; every building, tree or car in the world is a cheap copy. ----
        static readonly Dictionary<string, Task<GameObject>> templates = new Dictionary<string, Task<GameObject>>();
        static Transform templateRoot;

        // The editor can enter Play mode without reloading the domain; forget templates from the last run.
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics() { templates.Clear(); templateRoot = null; }

        static Transform TemplateRoot()
        {
            if (templateRoot == null)
            {
                // Loaded active and far below the world so renderer bounds are valid, then switched off per template.
                var go = new GameObject("KanoTemplates");
                go.transform.position = new Vector3(0f, -1000f, 0f);
                UnityEngine.Object.DontDestroyOnLoad(go);
                templateRoot = go.transform;
            }
            return templateRoot;
        }

        static async Task<GameObject> LoadTemplate(string key, int variant)
        {
            GameObject holder = await Spawn(key, variant, TemplateRoot());
            if (holder != null) holder.SetActive(false);
            return holder;
        }

        public static Task<GameObject> Template(string key, int variant)
        {
            string id = key + "#" + variant;
            Task<GameObject> task;
            if (!templates.TryGetValue(id, out task))
            {
                task = LoadTemplate(key, variant);
                templates[id] = task;
            }
            return task;
        }

        /// <summary>
        /// A copy of a catalog model placed under parent at a local position and yaw, scaled by heightScale (1 = catalog height).
        /// Returns null if the GLB is missing or the parent was destroyed while the model was loading.
        /// </summary>
        public static async Task<GameObject> Clone(string key, int variant, Transform parent, Vector3 localPosition, float yawDegrees, float heightScale = 1f)
        {
            GameObject template = await Template(key, variant);
            if (template == null || parent == null) return null;
            GameObject copy = UnityEngine.Object.Instantiate(template, parent, false);
            copy.name = key;
            copy.transform.localPosition = localPosition;
            copy.transform.localRotation = Quaternion.Euler(0f, yawDegrees, 0f);
            copy.transform.localScale = Vector3.one * heightScale;
            copy.SetActive(true);
            return copy;
        }

        public static int VariantCount(string key)
        {
            ModelEntry entry = KanoData.Model(key);
            return entry == null || entry.files == null ? 0 : entry.files.Length;
        }

        /// <summary>A GLB that is not in the catalog (for example the neem tree), fitted to a height. Cached like the others.</summary>
        public static async Task<GameObject> ClonePath(string relativePath, float fitHeight, Transform parent, Vector3 localPosition, float yawDegrees, float scale = 1f)
        {
            string id = "path:" + relativePath;
            Task<GameObject> task;
            if (!templates.TryGetValue(id, out task))
            {
                task = LoadPathTemplate(relativePath, fitHeight);
                templates[id] = task;
            }
            GameObject template = await task;
            if (template == null || parent == null) return null;
            GameObject copy = UnityEngine.Object.Instantiate(template, parent, false);
            copy.name = System.IO.Path.GetFileNameWithoutExtension(relativePath);
            copy.transform.localPosition = localPosition;
            copy.transform.localRotation = Quaternion.Euler(0f, yawDegrees, 0f);
            copy.transform.localScale = Vector3.one * scale;
            copy.SetActive(true);
            return copy;
        }

        static async Task<GameObject> LoadPathTemplate(string relativePath, float fitHeight)
        {
            var gltf = new GltfImport();
            bool loaded = await gltf.Load(UriFor(relativePath));
            if (!loaded) { Debug.LogWarning("Kano: could not load " + relativePath); return null; }
            var holder = new GameObject(System.IO.Path.GetFileNameWithoutExtension(relativePath));
            holder.transform.SetParent(TemplateRoot(), false);
            var content = new GameObject("model");
            content.transform.SetParent(holder.transform, false);
            bool placed = await gltf.InstantiateMainSceneAsync(content.transform);
            if (!placed) { UnityEngine.Object.Destroy(holder); return null; }
            Normalise(holder.transform, content.transform, fitHeight);
            holder.SetActive(false);
            return holder;
        }

        static void Normalise(Transform holder, Transform content, float targetHeight)
        {
            Renderer[] renderers = content.GetComponentsInChildren<Renderer>();
            if (renderers.Length == 0) return;

            Bounds b = Combined(renderers);
            if (targetHeight > 0.01f && b.size.y > 0.0001f)
            {
                content.localScale *= targetHeight / b.size.y;
                b = Combined(renderers);
            }
            Vector3 foot = new Vector3(b.center.x, b.min.y, b.center.z);
            content.position -= foot - holder.position;

            // Phone friendly defaults. Shadows are the first thing to cut on a Mali-G52.
            foreach (Renderer r in renderers)
            {
                r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                r.receiveShadows = false;
            }
        }

        static Bounds Combined(Renderer[] renderers)
        {
            Bounds b = renderers[0].bounds;
            for (int i = 1; i < renderers.Length; i++) b.Encapsulate(renderers[i].bounds);
            return b;
        }
    }
}
