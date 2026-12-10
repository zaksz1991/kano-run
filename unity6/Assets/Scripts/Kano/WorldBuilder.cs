// Endless Kano road, built in chunks along +Z, with the project's own GLBs for buildings, neem trees,
// roadside props and street lights. Placement follows js/renderer3d.js (spacings, sides, heights, offsets);
// the numbers come from StreamingAssets/Kano/world.json.
//
// Unity looks down +Z where the web game looks down -Z, so every "ahead" distance is positive Z here and x is unchanged
// (right of the driver is +X in both).
//
// The road is a procedural mesh with six flat-coloured submeshes (asphalt, shoulders, kerbs, dashes, dividers, ground).
// Buildings and trees are GLB copies of one cached template each, so a chunk costs a few Instantiate calls, not file reads.
using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;

namespace Kano
{
    public class WorldBuilder : MonoBehaviour
    {
        public Transform target;                    // the keke
        public bool highTier;

        public Material Asphalt { get; private set; }

        WorldDef world;
        RoadDef road;
        float chunkLength;
        int ahead, behind;
        readonly Dictionary<int, GameObject> chunks = new Dictionary<int, GameObject>();
        readonly List<int> stale = new List<int>();
        Material[] roadMaterials;

        struct Slot
        {
            public string key;          // catalog key, or null when path is used
            public string path;         // GLB path relative to StreamingAssets/Models
            public int variant;
            public Vector3 position;
            public float yaw;
            public float scale;         // height multiplier (catalog models) or plain scale (path models)
            public float fitHeight;
        }

        public void Begin(Transform follow, bool high)
        {
            target = follow;
            highTier = high;
            world = KanoData.World;
            road = world.road;
            chunkLength = Mathf.Max(40f, world.chunkLength);
            ahead = Mathf.Max(1, world.chunksAhead);
            behind = Mathf.Max(0, world.chunksBehind);

            Asphalt = KanoMaterials.Make(Hex.Parse(road.asphaltColor), 0.05f);
            roadMaterials = new[]
            {
                Asphalt,
                KanoMaterials.Make(Hex.Parse(road.shoulderColor)),
                KanoMaterials.Make(Hex.Parse(road.kerbColor)),
                KanoMaterials.Make(Hex.Parse(road.dashColor)),
                KanoMaterials.Make(Hex.Parse(road.dividerColor)),
                KanoMaterials.Make(Hex.Parse(road.groundColor)),
            };
            enabled = true;
        }

        void Update()
        {
            if (target == null || world == null) return;
            int current = Mathf.FloorToInt(target.position.z / chunkLength);
            for (int i = current - behind; i <= current + ahead; i++)
                if (!chunks.ContainsKey(i)) BuildChunk(i);

            stale.Clear();
            foreach (var pair in chunks)
                if (pair.Key < current - behind - 1 || pair.Key > current + ahead + 1) stale.Add(pair.Key);
            for (int i = 0; i < stale.Count; i++)
            {
                MeshFilter filter = chunks[stale[i]].GetComponentInChildren<MeshFilter>();
                if (filter != null && filter.sharedMesh != null) Destroy(filter.sharedMesh);   // chunk meshes are ours to free
                Destroy(chunks[stale[i]]);
                chunks.Remove(stale[i]);
            }
        }

        // ---------------------------------------------------------------------------------------------- chunks

        void BuildChunk(int index)
        {
            var root = new GameObject("Chunk " + index);
            root.transform.SetParent(transform, false);
            chunks[index] = root;

            float z0 = index * chunkLength;
            float z1 = z0 + chunkLength;

            var roadObject = new GameObject("Road");
            roadObject.transform.SetParent(root.transform, false);
            roadObject.AddComponent<MeshFilter>().sharedMesh = BuildRoadMesh(z0, z1);
            var renderer = roadObject.AddComponent<MeshRenderer>();
            renderer.sharedMaterials = roadMaterials;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;

            Populate(root, CollectSlots(z0, z1));
        }

