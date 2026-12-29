import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, existsSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const ads = JSON.parse(read('public/assets/ads/ads.json'));
const dir = new URL('../public/assets/ads/', import.meta.url);

// Which ad must carry which service (the 18 services of the brief, plus the platforms ad and the free guide).
const MUST_MENTION = {
  1: /CV|R[ÉE]SUM[ÉE]/i,
  2: /WORD|EXCEL|POWERPOINT/i,
  3: /EXCEL/i,
  4: /DATA ENTRY|RECORDS/i,
  5: /DATA MINING|LEAD/i,
  6: /BUSINESS PLAN|SOP/i,
  7: /VIRTUAL ASSIST|ADMIN/i,
  8: /TRANSCRIPTION/i,
  9: /CONTENT/i,
  10: /WEBSITE|WEB APP/i,
  11: /SEO|AEO/i,
  12: /GRAPHIC DESIGN|BRAND/i,
  13: /AI LITERACY/i,
  14: /COMPUTER TRAINING|DIGITAL SKILLS/i,
  15: /IT SUPPORT|COMPUTER SETUP/i,
  16: /CUSTOMER SUPPORT/i,
  17: /E-BOOKS|AI GUIDES|TEMPLATES/i,
  18: /LOGISTICS|WAREHOUS|OPERATIONS/i,
  20: /20 AI PROMPTS/i,
  0: /RUFFNECK/i,
};

test('the brand details printed on the signs are exactly the ones in the brief', () => {
  const b = ads.brand;
  assert.equal(b.name, 'RuffNeck Entertainment');
  assert.equal(b.websiteUrl, 'https://ruffneck-entertainment.vercel.app');
  assert.equal(b.guideUrl, 'https://ruffneck-entertainment.vercel.app/#free-guide');
  assert.equal(b.website, 'ruffneck-entertainment.vercel.app');
  assert.equal(b.guide, 'ruffneck-entertainment.vercel.app/#free-guide');
  assert.equal(b.whatsapp, '+234 803 380 7856');
  assert.equal(b.email, 'ruffneckhassan@gmail.com');
});

test('there are 20 different ads: platforms, the free guide and all 18 services, each once', () => {
  assert.equal(ads.ads.length, 20);
  const ids = ads.ads.map((a) => a.id);
  assert.equal(new Set(ids).size, 20, 'ad ids repeat');
  assert.equal(new Set(ads.ads.map((a) => a.file)).size, 20, 'two ads share a picture');
  assert.deepEqual([...ads.ads.map((a) => a.service)].sort((x, y) => x - y), [0, ...Array.from({ length: 18 }, (_, i) => i + 1), 20]);
  for (const a of ads.ads) {
    const text = `${a.headline.join(' ')} ${a.services.join(' ')}`;
    assert.match(text, MUST_MENTION[a.service], `ad ${a.id} (service ${a.service}) does not name its service`);
  }
});

test('every ad has a full-size and a phone-size WebP, within the download budget', () => {
  let total = 0;
  for (const a of ads.ads) {
    for (const file of [a.file, a.file.replace(/\.webp$/, '-m.webp')]) {
      const url = new URL(file, dir);
      assert.ok(existsSync(url), `${file} is missing`);
      const bytes = readFileSync(url);
      assert.equal(bytes.subarray(0, 4).toString('latin1'), 'RIFF', `${file} is not a WebP`);
      assert.equal(bytes.subarray(8, 12).toString('latin1'), 'WEBP', `${file} is not a WebP`);
      const limit = file.endsWith('-m.webp') ? 40 * 1024 : 60 * 1024;
      assert.ok(bytes.length <= limit, `${file} is ${bytes.length} bytes (limit ${limit})`);
      total += bytes.length;
    }
  }
  assert.ok(total <= 1.6 * 1024 * 1024, `the ads weigh ${total} bytes in all`);
});

test('the free-guide ad carries the guide address, the platforms ad names both RuffNeck sites', () => {
  const guide = ads.ads.find((a) => a.id === 'free-guide');
  assert.match(JSON.stringify(guide), /free-guide|Free guide/i);
  const platforms = ads.ads.find((a) => a.id === 'platforms');
  assert.match(platforms.services.join(' ') + platforms.tagline, /RuffNeck Learn/);
});

test('the boards keep the sponsor and fairness rules, and phones only ever ask for the small pictures', () => {
  const src = read('js/KanoRoadsideAdsUpgrade.js');
  assert.match(src, /fetch\('\/sponsors\.json'/);
  assert.match(src, /kanoSponsorsEnabled === false/);
  assert.match(src, /replace\(\/\\\.webp\$\/, '-m\.webp'\)/);
  assert.match(src, /face\.userData\.kanoKeepLive = true/, 'the scenery merge would freeze the picture');
});

test('the wall signs load after the keke (not in the start-up list) and stay clear of the road', () => {
  const roadside = read('js/KanoRoadsideAdsUpgrade.js');
  assert.match(roadside, /import\('\.\/KanoRuffneckWallAds\.js'\)/);
  const preload = read('kano-preload.js');
  assert.ok(!/KanoRuffneckWallAds/.test(preload), 'wall signs must not be in the start-up preload');
  const wall = read('js/KanoRuffneckWallAds.js');
  assert.match(wall, /kanoKeepLive = true/);
  assert.match(wall, /Math\.max\(3\.1/, 'signs hang above head height');
  assert.match(wall, /renderer\.mobile \? \{ 1: 2, '-1': 1 \}/, 'phones get 3 wall signs');
});

test('the ad code touches no game rule: no wallet, fuel, fare, speed, score or save writes', () => {
  for (const file of ['js/KanoRoadsideAdsUpgrade.js', 'js/KanoRuffneckWallAds.js']) {
    const src = read(file);
    assert.ok(!/\b(wallet|fuel|fare|passengers?|score|reputation|xp)\s*(\+|-)?=[^=]/i.test(src), `${file} writes a game value`);
    assert.ok(!/localStorage|sessionStorage|indexedDB/.test(src), `${file} saves something`);
    assert.ok(!/addEventListener\(\s*['"](click|pointer|touch)/.test(src), `${file} adds a control`);
  }
});

test('the old RuffNeck signboards are reused, not duplicated', () => {
  const wall = read('js/KanoRuffneckWallAds.js');
  assert.match(wall, /parameters\.width === 3\.12 && g\.parameters\.height === 0\.91/);
  assert.match(wall, /kanoRuffneckAdopted/);
  const render = read('js/renderer3d.js');
  assert.match(render, /addBillboard\(-8\.7, 3\.1, -45, false\)/, 'the existing boards are still created by the renderer');
});

test('the ad pictures are fetched late and are cached by the service worker', () => {
  const sw = read('public/sw.js');
  assert.match(sw, /webp/);
  const roadside = read('js/KanoRoadsideAdsUpgrade.js');
  assert.match(roadside, /fetchPriority = 'low'/);
  assert.match(roadside, /__kanoKekeState/);
  assert.ok(statSync(new URL('ads.json', dir)).size < 12 * 1024);
});
