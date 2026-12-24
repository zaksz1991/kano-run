/**
 * The pavement on both sides of the road: a raised strip of paving slabs between the kerb and the sand, with a
 * dark gutter stain along the kerb and a dusty fade at the outer edge. Before this the "pavement" was the road's
 * own tarmac shader running on past the kerb, so it read as more road with a fat white kerb beside it.
 *
 * Two planes, one draw call each, one shared slab texture (the left side mirrors it). The slabs scroll with the
 * road exactly like the road's own grit (renderer.__kanoRoadGritScroll), so they never look stuck to the keke.
 * Passengers wait on it (6.5 m right, 7.0 m left, set in KanoRealKekePassengerPoseUpgrade.js) and pedestrians walk on it.
 */
import * as THREE from 'three';
import { Renderer3D } from './renderer3d.js';

const PATCH = Symbol.for('kano.pavement.v1');

/** Where the pavement sits. `inner` is the kerb line, `top` its height above the road (the kerb stone is 0.23 m). */
export const PAVEMENT = { inner: 5.0, width: 3.0, top: 0.09, length: 250, centreZ: -92, slabsAcross: 5, slabsAlong: 8, slabMetres: 0.6, segments: 100 };

export const pavementCentreX = (side, p = PAVEMENT) => side * (p.inner + p.width / 2);
/** How many texture repeats cover the plane's length. */
export const pavementRepeatY = (p = PAVEMENT) => p.length / (p.slabsAlong * p.slabMetres);
/** Texture offset for a given scroll distance in metres (the same arithmetic the road's own maps use). */
export function pavementOffsetY(scrollMetres, p = PAVEMENT) {
  const r = pavementRepeatY(p);
  const o = (scrollMetres * r / p.length) % 1;
  return o < 0 ? o + 1 : o;
}

function makeTexture() {
  if (typeof document === 'undefined') return null;
  const PX = 32; // pixels per slab
  const w = PAVEMENT.slabsAcross * PX;
  const h = PAVEMENT.slabsAlong * PX;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  let seed = 11;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // Each slab is a slightly different tone of warm concrete, like poured Kano paving.
  for (let r = 0; r < PAVEMENT.slabsAlong; r += 1) {
    for (let c = 0; c < PAVEMENT.slabsAcross; c += 1) {
      const t = (rand() - 0.5) * 16;
      ctx.fillStyle = `rgb(${Math.round(176 + t)},${Math.round(169 + t)},${Math.round(155 + t)})`;
      ctx.fillRect(c * PX, r * PX, PX, PX);
    }
  }
  for (let i = 0; i < 1500; i += 1) {
    const g = rand() < 0.5 ? 'rgba(120,112,98,0.35)' : 'rgba(214,207,192,0.35)';
    ctx.fillStyle = g;
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 1.5, 1 + rand() * 1.5);
  }
  // Joints between slabs.
  ctx.fillStyle = 'rgba(88,82,70,0.8)';
  for (let c = 0; c <= PAVEMENT.slabsAcross; c += 1) ctx.fillRect(Math.min(w - 1.5, c * PX - 0.5), 0, 1.5, h);
  for (let r = 0; r <= PAVEMENT.slabsAlong; r += 1) ctx.fillRect(0, Math.min(h - 1.5, r * PX - 0.5), w, 1.5);
  // A few hairline cracks and oil/dust stains.
  ctx.strokeStyle = 'rgba(70,64,54,0.55)'; ctx.lineWidth = 1;
  for (let i = 0; i < 5; i += 1) {
    let x = rand() * w; let y = rand() * h;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 4; k += 1) { x += (rand() - 0.5) * 10; y += 4 + rand() * 8; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  // Road side (u = 0): a darker gutter stain where water and tyre dust collect.
  const gutter = ctx.createLinearGradient(0, 0, 0.3 * PX * 1.0, 0);
  gutter.addColorStop(0, 'rgba(46,41,34,0.62)'); gutter.addColorStop(1, 'rgba(46,41,34,0)');
  ctx.fillStyle = gutter; ctx.fillRect(0, 0, 0.3 * PX * 1.0, h);
  const wide = ctx.createLinearGradient(0, 0, PX * 1.2, 0);
  wide.addColorStop(0, 'rgba(70,62,50,0.22)'); wide.addColorStop(1, 'rgba(70,62,50,0)');
  ctx.fillStyle = wide; ctx.fillRect(0, 0, PX * 1.2, h);
  // Outer side: windblown red-brown dust drifting over the last half metre.
  const dust = ctx.createLinearGradient(w - PX * 0.9, 0, w, 0);
  dust.addColorStop(0, 'rgba(182,150,104,0)'); dust.addColorStop(1, 'rgba(182,150,104,0.6)');
  ctx.fillStyle = dust; ctx.fillRect(w - PX * 0.9, 0, PX * 0.9, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, pavementRepeatY());
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.userData = { kanoPavement: true };
  return texture;
}

