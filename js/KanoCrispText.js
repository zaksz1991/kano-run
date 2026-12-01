/**
 * Roadside signs and labels are painted on canvases. At a shallow angle (the camera looks down the road) they smeared because the
 * textures used little anisotropic filtering. This pass raises it for every canvas texture in the scene, once per new texture.
 */
const seen = new WeakSet();

function pass() {
  const R = window.kanoRenderer;
  const scene = R?.scene;
  if (!scene) return;
  const max = Math.min(8, R.renderer?.capabilities?.getMaxAnisotropy?.() || 4);
  scene.traverse((o) => {
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      const t = m?.map;
      if (!t || seen.has(t)) continue;
      seen.add(t);
      if (!t.isCanvasTexture) { if ((t.anisotropy || 1) < 4) { t.anisotropy = Math.min(4, max); t.needsUpdate = true; } continue; }
      t.anisotropy = Math.max(t.anisotropy || 1, max);
      t.minFilter = 1008; // LinearMipmapLinearFilter
      t.generateMipmaps = true;
      t.needsUpdate = true;
    }
  });
}

if (typeof window !== 'undefined') setInterval(() => { try { pass(); } catch { /* cosmetic */ } }, 2500);
