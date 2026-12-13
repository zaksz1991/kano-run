import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeoMeta, viewMeta, SEO_VIEWS } from '../js/KanoSeoMeta.js';

function fakeDocument() {
  const tags = {
    'meta[name="description"]': 'Base description for the home screen.',
    'meta[property="og:title"]': 'Base share title',
    'meta[property="og:description"]': 'Base share description.',
    'meta[property="og:site_name"]': 'Kano Run',
    'meta[property="og:url"]': 'https://kano-run.vercel.app/',
    'meta[name="twitter:title"]': 'Base share title',
    'meta[name="twitter:description"]': 'Base share description.',
  };
  const links = { 'link[rel="canonical"]': 'https://kano-run.vercel.app/' };
  const element = (store, key, attr) => ({
    getAttribute: (name) => (name === attr ? store[key] : null),
    setAttribute: (name, value) => { if (name === attr) store[key] = value; },
  });
  return {
    tags, links,
    title: 'Kano Run — Adaidaita Sahu Game & Keke Simulator in Kano',
    querySelector(selector) {
      if (selector in tags) return element(tags, selector, 'content');
      if (selector in links) return element(links, selector, 'href');
      return null;
    },
  };
}

test('a screen change updates the tab title, description and share tags', () => {
  const doc = fakeDocument();
  const seo = createSeoMeta(doc);
  seo.apply('missions');
  assert.equal(doc.title, 'Missions · Kano Run');
  assert.equal(doc.tags['meta[name="description"]'], SEO_VIEWS.missions.description);
  assert.equal(doc.tags['meta[property="og:title"]'], 'Missions · Kano Run');
  assert.equal(doc.tags['meta[name="twitter:title"]'], 'Missions · Kano Run');
  assert.equal(seo.view, 'missions');
});

test('going back to the home screen restores the generated tags exactly', () => {
  const doc = fakeDocument();
  const before = { title: doc.title, tags: { ...doc.tags } };
  const seo = createSeoMeta(doc);
  seo.apply('driving');
  assert.equal(doc.title, 'Driving in Kano · Kano Run');
  seo.apply('play');
  assert.equal(doc.title, before.title);
  assert.deepEqual(doc.tags, before.tags);
});

test('canonical and og:url never change, whatever the view', () => {
  const doc = fakeDocument();
  const seo = createSeoMeta(doc);
  for (const view of Object.keys(SEO_VIEWS)) seo.apply(view);
  assert.equal(doc.links['link[rel="canonical"]'], 'https://kano-run.vercel.app/');
  assert.equal(doc.tags['meta[property="og:url"]'], 'https://kano-run.vercel.app/');
});

test('an unknown view falls back to the home metadata instead of throwing', () => {
  const doc = fakeDocument();
  const seo = createSeoMeta(doc);
  seo.apply('career');
  assert.equal(seo.apply('nonsense'), 'play');
  assert.equal(doc.title, 'Kano Run — Adaidaita Sahu Game & Keke Simulator in Kano');
});

test('every view description is a sensible length and titles keep the site name', () => {
  const base = { siteName: 'Kano Run', title: 'x', description: 'y' };
  for (const [view, entry] of Object.entries(SEO_VIEWS)) {
    if (!entry) continue;
    const meta = viewMeta(view, base);
    assert.ok(meta.title.endsWith('· Kano Run') && meta.title.length <= 60, `${view} title`);
    assert.ok(entry.description.length >= 50 && entry.description.length <= 160, `${view} description`);
  }
});