function build(renderer) {
  const map = makeTexture();
  if (!map) return null;
  // One material for both sides (KanoRoadMirror.js would make them share one anyway); the left plane's UVs are
  // flipped instead of its texture, so the dark gutter stain is on the road side of both.
  const material = typeof renderer.material === 'function'
    ? renderer.material(0xffffff, 0.95)
    : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
  material.map = map;
  // The road plane is drawn with a polygon offset of -2 / -2 (renderer3d.js); on a shallow view that pulls it in front
  // of anything only 9 cm above it, so the far pavement vanished under the road's shoulder shading. Beat it.
  material.polygonOffset = true;
  material.polygonOffsetFactor = -6;
  material.polygonOffsetUnits = -6;
  material.needsUpdate = true;
  const meshes = [];
  for (const side of [1, -1]) {
    // Many segments along the road: the curved-world shader bends each VERTEX sideways by k * depth^2, so a plane
    // made of only four vertices over 250 m would shear across the whole carriageway instead of following the bend.
    const geometry = new THREE.PlaneGeometry(PAVEMENT.width, PAVEMENT.length, 1, PAVEMENT.segments);
    if (side < 0) {
      const uv = geometry.attributes.uv;
      for (let i = 0; i < uv.count; i += 1) uv.setX(i, 1 - uv.getX(i));
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = side > 0 ? 'KANO_PAVEMENT_RIGHT' : 'KANO_PAVEMENT_LEFT';
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pavementCentreX(side), PAVEMENT.top, PAVEMENT.centreZ);
    mesh.receiveShadow = true;
    // KanoSignClarity.js enlarges every canvas-textured plane 1.5 m to 8 m wide by 50% (it is meant for sign boards).
    mesh.userData.kanoSignBoosted = true;
    mesh.userData.kanoPavement = true;
    renderer.world.add(mesh);
    meshes.push(mesh);
  }
  return meshes;
}

if (typeof window !== 'undefined' && Renderer3D?.prototype && !Renderer3D.prototype[PATCH]) {
  Object.defineProperty(Renderer3D.prototype, PATCH, { value: true });
  const draw = Renderer3D.prototype.draw;
  if (typeof draw === 'function') {
    Renderer3D.prototype.draw = function drawWithPavement(state, ...rest) {
      try {
        if (this.world && !this.__kanoPavement && (!this.lifeScene || this.lifeScene === 'road')) this.__kanoPavement = build(this);
        const meshes = this.__kanoPavement;
        if (meshes) {
          const scroll = this.__kanoRoadGritScroll || 0;
          for (const mesh of meshes) {
            mesh.material.map.offset.y = pavementOffsetY(scroll);
            // The retired dual carriageway (window.kanoOneWayRoad === false) moves everything left of x = -5.7 sideways
            // and builds its own footpath, which replaces this one.
            if (mesh.name === 'KANO_PAVEMENT_LEFT') mesh.visible = window.kanoOneWayRoad !== false;
          }
        }
      } catch (_) { /* cosmetic */ }
      return draw.call(this, state, ...rest);
    };
  }
}
