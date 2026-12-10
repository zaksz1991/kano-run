// Phone tier versus high tier, the same two settings the web game uses (spacing, fog, particle counts).
// Phones are the default. Only desktop, editor and 6 GB+ devices get the high tier.
using UnityEngine;

namespace Kano
{
    public static class KanoTier
    {
        public static bool High
        {
            get
            {
                if (forced >= 0) return forced == 1;
                if (!Application.isMobilePlatform) return true;
                return SystemInfo.systemMemorySize >= 6000;
            }
        }

        // Every distinct GLB variant stays in memory once loaded, so the world only draws from the first few of each model.
        public static int VariantCap { get { return High ? 5 : 3; } }

        public static int Variants(string key)
        {
            return Mathf.Clamp(KanoModelLoader.VariantCount(key), 1, VariantCap);
        }

        static int forced = -1;
        public static void Force(bool high) { forced = high ? 1 : 0; }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics() { forced = -1; }
    }
}
