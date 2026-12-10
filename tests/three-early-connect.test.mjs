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
