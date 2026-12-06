// Loads one of Hassan's own GLB models at runtime with glTFast and normalises it the way js/ModelManager.js does:
// scaled so its height equals the catalog target, feet on the ground, centred on x and z.
// Package: com.unity.cloud.gltfast (Window > Package Manager > + > Add package by name).
using System;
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
