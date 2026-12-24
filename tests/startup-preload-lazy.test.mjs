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
    // index.html loads it by itself; the rider module imports it only when a bike needs a rider
    '/js/KanoLifeRootCauseRepair.js',
    '/js/KanoVisualUpgrade.js',
    // main.js loads these two after the keke has arrived (fix354, to pay for the driving model)
    '/js/KanoKekeRace.js',
    '/js/KanoEveningLife.js',
    // game.js fetches the ride rules when a run starts (fix356)
    '/js/KanoRideEconomy.mjs',
    '/js/KanoRideEconomyUi.js',
    '/js/KanoBusinessPanel.js',
    '/js/KanoProgression.js',
    '/js/KanoProgression.mjs',
    '/js/KanoProgressionUi.js',
    // the garage's Skins & nameplate section, fetched when the garage opens (fix359)
    '/js/KanoStorePanel.js',
    '/js/KanoMonetization.mjs',
  ]) {
    assert.ok(!list.includes(lazy), `${lazy} should load on demand, not at start-up`);
  }
  assert.equal(LAZY_DYNAMIC_IMPORTS.size, 18);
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
  // About 354 KB today (fix350: +4 KB for adaptive quality, idle-character LOD and the life-rig scheduler, after moving the
  // opt-in keke diagnostics panel out of the start-up download). Raise this deliberately, not by accident: players are on 3-18 KB/s.
  assert.ok(kb <= 360, `start-up scripts are ${kb.toFixed(0)} KB brotli-compressed (budget 360 KB)`);
});

test('the stylesheet is not preloaded as a script (it is linked in index.html)', async () => {
  const { startupFiles } = await import('../scripts/generate-preload.mjs');
  const list = startupFiles();
  assert.ok(list.length > 90, `${list.length} start-up scripts`);
  assert.deepEqual(list.filter((f) => f.endsWith('.css')), [], 'no .css in the module preload list');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<link rel="stylesheet" href="\/css\/kano-responsive-upgrade\.css" \/>/);
  assert.match(html, /"\/css\/kano-responsive-upgrade\.css": "\/js\/KanoNativeCssImportShim\.js"/);
});

test('the opt-in keke diagnostics panel is downloaded only for ?debugKeke=1', async () => {
  const { startupFiles } = await import('../scripts/generate-preload.mjs');
  assert.ok(!startupFiles().includes('/js/KanoKekeRuntimeDiagnostics.js'), 'not in the start-up download');
  const renderer = readFileSync(new URL('../js/renderer3d.js', import.meta.url), 'utf8');
  assert.doesNotMatch(renderer, /^import [^\n]*KanoKekeRuntimeDiagnostics\.js/m, 'no static import');
  assert.match(renderer, /get\('debugKeke'\) === '1'[\s\S]*?import\('\.\/KanoKekeRuntimeDiagnostics\.js'\)/);
});