        Mesh BuildRoadMesh(float z0, float z1)
        {
            var b = new MeshBuilder(6);
            const int Asph = 0, Shoulder = 1, Kerb = 2, Dash = 3, Divider = 4, Ground = 5;
            float half = road.width * 0.5f;
            float shoulderHalf = road.shoulderWidth * 0.5f;

            b.Flat(Ground, -140f, 140f, z0, z1, -0.03f);
            b.Flat(Asph, -half, half, z0, z1, 0f);
            b.Flat(Shoulder, half, road.shoulderX + shoulderHalf, z0, z1, 0.008f);
            b.Flat(Shoulder, -(road.shoulderX + shoulderHalf), -half, z0, z1, 0.008f);

            // Everything periodic is indexed from world z = 0, so chunk seams line up.
            for (int k = Mathf.CeilToInt(z0 / road.kerbStep); k * road.kerbStep < z1; k++)
            {
                float z = k * road.kerbStep;
                b.Box(Kerb, road.kerbX, road.kerbHeight * 0.5f, z, 0.26f, road.kerbHeight, road.kerbLength);
                b.Box(Kerb, -road.kerbX, road.kerbHeight * 0.5f, z, 0.26f, road.kerbHeight, road.kerbLength);
            }
            for (int k = Mathf.CeilToInt(z0 / road.dashStep); k * road.dashStep < z1; k++)
            {
                float z = k * road.dashStep;
                float h = road.dashLength * 0.5f;
                float w = road.dashWidth * 0.5f;
                b.Flat(Dash, road.dashX - w, road.dashX + w, z - h, z + h, 0.014f);
                b.Flat(Dash, -road.dashX - w, -road.dashX + w, z - h, z + h, 0.014f);
            }
            for (int k = Mathf.CeilToInt(z0 / road.dividerPitch); k * road.dividerPitch < z1; k++)
            {
                float z = k * road.dividerPitch;
                b.Box(Divider, road.dividerX, 0.14f, z, 0.18f, 0.28f, 1.1f);
                b.Box(Divider, -road.dividerX, 0.14f, z, 0.18f, 0.28f, 1.1f);
            }
            return b.ToMesh();
        }

        // ---------------------------------------------------------------------------------------------- slots

        static int Mod(int a, int n) { return ((a % n) + n) % n; }

        List<Slot> CollectSlots(float z0, float z1)
        {
            var slots = new List<Slot>();

            // Buildings: alternate sides, set back 9 to 14.6 m, front toward the road.
            BuildingsDef bd = world.buildings;
            float spacing = highTier ? bd.spacingHigh : bd.spacingPhone;
            for (int k = Mathf.CeilToInt((z0 - bd.firstZ) / spacing); bd.firstZ + k * spacing < z1; k++)
            {
                float z = bd.firstZ + k * spacing;
                int side = (k & 1) == 0 ? -1 : 1;
                string key = bd.keys[Mod(k, bd.keys.Length)];
                ModelEntry entry = KanoData.Model(key);
                if (entry == null || entry.target <= 0.01f) continue;
                float height = bd.heightBase + Mod(k, 4) * bd.heightStep;
                int count = KanoTier.Variants(key);
                slots.Add(new Slot
                {
                    key = key,
                    variant = Mod(k / bd.keys.Length, count),
                    position = new Vector3(side * (bd.xBase + Mod(k, 3) * bd.xStep), 0f, z),
                    yaw = side < 0 ? 90f : -90f,
                    scale = height / entry.target,
                });
            }

            // Neem trees: both sides, staggered 0.65 m, three sizes.
            TreesDef td = world.trees;
            float treeSpacing = highTier ? td.spacingHigh : td.spacingPhone;
            for (int j = Mathf.CeilToInt((z0 - td.firstZ) / treeSpacing); td.firstZ + j * treeSpacing < z1; j++)
            {
                float z = td.firstZ + j * treeSpacing;
                for (int s = 0; s < 2; s++)
                {
                    int side = s == 0 ? -1 : 1;
                    slots.Add(new Slot
                    {
                        path = td.file,
                        fitHeight = td.fitHeight,
                        position = new Vector3(side * (td.xBase + Mod(j, 2) * td.xAlt), 0f, z),
                        yaw = Mod(j * 53 + s * 97, 360),
                        scale = td.scaleBase + Mod(j, 3) * td.scaleStep,
                    });
                }
            }

            // Roadside props: stall, bench, bus stop, traffic light, stop sign, alternating sides.
            PropsDef pd = world.props;
            float propSpacing = highTier ? pd.spacingHigh : pd.spacingPhone;
            // Two props share each z (one per side), so the index runs over pairs.
            for (int pair = Mathf.CeilToInt((z0 - pd.firstZ) / propSpacing); pd.firstZ + pair * propSpacing < z1; pair++)
            {
                float z = pd.firstZ + pair * propSpacing;
                for (int s = 0; s < 2; s++)
                {
                    int index = pair * 2 + s;
                    int side = s == 0 ? -1 : 1;
                    string type = pd.types[Mod(index, pd.types.Length)];
                    string key = type;
                    float targetHeight;
                    bool stall = type == "marketStall";
                    if (stall)
                    {
                        key = pd.stallKeys[Mod(index * 3 + (side > 0 ? 1 : 0), pd.stallKeys.Length)];
                        targetHeight = key.Contains("Meat") ? 1.9f : 2.2f;
                    }
                    else targetHeight = type == "bench" ? 0.72f : type == "busStop" ? 3f : type == "trafficLight" ? 3.8f : 2.1f;

                    ModelEntry entry = KanoData.Model(key);
                    if (entry == null || entry.target <= 0.01f) continue;
                    float x = side * (stall || type == "busStop" ? pd.xStallAndStop : pd.xOther);
                    // Stalls face the road; everything else faces the oncoming driver, turned a few degrees toward the road.
                    float yaw = stall
                        ? (side < 0 ? 90f - pd.yawDegrees : -90f + pd.yawDegrees)
                        : 180f + (side < 0 ? -pd.yawDegrees : pd.yawDegrees);
                    slots.Add(new Slot
                    {
                        key = key,
                        variant = 0,
                        position = new Vector3(x, 0f, z),
                        yaw = yaw,
                        scale = targetHeight / entry.target,
                    });
                }
            }

            // Street lights: both sides, equal spacing.
            StreetLightsDef ld = world.streetLights;
            int perSide = Mathf.Max(1, highTier ? ld.perSideHigh : ld.perSidePhone);
            float lightSpacing = ld.loopLength / perSide;
            ModelEntry lamp = KanoData.Model(ld.key);
            if (lamp != null && lamp.target > 0.01f)
            {
                for (int j = Mathf.CeilToInt((z0 - ld.firstZ) / lightSpacing); ld.firstZ + j * lightSpacing < z1; j++)
                {
                    float z = ld.firstZ + j * lightSpacing;
                    for (int s = 0; s < 2; s++)
                    {
                        int side = s == 0 ? -1 : 1;
                        slots.Add(new Slot
                        {
                            key = ld.key,
                            variant = Mod(j, KanoTier.Variants(ld.key)),
                            position = new Vector3(side * ld.x, 0f, z),
                            yaw = side < 0 ? 90f : -90f,   // the arm reaches over the road
                            scale = ld.height / lamp.target,
                        });
                    }
                }
            }

            slots.Sort((a, b) => a.position.z.CompareTo(b.position.z));
            return slots;
        }

