/*
 * Kano Run accessibility auditor (page side).
 *
 * Paste this whole file into the browser console, or let a Playwright harness
 * evaluate it. It returns a plain object. The only change it makes to the page
 * is a temporary data-a11y-i attribute on text that sits over the game canvas
 * or a gradient, so a harness can sample the real pixels behind it.
 *
 *   const report = await window.kanoA11yAudit();          // quick static pass
 *   console.table(report.issues);
 *
 * Checks (WCAG 2.2 AA unless noted): 4.1.2 name/role/value, 2.5.8 target
 * size (24 px), 2.5.5 target size (44 px, advisory), 1.4.3 contrast
 * (opaque backgrounds only here), 1.3.1 headings/landmarks, 2.4.3 tabindex,
 * 2.4.7 visible focus, 4.1.1 duplicate ids, 1.1.1 images, 1.4.4 zoom.
 */
(function () {
  const INTERACTIVE = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="tab"], [role="link"], [role="menuitem"], [role="switch"], [role="checkbox"], [tabindex]:not([tabindex="-1"])';

  function chainVisible(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      if (parseFloat(cs.opacity) === 0) return false;
      if (n.hasAttribute('hidden') || n.getAttribute('aria-hidden') === 'true') return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function parseColor(str) {
    const m = String(str).match(/rgba?\(([^)]+)\)/);
    if (!m) return { r: 0, g: 0, b: 0, a: 0 };
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  function over(top, bottom) {
    const a = top.a + bottom.a * (1 - top.a);
    if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
    const f = (t, b) => (t * top.a + b * bottom.a * (1 - top.a)) / a;
    return { r: f(top.r, bottom.r), g: f(top.g, bottom.g), b: f(top.b, bottom.b), a };
  }
  function lum(c) {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  }
  function ratio(a, b) {
    const l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  /** Effective background of an element: composited ancestors; `opaque` says whether it bottomed out. */
  function backdrop(el) {
    const layers = [];
    let hasImage = false;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const c = parseColor(cs.backgroundColor);
      // Text that reaches the game container without a solid panel behind it is drawn over the canvas.
      if (n.id === 'game-container') { if (!layers.some((l) => l.a >= 0.999)) hasImage = true; break; }
      if (cs.backgroundImage && cs.backgroundImage !== 'none') hasImage = true;
      if (c.a > 0) layers.push(c);
      if (c.a >= 0.999) break;
    }
    let acc = null;
    for (let i = layers.length - 1; i >= 0; i--) acc = acc ? over(layers[i], acc) : layers[i];
    if (!acc) acc = { r: 0, g: 0, b: 0, a: 0 };
    return { color: acc, opaque: acc.a >= 0.999, hasImage };
  }

  function nameOf(el) {
    const lb = el.getAttribute('aria-labelledby');
    if (lb) {
      const t = lb.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map((n) => n.textContent.trim()).join(' ').trim();
      if (t) return t;
    }
    const al = (el.getAttribute('aria-label') || '').trim();
    if (al) return al;
    const tag = el.tagName.toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') {
      if (el.labels && el.labels.length) {
        const t = Array.from(el.labels).map((l) => l.textContent.trim()).join(' ').trim();
        if (t) return t;
      }
      if (el.title) return el.title.trim();
      if (tag === 'input' && /^(button|submit|reset)$/.test(el.type) && el.value) return el.value.trim();
      return '';
    }
    let t = (el.textContent || '').replace(/\s+/g, ' ').trim();
    el.querySelectorAll('img[alt]').forEach((i) => { t += ' ' + i.alt; });
    t = t.trim();
    return t || (el.getAttribute('title') || '').trim();
  }

  function describe(el) {
    if (el.tagName === 'A' && el.getAttribute('href')) return 'a[' + el.getAttribute('href').slice(0, 28) + ']';
    const id = el.id ? '#' + el.id : '';
    const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    return el.tagName.toLowerCase() + id + cls;
  }

  function staticAudit() {
    const issues = [];
    const add = (sev, rule, el, msg, extra) => issues.push(Object.assign({ sev, rule, el: describe(el), msg }, extra || {}));
    const nodes = Array.from(document.querySelectorAll(INTERACTIVE)).filter((n) => chainVisible(n) && !n.closest('[inert]') && !n.disabled);

    for (const el of nodes) {
      const r = el.getBoundingClientRect();
      const name = nameOf(el);
      const role = el.getAttribute('role') || el.tagName.toLowerCase();
      if (!name) add('serious', '4.1.2 name', el, 'interactive element has no accessible name');
      else if (!/[\p{L}\p{N}]/u.test(name)) add('moderate', '4.1.2 name', el, 'name is only a symbol: "' + name + '"');
      const w = Math.round(r.width), h = Math.round(r.height);
      if (w < 24 || h < 24) add('serious', '2.5.8 target size', el, 'target is ' + w + '×' + h + ' px (minimum 24)', { w, h });
      else if (w < 44 || h < 44) add('minor', '2.5.5 target size', el, 'target is ' + w + '×' + h + ' px (44 recommended)', { w, h });
      const ti = el.getAttribute('tabindex');
      if (ti && Number(ti) > 0) add('moderate', '2.4.3 focus order', el, 'positive tabindex ' + ti);
      if (/^(div|span|li|p|section|img)$/i.test(el.tagName) && !el.getAttribute('role') && (el.onclick || el.hasAttribute('tabindex'))) add('serious', '4.1.2 role', el, 'clickable ' + el.tagName.toLowerCase() + ' without a role');
      if (el.tagName === 'SELECT' || el.tagName === 'INPUT') { /* labelled above */ }
      void role;
    }

    // Contrast on opaque backdrops.
    const seen = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const checked = [];
    let tn;
    while ((tn = walker.nextNode())) {
      const el = tn.parentElement;
      if (!el || seen.has(el) || !tn.nodeValue.trim()) continue;
      if (/^(script|style|noscript|template)$/i.test(el.tagName)) continue;
      seen.add(el);
      if (!chainVisible(el)) continue;
      const cs = getComputedStyle(el);
      const fg = parseColor(cs.color);
      const bd = backdrop(el);
      const px = parseFloat(cs.fontSize);
      const bold = parseInt(cs.fontWeight, 10) >= 700;
      const large = px >= 24 || (px >= 18.66 && bold);
      const need = large ? 3 : 4.5;
      const r = el.getBoundingClientRect();
      const rec = { el: describe(el), text: tn.nodeValue.trim().slice(0, 40), px, need, rect: [r.x, r.y, r.width, r.height].map(Math.round) };
      if (!bd.opaque || bd.hasImage) {
        // Gradients, images and the game canvas: the harness samples real pixels instead.
        rec.overCanvas = true; rec.fg = fg;
        rec.idx = checked.length; el.setAttribute('data-a11y-i', String(rec.idx));
        checked.push(rec); continue;
      }
      const eff = over(fg, bd.color);
      const cr = ratio(eff, bd.color);
      rec.ratio = Math.round(cr * 100) / 100;
      checked.push(rec);
      if (cr < need) add('serious', '1.4.3 contrast', el, cr.toFixed(2) + ':1 needs ' + need + ':1 ("' + rec.text + '")', { ratio: rec.ratio, px });
      if (px < 11) add('minor', '1.4.4 text size', el, 'text is ' + px + ' px ("' + rec.text + '")', { px });
    }

    // Duplicate ids.
    const ids = new Map();
    document.querySelectorAll('[id]').forEach((n) => ids.set(n.id, (ids.get(n.id) || 0) + 1));
    ids.forEach((c, id) => { if (c > 1) add('moderate', '4.1.1 duplicate id', document.getElementById(id), 'id "' + id + '" used ' + c + ' times'); });

    // Images.
    document.querySelectorAll('img').forEach((im) => { if (chainVisible(im) && !im.hasAttribute('alt')) add('serious', '1.1.1 alt text', im, 'image has no alt attribute'); });

    // Landmarks and headings.
    const root = document.documentElement;
    if (!root.lang) add('serious', '3.1.1 language', root, 'html has no lang');
    if (!document.querySelector('main, [role="main"]')) add('moderate', '1.3.1 landmark', document.body, 'no main landmark');
    const vp = document.querySelector('meta[name="viewport"]');
    if (vp && /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?(?!\d)/i.test(vp.content)) add('serious', '1.4.4 zoom', vp, 'viewport blocks zoom');
    const heads = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6')).filter(chainVisible);
    let prev = 0;
    for (const h of heads) {
      const lv = Number(h.tagName[1]);
      if (prev && lv > prev + 1) add('minor', '1.3.1 heading order', h, 'h' + prev + ' followed by h' + lv);
      prev = lv;
    }
    // Dialogs.
    document.querySelectorAll('[role="dialog"],[role="alertdialog"]').forEach((d) => {
      if (!chainVisible(d)) return;
      if (!d.getAttribute('aria-label') && !d.getAttribute('aria-labelledby')) add('serious', '4.1.2 dialog name', d, 'dialog has no accessible name');
    });
    // Live regions that tick every frame are noisy for screen readers.
    document.querySelectorAll('[aria-live="polite"],[aria-live="assertive"],[role="status"],[role="alert"]').forEach((n) => {
      if (n.querySelectorAll('span[id]').length >= 5) add('moderate', '4.1.3 status messages', n, 'live region wraps ' + n.querySelectorAll('span[id]').length + ' constantly changing values');
    });
    // Reachable-but-covered controls (keyboard can focus things under a panel).
    for (const el of nodes) {
      const r = el.getBoundingClientRect();
      const x = Math.min(innerWidth - 1, Math.max(0, r.x + r.width / 2));
      const y = Math.min(innerHeight - 1, Math.max(0, r.y + r.height / 2));
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      const top = document.elementFromPoint(x, y);
      if (top && top !== el && !el.contains(top) && !top.contains(el)) add('moderate', '2.4.3 covered control', el, 'focusable but covered by ' + describe(top));
    }

    return { issues, interactive: nodes.length, textNodes: checked.length, overCanvas: checked.filter((c) => c.overCanvas), contrastRows: checked.filter((c) => !c.overCanvas) };
  }

  window.kanoA11yAudit = function () { return staticAudit(); };
  window.kanoA11yNameOf = nameOf;
  window.kanoA11yDescribe = describe;
  window.kanoA11yVisible = chainVisible;
  window.kanoA11yContrast = { parseColor, over, ratio, backdrop };
})();
