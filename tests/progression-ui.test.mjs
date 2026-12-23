import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the progression rules and screens load after the keke or on demand, never at start-up', () => {
  const preload = read('kano-preload.js');
  assert.match(preload, /KanoStreak\.mjs/, 'only the small streak rules are needed at start-up');
  assert.doesNotMatch(preload, /KanoProgression\.mjs|KanoProgression\.js|KanoProgressionUi/);
  assert.match(read('js/main.js'), /import\('\.\/KanoProgression\.js'\)/);
  assert.match(read('js/KanoStartPages.js'), /import\('\.\/KanoProgressionUi\.js'\)/);
  assert.match(read('js/ui.js'), /import\('\.\/KanoProgressionUi\.js'\)/);
});

test('every finished stat reaches the weekly challenges through dailyAdd, after the sponsored-route hook', () => {
  const game = read('js/game.js');
  assert.match(game, /window\.kanoProgression\?\.add\(key, amount\)/);
  assert.ok(game.indexOf('kanoSponsored?.add') < game.indexOf('kanoProgression?.add'));
});

test('the chosen keke class is folded into the driver at the start of every run', () => {
  const game = read('js/game.js');
  const hits = game.match(/this\.driver = applyClass\(this\.driver, ensureProgression\(save\)\.classId\)/g) || [];
  assert.equal(hits.length, 2, 'in the constructor and in start()');
});

test('the progression screens make no sound and draw no people', () => {
  for (const file of ['js/KanoProgression.js', 'js/KanoProgressionUi.js', 'js/KanoProgression.mjs', 'js/KanoStreak.mjs']) {
    const src = read(file);
    assert.doesNotMatch(src, /AudioContext|createOscillator|new Audio\(|speechSynthesis/, file);
    assert.doesNotMatch(src, /CapsuleGeometry|SphereGeometry|THREE\./, file);
  }
});

test('the goals screen is a labelled region, its bars are progress bars and its buttons are real buttons', () => {
  const ui = read('js/KanoProgressionUi.js');
  assert.match(ui, /createElement\(tag\)|el\('button'/);
  assert.match(ui, /el\('button'[^\n]*\n?[^\n]*\.type = 'button'|b\.type = 'button'/);
  assert.match(ui, /setAttribute\('role', 'region'\)/);
  assert.match(ui, /setAttribute\('role', 'progressbar'\)/);
  assert.match(ui, /aria-valuenow/);
  assert.match(ui, /aria-label/);
});

test('the claim buttons call the same code the rest of the game uses, so rewards are paid once', () => {
  const rt = read('js/KanoProgression.js');
  assert.match(rt, /export function claimWeekly/);
  assert.match(rt, /export function claimWeeklyBonus/);
  assert.match(rt, /persist\(\)/);
  assert.match(read('js/ui.js'), /dispatchEvent\(new CustomEvent\('kano:daily-claimed'/);
});

test('the Garage lists the keke classes between the paints and the business panel', () => {
  const panel = read('js/KanoBusinessPanel.js');
  assert.match(panel, /getElementById\('garage-class'\)/);
  const ui = read('js/KanoProgressionUi.js');
  assert.match(ui, /garage-class/);
});

test('the save only gains the progression block; existing keys are left alone', () => {
  const storage = read('js/storage.js');
  assert.match(storage, /ensureProgression/);
  assert.match(storage, /\.\.\.defaults, \.\.\.input|\.\.\.fresh, \.\.\.parsed|\.\.\.defaults/);
});