        async void Populate(GameObject root, List<Slot> slots)
        {
            try
            {
                int placed = 0;
                for (int i = 0; i < slots.Count; i++)
                {
                    if (root == null) return;
                    Slot s = slots[i];
                    if (s.key != null) await KanoModelLoader.Clone(s.key, s.variant, root.transform, s.position, s.yaw, s.scale);
                    else await KanoModelLoader.ClonePath(s.path, s.fitHeight, root.transform, s.position, s.yaw, s.scale);
                    // A few copies per frame keeps the frame time flat when a chunk appears.
                    if (++placed % 3 == 0) await Task.Yield();
                }
            }
            catch (Exception e)
            {
                Debug.LogWarning("Kano: world chunk failed: " + e.Message);
            }
        }

        // ---------------------------------------------------------------------------------------------- mesh helper

        // Builds flat quads and open-bottom boxes into several submeshes. Faces wind clockwise as seen from outside (Unity's front face).
        class MeshBuilder
        {
            readonly List<Vector3> vertices = new List<Vector3>();
            readonly List<int>[] triangles;

            public MeshBuilder(int submeshes)
            {
                triangles = new List<int>[submeshes];
                for (int i = 0; i < submeshes; i++) triangles[i] = new List<int>();
            }

            void Quad(int sub, Vector3 a, Vector3 b, Vector3 c, Vector3 d)
            {
                int i = vertices.Count;
                vertices.Add(a); vertices.Add(b); vertices.Add(c); vertices.Add(d);
                List<int> t = triangles[sub];
                t.Add(i); t.Add(i + 1); t.Add(i + 2);
                t.Add(i); t.Add(i + 2); t.Add(i + 3);
            }

            public void Flat(int sub, float x0, float x1, float z0, float z1, float y)
            {
                Quad(sub, new Vector3(x0, y, z0), new Vector3(x0, y, z1), new Vector3(x1, y, z1), new Vector3(x1, y, z0));
            }

            public void Box(int sub, float cx, float cy, float cz, float sx, float sy, float sz)
            {
                float x0 = cx - sx * 0.5f, x1 = cx + sx * 0.5f;
                float y0 = cy - sy * 0.5f, y1 = cy + sy * 0.5f;
                float z0 = cz - sz * 0.5f, z1 = cz + sz * 0.5f;
                Quad(sub, new Vector3(x0, y1, z0), new Vector3(x0, y1, z1), new Vector3(x1, y1, z1), new Vector3(x1, y1, z0)); // top
                Quad(sub, new Vector3(x1, y0, z0), new Vector3(x1, y1, z0), new Vector3(x1, y1, z1), new Vector3(x1, y0, z1)); // +x
                Quad(sub, new Vector3(x0, y0, z1), new Vector3(x0, y1, z1), new Vector3(x0, y1, z0), new Vector3(x0, y0, z0)); // -x
                Quad(sub, new Vector3(x1, y0, z1), new Vector3(x1, y1, z1), new Vector3(x0, y1, z1), new Vector3(x0, y0, z1)); // +z
                Quad(sub, new Vector3(x0, y0, z0), new Vector3(x0, y1, z0), new Vector3(x1, y1, z0), new Vector3(x1, y0, z0)); // -z
            }

            public Mesh ToMesh()
            {
                var mesh = new Mesh { name = "KanoRoadChunk" };
                mesh.SetVertices(vertices);
                mesh.subMeshCount = triangles.Length;
                for (int i = 0; i < triangles.Length; i++) mesh.SetTriangles(triangles[i], i);
                mesh.RecalculateNormals();
                mesh.RecalculateBounds();
                return mesh;
            }
        }
    }
}
