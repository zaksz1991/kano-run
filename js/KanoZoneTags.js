/**
 * Crisp on-screen tags for pick-up, drop-off and fuel points.
 * The 3D roadside boards are small and soften on phones that render at a reduced resolution, so each stop
 * also gets a sharp HTML tag that follows it down the road: what it is, where, and how far.
 */
import * as THREE from 'three';

const KEY = Symbol.for('kano.life.zoneTags.v1');
if (!window[KEY]) {
  window[KEY] = true;
  const layer = document.createElement('div');
  layer.id = 'kano-zone-tags';
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:25;overflow:hidden';
  const style = document.createElement('style');
  style.textContent = '.kzt{position:absolute;left:0;top:0;transform-origin:50% 100%;padding:5px 9px 6px;border-radius:10px;background:rgba(10,13,18,.92);'
    + 'font:800 12px/1.25 Arial,sans-serif;color:#f4efe3;max-width:230px;border:2px solid var(--c);box-shadow:0 4px 14px #0009;will-change:transform}'
    + '.kzt{padding:5px 11px 6px!important;max-width:190px!important;font-size:13px!important}.kzt span{display:none!important}.kzt b{display:block;font:900 14px Arial;letter-spacing:.06em;color:var(--c);white-space:nowrap}'
    + '.kzt span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.kzt u{text-decoration:none}.kzt i{font-style:normal;opacity:.7;margin-left:6px;font-weight:700}'
    + '.kzt:after{content:"";position:absolute;left:50%;bottom:-8px;margin-left:-6px;border:6px solid transparent;border-top-color:var(--c);border-bottom:0}';
  document.head.append(style);
  document.body.append(layer);

  const KINDS = {
    pickup: { k: 'pickup', c: '#2fe08d', head: 'PICK UP' },
    drop: { k: 'drop', c: '#ff9a3c', head: 'DROP OFF' },
    fuel: { k: 'fuel', c: '#4aa8ff', head: 'FUEL' },
  };
  const pool = [];
  const v = new THREE.Vector3();
  let last = 0;

  const chip = (i) => {
    if (!pool[i]) { const e = document.createElement('div'); e.className = 'kzt'; e.innerHTML = '<b></b><span><u></u></span>'; layer.append(e); pool[i] = e; }
    return pool[i];
  };
  const hideFrom = (n) => { for (let i = n; i < pool.length; i++) if (pool[i].style.display !== 'none') pool[i].style.display = 'none'; };
  // Reading the canvas size forces the phone to lay the page out again, so do it twice a second at most.
  let rectAt = 0; let rectCache = null;
  const canvasRect = (R) => {
    const now = performance.now();
    if (!rectCache || now - rectAt > 500) { rectCache = (R.renderer?.domElement || document.body).getBoundingClientRect(); rectAt = now; }
    return rectCache;
  };

  function tick(now) {
    requestAnimationFrame(tick);
    if (now - last < 50) return;
    last = now;
    try {
      const game = window.kanoGame; const R = window.kanoRenderer;
      if (!game || !R || game.state !== 'PLAY' || window.kanoBoardingCamera?.w > 0.02 || !R.camera || !R.zoneActors) { hideFrom(0); return; }
      const rect = canvasRect(R);
      const list = [];
      for (const z of game.s.zones || []) {
        const kind = KINDS[z.type];
        const depth = Number(z.depth);
        if (!kind || !(depth > 0.02 && depth < 0.95)) continue;
        const actor = R.zoneActors.get(z.id);
        if (!actor || actor.visible === false) continue;
        list.push({ z, kind, depth, actor });
      }
      list.sort((a, b) => a.depth - b.depth);
      let n = 0;
      const used = [];
      for (const it of list) {
        if (n >= 2) break;
        it.actor.getWorldPosition(v); v.y += 3.2; v.x += v.x > 0 ? 2.7 : -2.1; // over the shoulder deck, not the road
        // The road bends and rises in the picture (KanoCurvedWorld), so project the way it is drawn, or the label drifts off its stop.
        if (typeof window.kanoCurvedWorld?.project === 'function') window.kanoCurvedWorld.project(v, R.camera); else v.project(R.camera);
        if (v.z > 1 || v.z < -1) continue;
        const x = rect.left + (v.x * 0.5 + 0.5) * rect.width;
        const y0 = rect.top + (-v.y * 0.5 + 0.5) * rect.height;
        const y = Math.max(304, y0);
        if (y > rect.height - 190) continue;
        const cx = Math.max(120, Math.min(rect.width - 120, x));
        if (used.some((u) => Math.abs(u.x - cx) < 215 && Math.abs(u.y - y) < 56)) continue;
        used.push({ x: cx, y });
        const e = chip(n++);
        const full = String(it.z.label || '').replace(/^(PICK UP|DROP OFF|DROP-OFF|FUEL STATION)\s*[·:-]\s*/i, '');
        // Only touch the text when it changed: rewriting identical text makes the phone re-style the page every tick.
        if (e.kztColor !== it.kind.c) { e.kztColor = it.kind.c; e.style.setProperty('--c', it.kind.c); e.dataset.kind = it.kind.k; } // data-kind lets colour-blind mode restyle the tag
        const head = `${it.kind.head} ${Math.round(it.depth * 88)} m`;
        if (e.kztHead !== head) { e.kztHead = head; e.firstChild.textContent = head; }
        if (e.kztFull !== full) { e.kztFull = full; e.querySelector('u').textContent = full; }
        const s = Math.max(0.9, Math.min(1.12, 1.3 - it.depth * 0.5)); // was 0.6-0.85, which put the lettering near 6-8 px on a phone
        if (e.style.display !== 'block') e.style.display = 'block';
        e.style.transform = `translate(${Math.round(cx)}px,${Math.round(y)}px) translate(-50%,-100%) scale(${s.toFixed(2)})`;
      }
      hideFrom(n);
    } catch { hideFrom(0); }
  }
  requestAnimationFrame(tick);
}
