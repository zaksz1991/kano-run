// Plain coloured materials made from the project's default material, so no Shader.Find is needed.
// (Shader.Find can fail in a phone build because the shader was stripped; copying the default material cannot.)
using UnityEngine;

namespace Kano
{
    public static class KanoMaterials
    {
        static Material baseMaterial;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics() { baseMaterial = null; }

        public static Material Make(Color color, float smoothness = 0f)
        {
            if (baseMaterial == null)
            {
                GameObject probe = GameObject.CreatePrimitive(PrimitiveType.Cube);
                baseMaterial = probe.GetComponent<Renderer>().sharedMaterial;
                Object.Destroy(probe);
            }
            var material = new Material(baseMaterial);
            material.color = color;
            if (material.HasProperty("_Smoothness")) material.SetFloat("_Smoothness", smoothness);
            if (material.HasProperty("_Glossiness")) material.SetFloat("_Glossiness", smoothness);
            return material;
        }
    }

    public static class KanoMeshes
    {
        // A flat disc of radius 0.5 facing up (clockwise seen from above), for puddles, mud and pothole patches.
        public static Mesh Disc(int segments)
        {
            var vertices = new Vector3[segments + 1];
            var triangles = new int[segments * 3];
            for (int i = 0; i < segments; i++)
            {
                float a = i / (float)segments * Mathf.PI * 2f;
                vertices[i + 1] = new Vector3(Mathf.Cos(a) * 0.5f, 0f, Mathf.Sin(a) * 0.5f);
            }
            for (int i = 0; i < segments; i++)
            {
                triangles[i * 3] = 0;
                triangles[i * 3 + 1] = ((i + 1) % segments) + 1;
                triangles[i * 3 + 2] = i + 1;
            }
            var mesh = new Mesh { name = "KanoDisc" };
            mesh.vertices = vertices;
            mesh.triangles = triangles;
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }
    }
}
