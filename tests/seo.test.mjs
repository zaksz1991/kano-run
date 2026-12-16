import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, loadConfig, absoluteUrl, twitterSite, pageKeywords, buildHeadBlock, ROOT } from '../scripts/generate-seo.mjs';

const config = loadConfig();
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const decode = (text) => text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');

function headOf(html) {
  const match = html.match(/<head>([\s\S]*?)<\/head>/i);
  assert.ok(match, 'page has a <head>');
  return match[1];
}
function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([a-zA-Z:-]+)="([^"]*)"/g)) out[m[1]] = decode(m[2]);
  return out;
}
function metas(head) { return [...head.matchAll(/<meta\s[^>]*>/g)].map((m) => attrs(m[0])); }
function links(head) { return [...head.matchAll(/<link\s[^>]*>/g)].map((m) => attrs(m[0])); }
function jsonLd(head) {
  return [...head.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
}
function jpegSize(file) {
  const buf = readFileSync(file);
  assert.equal(buf[0], 0xff); assert.equal(buf[1], 0xd8);
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i += 1; continue; }
    const marker = buf[i + 1];
    const length = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + length;
  }
  throw new Error('no JPEG size marker');
}

test('generated SEO files match scripts/seo.config.json (run: node scripts/generate-seo.mjs)', () => {
  assert.deepEqual(check(config), []);
});

