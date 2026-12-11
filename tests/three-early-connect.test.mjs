import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const importMap = JSON.parse(html.match(/<script type="importmap">\s*([\s\S]*?)<\/script>/)[1]);
const threeUrl = importMap.imports.three;

test('index.html opens the three.js connection and starts its download before any stylesheet', () => {
  const preconnect = html.indexOf('<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin');
  const preload = html.indexOf(`<link rel="modulepreload" href="${threeUrl}"`);
  const firstStylesheet = html.indexOf('<link rel="stylesheet"');
  assert.ok(preconnect > -1, 'preconnect to the CDN is present');
  assert.ok(preload > -1, 'modulepreload of the exact three.js file the import map uses is present');
  assert.ok(firstStylesheet > -1);
  assert.ok(preconnect < firstStylesheet && preload < firstStylesheet, 'both come before the first stylesheet');
});

test('the early preload uses the same URL and CORS mode as the import map and kano-preload.js', () => {
  const link = html.match(/<link rel="modulepreload" href="([^"]+)" crossorigin="([^"]*)"/);
  assert.ok(link, 'static modulepreload tag found');
  assert.equal(link[1], threeUrl);
  assert.equal(link[2], 'anonymous');
  const preloadScript = readFileSync(new URL('../kano-preload.js', import.meta.url), 'utf8');
  assert.ok(preloadScript.includes(`t.href='${threeUrl}'`), 'kano-preload.js asks for the same file, so the browser fetches it once');
  assert.ok(preloadScript.includes("t.crossOrigin='anonymous'"));
});

test('three.core.js is requested beside three.module.js, not after it', () => {
  const coreUrl = threeUrl.replace('three.module.js', 'three.core.js');
  const early = html.indexOf(`<link rel="modulepreload" href="${coreUrl}" crossorigin="anonymous"`);
  assert.ok(early > -1 && early < html.indexOf('<link rel="stylesheet"'), 'early hint for the larger half of three.js');
  const preloadScript = readFileSync(new URL('../kano-preload.js', import.meta.url), 'utf8');
  assert.ok(preloadScript.includes(`c.href='${coreUrl}'`), 'kano-preload.js asks for it too, so the browser fetches it once');
  assert.match(preloadScript, /__kanoPreloadCount=u\.length\+2;/, 'both halves are counted in the load bar');
});

test('the load bar is weighted by bytes and counts both halves of three.js', () => {
  assert.match(html, /three\.core/);
  assert.match(html, /encodedBodySize/);
  assert.match(html, /window\.__kanoPreloadBytes/);
  assert.match(html, /\' of \'/);
  const preloadScript = readFileSync(new URL('../kano-preload.js', import.meta.url), 'utf8');
  const bytes = Number(preloadScript.match(/__kanoPreloadBytes=(\d+)/)?.[1]);
  assert.ok(bytes >= 150000 && bytes <= 600000, `start-up weight ${bytes} is a believable size`);
});
