/**
 * One draw per glass pane instead of two.
 *
 * three.js draws every transparent, double-sided material twice (back faces, then front faces) and, to do that, flags the
 * material for a shader re-check before each pass. Every keke's window glass is such a material, and so are a few animal and
 * canopy materials: about 13 objects a frame, i.e. 26 draws and ~20 shader-parameter rebuilds per frame for glass nobody can
 * tell apart from single-pass glass. `forceSinglePass` keeps them to one draw with no rebuild. The scene is swept about once a
 * second because new vehicles and passengers are cloned in all the time; each material is only changed once.
 */
const SWEEP_MS = 1000;

export function singlePassTransparentDoubleSided(scene) {
  let changed = 0;
  if (!scene?.traverse) return changed;
  scene.traverse((object) => {
    if (!object?.isMesh || !object.material) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (material && material.transparent === true && material.side === 2 && material.forceSinglePass === false) {
        material.forceSinglePass = true;
        changed += 1;
      }
    }
  });
  return changed;
}

if (typeof window !== 'undefined' && !window.__kanoSinglePassGlass) {
  window.__kanoSinglePassGlass = true;
  setInterval(() => {
    try {
      if (document.hidden) return;
      const renderer = window.kanoRenderer;
      if (renderer?.scene && renderer.ready && !renderer.disposed) singlePassTransparentDoubleSided(renderer.scene);
    } catch (_) { /* optional */ }
  }, SWEEP_MS);
}
