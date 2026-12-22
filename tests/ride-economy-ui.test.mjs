import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the receipt and ledger load after the keke, never at start-up', () => {
  assert.match(read('js/main.js'), /import\('\.\/KanoRideEconomyUi\.js'\)/);
  const preload = read('kano-preload.js');
  assert.doesNotMatch(preload, /KanoRideEconomyUi|KanoBusinessPanel|KanoRideEconomy\.mjs/);
});

test('the Garage loads the business panel on demand and the panel pays from the banked wallet', () => {
  assert.match(read('js/ui.js'), /import\('\.\/KanoBusinessPanel\.js'\)/);
  const panel = read('js/KanoBusinessPanel.js');
  assert.match(panel, /econ\.buyUpgrade\(save\.money\)/);
  assert.match(panel, /save\.money = Math\.max\(0, Math\.floor\(save\.money\) - result\.cost\)/);
  assert.match(panel, /persist\(\)/);
  assert.match(panel, /refreshWallet/);
});

test('the receipt steps aside for event cards and is cleared when the run report opens', () => {
  const ui = read('js/KanoRideEconomyUi.js');
  assert.match(ui, /MutationObserver/);
  assert.match(ui, /'event-card'/);
  assert.match(ui, /detail\.reason === 'run-end'/);
  assert.match(ui, /hideCard\('kano-ride-receipt'\)/);
  assert.match(ui, /aria-live/);
  assert.match(ui, /pointer-events: none/);
});

test('the economy UI makes no sound and builds no people', () => {
  for (const file of ['js/KanoRideEconomyUi.js', 'js/KanoBusinessPanel.js']) {
    const src = read(file);
    assert.doesNotMatch(src, /AudioContext|createOscillator|new Audio\(|speechSynthesis/);
    assert.doesNotMatch(src, /CapsuleGeometry|SphereGeometry|THREE\./);
  }
});