for (const page of config.pages) {
  const html = read(page.file);
  const head = headOf(html);
  const url = absoluteUrl(config, page.path);

  test(`${page.file}: one title, description and canonical, with sensible lengths`, () => {
    assert.equal((head.match(/<title>/g) || []).length, 1, 'exactly one <title>');
    const title = decode(head.match(/<title>([\s\S]*?)<\/title>/)[1]);
    assert.equal(title, page.title);
    assert.ok(title.length <= 60, `title is ${title.length} characters (max 60 so it is not cut off in results)`);
    const descriptions = metas(head).filter((m) => m.name === 'description');
    assert.equal(descriptions.length, 1, 'exactly one meta description');
    const length = descriptions[0].content.length;
    assert.ok(length >= 70 && length <= 160, `description is ${length} characters (70 to 160)`);
    const canonicals = links(head).filter((l) => l.rel === 'canonical');
    assert.equal(canonicals.length, 1, 'exactly one canonical link');
    assert.equal(canonicals[0].href, url);
    assert.match(canonicals[0].href, /^https:\/\//);
  });

  test(`${page.file}: indexable, no duplicate or conflicting tags`, () => {
    const robots = metas(head).filter((m) => m.name === 'robots');
    assert.equal(robots.length, 1);
    assert.doesNotMatch(robots[0].content, /noindex|nofollow/i);
    const keys = metas(head).map((m) => m.property || m.name).filter(Boolean);
    const seen = new Set();
    for (const key of keys) {
      assert.ok(!seen.has(key), `duplicate meta tag: ${key}`);
      seen.add(key);
    }
    assert.equal((html.match(/<html[^>]*\slang="en"/g) || []).length, 1, 'html lang="en"');
    assert.ok(metas(head).some((m) => m.name === 'viewport'), 'viewport meta');
  });

  test(`${page.file}: Open Graph and Twitter Card tags are complete and absolute`, () => {
    const map = new Map(metas(head).map((m) => [m.property || m.name, m.content]));
    for (const key of ['og:type', 'og:site_name', 'og:locale', 'og:title', 'og:description', 'og:url', 'og:image', 'og:image:secure_url', 'og:image:type', 'og:image:width', 'og:image:height', 'og:image:alt',
      'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image', 'twitter:image:alt']) {
      assert.ok(map.get(key), `${key} is missing`);
    }
    assert.equal(map.get('og:url'), url);
    assert.equal(map.get('og:image'), absoluteUrl(config, config.shareImage.path));
    assert.equal(map.get('og:image'), map.get('twitter:image'));
    assert.match(map.get('og:image'), /^https:\/\//);
    assert.equal(map.get('twitter:card'), 'summary_large_image');
    assert.ok(Number(map.get('og:image:width')) >= 600 && Number(map.get('og:image:height')) >= 315);
    assert.ok(map.get('og:title').length <= 70, 'og:title fits a share card');
  });

  test(`${page.file}: JSON-LD parses and every @id reference resolves`, () => {
    const blocks = jsonLd(head);
    assert.equal(blocks.length, 1, 'exactly one JSON-LD script');
    const [doc] = blocks;
    assert.equal(doc['@context'], 'https://schema.org');
    const graph = doc['@graph'];
    const ids = new Set(graph.map((n) => n['@id']).filter(Boolean));
    const refs = [];
    (function walk(node) {
      if (Array.isArray(node)) return node.forEach(walk);
      if (node && typeof node === 'object') {
        const keys = Object.keys(node);
        if (keys.length === 1 && keys[0] === '@id') refs.push(node['@id']);
        else Object.values(node).forEach(walk);
      }
    })(graph);
    for (const ref of refs) assert.ok(ids.has(ref), `@id ${ref} is referenced but not defined`);
    const types = graph.map((n) => n['@type']);
    assert.ok(types.includes('Organization') && types.includes('WebSite'));
    assert.ok(types.includes(page.kind === 'about' ? 'AboutPage' : 'WebPage'));
    assert.equal(types.includes('VideoGame'), page.kind === 'home' || page.kind === 'about');
  });
}

test('VideoGame and Organization schema use only real schema.org properties and no invented reviews', () => {
  const doc = jsonLd(headOf(read('index.html')))[0];
  const allowed = {
    Organization: ['@type', '@id', 'name', 'url', 'address', 'logo', 'sameAs'],
    PostalAddress: ['@type', 'addressLocality', 'addressCountry'],
    WebSite: ['@type', '@id', 'url', 'name', 'alternateName', 'inLanguage', 'publisher'],
    VideoGame: ['@type', '@id', 'name', 'alternateName', 'description', 'url', 'image', 'screenshot', 'genre', 'gamePlatform',
      'applicationCategory', 'operatingSystem', 'playMode', 'inLanguage', 'isAccessibleForFree', 'offers', 'publisher', 'author',
      'keywords', 'contentLocation', 'countryOfOrigin', 'mainEntityOfPage'],
    Offer: ['@type', 'price', 'priceCurrency', 'availability', 'url'],
    ImageObject: ['@type', 'url', 'width', 'height', 'caption', 'contentUrl'],
    Place: ['@type', 'name'],
    Country: ['@type', 'name'],
    WebPage: ['@type', '@id', 'url', 'name', 'description', 'inLanguage', 'isPartOf', 'publisher', 'primaryImageOfPage', 'mainEntity', 'about'],
    AboutPage: ['@type', '@id', 'url', 'name', 'description', 'inLanguage', 'isPartOf', 'publisher', 'primaryImageOfPage', 'mainEntity', 'about'],
  };
  (function walk(node, trail) {
    if (Array.isArray(node)) return node.forEach((n) => walk(n, trail));
    if (!node || typeof node !== 'object') return;
    if (node['@type']) {
      const list = allowed[node['@type']];
      assert.ok(list, `unexpected schema type ${node['@type']} at ${trail}`);
      for (const key of Object.keys(node)) assert.ok(list.includes(key), `${node['@type']} has unknown property "${key}"`);
    }
    for (const [key, value] of Object.entries(node)) walk(value, `${trail}.${key}`);
  })(doc['@graph'], 'graph');

  const game = doc['@graph'].find((n) => n['@type'] === 'VideoGame');
  assert.ok(game, 'VideoGame node');
  assert.equal(game.name, 'Kano Run');
  assert.equal(game.playMode, 'https://schema.org/SinglePlayer');
  assert.equal(game.offers.price, '0');
  assert.equal(game.isAccessibleForFree, true);
  assert.ok(game.description.length >= 70);
  assert.ok(game.genre.length >= 1 && game.gamePlatform.length >= 1);
  assert.equal(game.keywords, config.keywords.join(', '));
  const text = JSON.stringify(doc);
  assert.doesNotMatch(text, /aggregateRating|"review"|ratingValue|reviewCount/, 'no invented ratings or reviews');

  const org = doc['@graph'].find((n) => n['@type'] === 'Organization');
  assert.equal(org.name, 'Ruffneck Entertainment');
  assert.match(org.url, /^https:\/\//);

  const urls = [];
  (function collect(node) {
    if (Array.isArray(node)) return node.forEach(collect);
    if (node && typeof node === 'object') Object.entries(node).forEach(([k, v]) => { if (['url', 'image', 'contentUrl'].includes(k) && typeof v === 'string') urls.push(v); else collect(v); });
    if (Array.isArray(node?.image)) urls.push(...node.image);
  })(doc['@graph']);
  for (const u of urls) {
    assert.match(u, /^https:\/\//, `${u} must be absolute`);
    if (u.startsWith(config.siteUrl) && /\.(jpe?g|png|webp)$/i.test(u)) {
      const file = path.join(ROOT, 'public', new URL(u).pathname);
      assert.ok(existsSync(file), `${u} must exist at ${file}`);
    }
  }
});

test('share image works for WhatsApp, Facebook and X (JPEG, 1200x630, under 300 KB, at a real file)', () => {
  const file = path.join(ROOT, 'public', config.shareImage.path);
  assert.ok(existsSync(file));
  const size = jpegSize(file);
  assert.deepEqual(size, { width: config.shareImage.width, height: config.shareImage.height });
  assert.ok(Math.abs(size.width / size.height - 1.91) < 0.03, 'about 1.91:1');
  assert.ok(statSync(file).size <= 300 * 1024, 'WhatsApp may skip images over about 300 KB');
  assert.equal(config.shareImage.type, 'image/jpeg');
});

test('robots.txt allows crawling, keeps the game files crawlable and points to the sitemap', () => {
  const robots = read('public/robots.txt');
  assert.match(robots, /^User-agent: \*$/m);
  assert.match(robots, /^Allow: \/$/m);
  assert.match(robots, /^Disallow: \/api\/$/m);
  for (const needed of ['/js/', '/css/', '/assets/', '/icons/', '/screenshots/']) {
    assert.doesNotMatch(robots, new RegExp(`^Disallow: ${needed}`, 'm'), `${needed} must stay crawlable so Google can render the game`);
  }
  assert.doesNotMatch(robots, /^Disallow: \/$/m);
  assert.match(robots, new RegExp(`^Sitemap: ${absoluteUrl(config, '/sitemap.xml').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));
});

test('sitemap.xml lists every public page once, with absolute URLs and real files behind them', () => {
  const xml = read('public/sitemap.xml');
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs, config.pages.map((p) => absoluteUrl(config, p.path)));
  assert.equal(new Set(locs).size, locs.length);
  for (const page of config.pages) assert.ok(existsSync(path.join(ROOT, page.file)), `${page.file} exists`);
  for (const m of xml.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)) assert.match(m[1], /^\d{4}-\d{2}-\d{2}$/);
  assert.equal((xml.match(/<url>/g) || []).length, (xml.match(/<\/url>/g) || []).length);
  assert.doesNotMatch(xml, /zz_sheet|glb-model-review|chars_tmp|polish_tmp|slice_tmp|INDEX_SCRIPT|\/tests\/|\/scripts\//);
});

test('target keywords appear in the title, description, structured data and the About page text', () => {
  const home = config.pages.find((p) => p.kind === 'home');
  const about = read('about.html').toLowerCase();
  const visible = `${home.title} ${home.description} ${config.pages.find((p) => p.kind === 'about').title}`.toLowerCase();
  for (const phrase of ['kano run', 'adaidaita sahu', 'keke', 'nigeria driving simulator', 'hausa']) {
    assert.ok(visible.includes(phrase), `"${phrase}" should appear in a title or description`);
  }
  for (const phrase of ['kano run', 'adaidaita sahu', 'keke simulator', 'kano driving game', 'nigeria driving simulator', 'hausa']) {
    assert.ok(about.includes(phrase), `"${phrase}" should appear in the About page text`);
  }
  assert.deepEqual(config.keywords, ['Kano Run', 'Adaidaita Sahu Game', 'Keke Simulator', 'Kano Driving Game', 'Nigeria Driving Simulator', 'Hausa Games']);
});

test('About page has one h1, real content, and only working internal links', () => {
  const html = read('about.html');
  assert.equal((html.match(/<h1[ >]/g) || []).length, 1);
  assert.match(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1], /Kano Run/);
  const body = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.ok(body.split(' ').length >= 250, 'enough real text for a search engine to read');
  const hrefs = [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]).filter((h) => h.startsWith('/'));
  const known = new Set(config.pages.map((p) => p.path));
  for (const href of hrefs) assert.ok(known.has(href), `internal link ${href} must be a listed page`);
  for (const text of [...html.matchAll(/<a [^>]*>([\s\S]*?)<\/a>/g)].map((m) => m[1].trim().toLowerCase())) {
    assert.ok(!['click here', 'here', 'more', 'read more', 'learn more', 'this page'].includes(text), `link text "${text}" is not descriptive`);
  }
});

test('home page links to About for crawlers, with and without JavaScript, and loads the runtime metadata module', () => {
  const html = read('index.html');
  assert.match(html, /<noscript>[\s\S]*href="\/about"[\s\S]*<\/noscript>/);
  assert.match(html, /<div class="[^"]*kano-legal[^"]*">(?:(?!<\/div>)[\s\S])*href="\/about"/);
  assert.match(html, /<script type="module" src="\/js\/KanoSeoMeta\.js"><\/script>/);
  assert.ok(existsSync(path.join(ROOT, 'js/KanoSeoMeta.js')));
});

test('the SEO generator and config stay out of the deployed site', () => {
  const ignore = read('.vercelignore');
  assert.match(ignore, /^\/scripts$/m);
  assert.ok(!/^\/about\.html$/m.test(ignore) && !/robots/.test(ignore) && !/sitemap/.test(ignore), 'public SEO files must deploy');
  assert.ok(existsSync(fileURLToPath(new URL('../public/robots.txt', import.meta.url))));
  assert.ok(existsSync(fileURLToPath(new URL('../public/sitemap.xml', import.meta.url))));
});

test('every page carries the keywords tag and twitter:site (@iamzaksz), read from the raw HTML like a share bot', () => {
  assert.equal(config.twitter.site, '@iamzaksz');
  for (const page of config.pages) {
    const head = headOf(read(page.file));
    const map = new Map(metas(head).map((m) => [m.property || m.name, m.content]));
    assert.equal(map.get('twitter:site'), '@iamzaksz', `${page.file}: twitter:site`);
    assert.equal(map.get('keywords'), pageKeywords(config, page), `${page.file}: keywords`);
    for (const word of config.keywords) assert.ok(map.get('keywords').includes(word), `${page.file}: keywords has "${word}"`);
    assert.equal(metas(head).filter((m) => m.name === 'keywords').length, 1, `${page.file}: exactly one keywords tag`);
    assert.equal(metas(head).filter((m) => m.name === 'twitter:site').length, 1, `${page.file}: exactly one twitter:site tag`);
  }
});

test('twitter:site must be a valid handle, a page can use its own keywords, and both tags are optional', () => {
  assert.equal(twitterSite({ twitter: { site: ' @iamzaksz ' } }), '@iamzaksz');
  assert.equal(twitterSite({}), '');
  for (const bad of ['iamzaksz', '@', '@has space', '@way_too_long_for_a_handle', 'https://x.com/iamzaksz']) {
    assert.throws(() => twitterSite({ twitter: { site: bad } }), /twitter\.site/, bad);
  }
  assert.equal(pageKeywords({ keywords: ['A', 'B'] }, {}), 'A, B');
  assert.equal(pageKeywords({ keywords: ['A', 'B'] }, { keywords: ['C'] }), 'C');
  const page = config.pages[0];
  const bare = { ...config, keywords: [], twitter: undefined };
  const block = buildHeadBlock(bare, page);
  assert.doesNotMatch(block, /name="keywords"|twitter:site/);
});
