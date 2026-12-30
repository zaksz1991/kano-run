import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const main = read('js/main.js');
const ui = read('js/ui.js');
const index = read('index.html');
const hub = read('js/KanoLifeCareerSettingsHub.js');
const recovery = read('js/KanoAppLaunchRecovery.js');
const repair = read('js/KanoGameplayPresentationRepair.js');
const wall = read('js/KanoStreetWall.js');
const controls = read('js/controls.js');
const game = read('js/game.js');

test('main.js says the UI is bound itself, right after it binds (it used to wait for a module that loads late)', () => {
  const at = main.indexOf('ui.bind?.(game);');
  assert.ok(at > 0);
  const after = main.slice(at, at + 900);
  assert.match(after, /window\.__KANO_ACTIVE_GAME__ = game/);
  assert.match(after, /window\.__KANO_UI_BOUND__ = Boolean\(ui\.bound\)/);
  assert.match(after, /kano:app-ui-ready/);
});

test('START DRIVING drives at once: it no longer waits for a late module to turn the morning story into a drive', () => {
  const start = ui.slice(ui.indexOf('  beginMorningRoutine() {'), ui.indexOf('  playMorningStory() {'));
  assert.match(start, /game\.start\(mode\)/);
  assert.match(start, /this\.startPlay\?\.\(\)/);
  assert.doesNotMatch(start, /renderMorningStage|life-routine-screen/, 'the story is not started from START DRIVING');
  assert.match(ui, /  playMorningStory\(\) \{/, 'the story is still there');
  assert.match(repair, /UI\.prototype\.playMorningStory \|\| UI\.prototype\.beginMorningRoutine/, 'REPLAY MORNING ROUTINE still plays the story');
});

test('while the life scripts download, the Life & Career page says so instead of "0 panels mounted"', () => {
  assert.match(index, /window\.__kanoLifeLoad = \{ total: tags\.length, done: 0, failed: 0 \}/);
  assert.match(index, /kano:life-load-progress/);
  assert.match(hub, /Life systems are still downloading on your connection/);
  assert.match(hub, /const downloading = !sections\.length && !\(load && load\.done >= load\.total && load\.total > 0\)/);
  assert.match(hub, /'kano:life-load-progress'/);
});

test('the launch recovery binds a half-bound UI and names the missing piece in its message', () => {
  assert.match(recovery, /function repairBind\(\)/);
  assert.match(recovery, /ui\.bind\(game\)/);
  assert.match(recovery, /ui\.bound: \$\{game\?\.ui\?\.bound \? 'yes' : 'NO'\}/);
  assert.match(recovery, /did not bind to the game \(\$\{facts\}\)/);
});

test('the street wall no longer throws "wall.items is not iterable" on the first frame', () => {
  assert.match(wall, /__kanoStreetWallInstalled/);
  assert.doesNotMatch(wall, /Renderer3D\.prototype, '__kanoStreetWall'/, 'no truthy wall is inherited from the prototype');
  assert.match(wall, /if \(!wall \|\| !Array\.isArray\(wall\.items\)\) return;/);
});

test('steering: arrow keys and A/D, swipe and on-screen buttons all call lane(), which clamps to the three lanes', () => {
  assert.match(controls, /key === 'arrowleft' \|\| key === 'a'/);
  assert.match(controls, /key === 'arrowright' \|\| key === 'd'/);
  assert.match(controls, /'a',\s*\n\s*'d'/);
  const lane = game.slice(game.indexOf('  lane(direction) {'), game.indexOf('  gas(value) {'));
  assert.match(lane, /this\.state !== 'PLAY' \|\| this\.s\.event/);
  assert.match(lane, /clamp\(\s*this\.s\.targetLane \+ Math\.sign\(direction\),\s*-1,\s*1,?\s*\)/);
});
