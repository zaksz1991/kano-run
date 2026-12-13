/**
 * Dynamic page metadata for the one-page game.
 *
 * Search engines and share bots (WhatsApp, Facebook, X) read the static tags in index.html. Those are
 * generated from scripts/seo.config.json by scripts/generate-seo.mjs and never change at run time.
 * This module only keeps the live tab's title and description in step with the screen the player is on,
 * so a bookmark or the browser's history shows "Missions · Kano Run" instead of the same title everywhere.
 *
 * It never touches the canonical link or og:url: the game is a single address.
 */

export const SEO_VIEWS = Object.freeze({
  play: null, // the home screen keeps the generated title and description
  career: {
    title: 'My Life, garage and career',
    description: 'Manage your keke driver’s money, garage paints and career in Kano Run, the Adaidaita Sahu driving game.',
  },
  more: {
    title: 'Challenges',
    description: 'Take on Kano Run challenges and compete for the top scores in this Kano driving game.',
  },
  missions: {
    title: 'Missions',
    description: 'Finish Kano Run mission levels to unlock new keke paints and drivers.',
  },
  driving: {
    title: 'Driving in Kano',
    description: 'Driving an Adaidaita Sahu through Kano: pick up passengers, earn fares in naira and keep the keke fuelled.',
  },
});

const FIELDS = [
  ['title', null],
  ['description', 'meta[name="description"]'],
  ['ogTitle', 'meta[property="og:title"]'],
  ['ogDescription', 'meta[property="og:description"]'],
  ['twitterTitle', 'meta[name="twitter:title"]'],
  ['twitterDescription', 'meta[name="twitter:description"]'],
];

export function viewMeta(view, base) {
  const entry = SEO_VIEWS[view];
  if (!entry) return { ...base };
  const site = base.siteName || 'Kano Run';
  const title = `${entry.title} · ${site}`;
  return {
    ...base,
    title,
    description: entry.description,
    ogTitle: title,
    ogDescription: entry.description,
    twitterTitle: title,
    twitterDescription: entry.description,
  };
}

export function createSeoMeta(doc) {
  const read = (selector) => doc.querySelector(selector)?.getAttribute('content') || '';
  const base = {
    siteName: read('meta[property="og:site_name"]') || 'Kano Run',
    title: doc.title,
    description: read('meta[name="description"]'),
    ogTitle: read('meta[property="og:title"]'),
    ogDescription: read('meta[property="og:description"]'),
    twitterTitle: read('meta[name="twitter:title"]'),
    twitterDescription: read('meta[name="twitter:description"]'),
  };
  let current = 'play';

  function apply(view) {
    const key = Object.prototype.hasOwnProperty.call(SEO_VIEWS, view) ? view : 'play';
    if (key === current) return current;
    current = key;
    const next = viewMeta(key, base);
    for (const [field, selector] of FIELDS) {
      const value = next[field];
      if (!value) continue;
      if (!selector) { if (doc.title !== value) doc.title = value; continue; }
      const el = doc.querySelector(selector);
      if (el && el.getAttribute('content') !== value) el.setAttribute('content', value);
    }
    return current;
  }

  return { apply, base, get view() { return current; } };
}

function currentView(doc) {
  const screen = doc.getElementById('start-screen');
  if (!screen) return 'play';
  if (screen.classList.contains('hidden')) return 'driving';
  return screen.dataset.kpage || 'play';
}

if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  const seo = createSeoMeta(document);
  window.KanoSeo = Object.freeze({ apply: seo.apply, get view() { return seo.view; } });
  const screen = document.getElementById('start-screen');
  if (screen) {
    const sync = () => seo.apply(currentView(document));
    new MutationObserver(sync).observe(screen, { attributes: true, attributeFilter: ['class', 'data-kpage'] });
    sync();
  }
}
