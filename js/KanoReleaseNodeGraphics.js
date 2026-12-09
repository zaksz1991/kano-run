/** Geometry that many meshes share through a pool (marked kanoPooled): never freed per mesh. */
function isPooled(geometry) {
  return Boolean(geometry && geometry.userData && geometry.userData.kanoPooled === true);
}

/** Geometry made for one node alone (userData.kanoOwnedGeometry): freeable even under a shared model clone. */
function isOwned(geometry) {
  return Boolean(geometry && geometry.userData && geometry.userData.kanoOwnedGeometry === true);
}

/**
 * Frees the GPU geometry that belongs to a scene node being thrown away for good.
 *
 * Removing a node from the scene does not free its geometry: three.js keeps the
 * uploaded buffers until geometry.dispose() is called. Roadside fuel stops, keke
 * parks and passenger queues that are dropped once they are far behind the keke
 * used to be removed without this, so a long session slowly filled GPU memory.
 *
 * Model-manager clones and renderer-shared parts (userData.sharedGeometry /
 * modelManagerInstance) are skipped, along with everything beneath them,
 * because their buffers still belong to a template or another live object.
 * Geometry marked userData.kanoPooled (a pool shared by many meshes) is skipped too.
 * Geometry marked userData.kanoOwnedGeometry (a merged mesh or decoration made for one node)
 * is freed even when it sits inside a shared model clone.
 * Materials and textures are left alone for the same reason: they are cached
 * and reused, and holding no GPU buffers of their own beyond what is shared.
 *
 * Returns how many geometries were released.
 */
export function releaseNodeGraphics(node) {
  if (!node || typeof node !== 'object') return 0;
  const released = new Set();

  const visit = (object, underShared) => {
    if (!object) return;
    const data = object.userData || {};
    const shared = underShared || data.sharedGeometry === true || data.modelManagerInstance === true;
    const geometry = object.geometry;
    if ((!shared || isOwned(geometry)) && geometry && typeof geometry.dispose === 'function' && !isPooled(geometry) && !released.has(geometry)) {
      released.add(geometry);
      geometry.dispose();
    }
    const children = object.children;
    if (children && children.length) {
      for (const child of [...children]) visit(child, shared);
    }
  };

  visit(node, false);
  return released.size;
}

/** Detach a node from its parent and free its own geometry. */
export function removeAndRelease(node) {
  if (!node) return 0;
  node.parent?.remove?.(node);
  return releaseNodeGraphics(node);
}

/**
 * Geometry that can be freed after these meshes have been baked into a merged
 * mesh and removed. Call BEFORE removing the meshes (the check walks each
 * mesh's parents) and dispose the result afterwards.
 *
 * A mesh under a renderer-shared part or a model-manager clone is skipped: its
 * buffers still belong to a template or to other live copies.
 */
export function ownedGeometriesOf(meshes) {
  const owned = new Set();
  for (const mesh of meshes || []) {
    const geometry = mesh && mesh.geometry;
    if (!geometry || typeof geometry.dispose !== 'function' || isPooled(geometry)) continue;
    let shared = false;
    for (let node = mesh; node; node = node.parent) {
      const data = node.userData || {};
      if (data.sharedGeometry === true || data.modelManagerInstance === true) { shared = true; break; }
    }
    if (!shared || isOwned(geometry)) owned.add(geometry);
  }
  return owned;
}

/** Dispose the geometries returned by ownedGeometriesOf(). */
export function disposeGeometries(geometries) {
  let count = 0;
  for (const geometry of geometries || []) {
    geometry.dispose();
    count += 1;
  }
  return count;
}
