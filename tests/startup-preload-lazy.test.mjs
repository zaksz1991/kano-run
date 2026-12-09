import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import zlib from 'node:zlib';
import { startupFiles, LAZY_DYNAMIC_IMPORTS } from '../scripts/generate-preload.mjs';

const root = new URL('../', import.meta.url).pathname;
const read = (p) => readFileSync(root + p, 'utf8');

test('developer-only and timer-delayed screens are not downloaded ahead of the game', () => {
  const list = startupFiles();
  for (const lazy of [
    '/js/ModelAuditPanel.js',
    '/js/LiveUserCounter.js',
    '/js/KanoWorkshopPanel.js',
    // only the workshop panel needs these
    '/js/KanoWorkshopWalletBridge.js',
    '/js/KanoWorkshopRecoveryDirector.js',
    '/js/KanoVehicleLifecycleDirector.js',
  ]) {
    assert.ok(!list.includes(lazy), `${lazy} should load on demand, not at start-up`);
  }
  assert.equal(LAZY_DYNAMIC_IMPORTS.size, 3);
});

test('the lazy screens are still loaded by main.js when their moment comes', () => {
  const main = read('js/main.js');
  assert.match(main, /import\('\.\/ModelAuditPanel\.js'\)/);
  assert.match(main, /import\('\.\/LiveUserCounter\.js'\)/);
  assert.match(main, /import\('\.\/KanoWorkshopPanel\.js'\)/);
  // the audit panel is developer-only: it must stay behind the debug flag
  const audit = main.slice(main.lastIndexOf('if (debugMode)', main.indexOf("import('./ModelAuditPanel.js')")), main.indexOf("import('./ModelAuditPanel.js')"));
  assert.match(audit, /if \(debugMode\)/);
});

test('what the game needs to start is still preloaded', () => {
  const list = startupFiles();
  for (const needed of ['/js/main.js', '/js/game.js', '/js/renderer3d.js', '/js/ModelManager.js', '/js/registerServiceWorker.js', '/js/KanoSceneUpgrade.js']) {
    assert.ok(list.includes(needed), `${needed} missing from the start-up list`);
  }
});

test('start-up scripts stay within a download budget for 3G connections', () => {
  let brotli = 0;
  for (const file of startupFiles()) {
    brotli += zlib.brotliCompressSync(readFileSync(root + file.slice(1))).length;
  }
  const kb = brotli / 1024;
  // About 338 KB today. Raise this deliberately, not by accident: players are on 3-18 KB/s.
  assert.ok(kb <= 360, `start-up scripts are ${kb.toFixed(0)} KB brotli-compressed (budget 360 KB)`);
});
