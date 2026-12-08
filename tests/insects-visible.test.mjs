import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const atmosphere = readFileSync(new URL('../js/KanoAtmosphere.js', import.meta.url), 'utf8');
const start = atmosphere.indexOf('createInstancedInsects()');
const end = atmosphere.indexOf('makeInsect(kind)');
const builder = atmosphere.slice(start, end);

test('insects are drawn: they ride on the scene group that follows the camera, not on the undrawn camera', () => {
  assert.ok(start > 0 && end > start, 'createInstancedInsects not found');
  assert.match(builder, /const rigHost = this\.weatherRig \|\| camera;/);
  assert.match(builder, /rigHost\.add\(this\.insectBodies, this\.insectWings\)/);
  assert.match(builder, /this\.insectBodies\.onBeforeRender = followCamera/);
  assert.match(builder, /this\.insectWings\.onBeforeRender = followCamera/);
  assert.doesNotMatch(builder, /camera\.add\(this\.insectBodies/);
});

test('the weather rig exists before the insects are built', () => {
  const order = ['this.createWeatherParticles();', 'this.createInstancedInsects();'].map((call) => atmosphere.indexOf(call));
  assert.ok(order[0] > 0 && order[1] > order[0], 'createWeatherParticles must run first so the rig is in the scene');
});

test('on the road the insects hover around a stopped or slow keke and are left behind at speed', () => {
  assert.match(atmosphere, /if \(roadSpeed <= 24\) this\.insectsHover = true;/);
  assert.match(atmosphere, /else if \(roadSpeed >= 34\) this\.insectsHover = false;/);
  assert.match(atmosphere, /String\(state\.environment \|\| ''\) !== 'rainPuddles'/);
  assert.match(atmosphere, /const bugsOn = this\.enabled && this\.settings\.insects && environmentAllowsInsects && hoverAllowed;/);
});

test('insects stay two instanced draws and tiny', () => {
  assert.match(atmosphere, /const mosquitoCount = this\.mobile \? 5 : 10;/);
  assert.match(atmosphere, /const flyCount = this\.mobile \? 4 : 8;/);
  assert.match(atmosphere, /KANO_INSTANCED_MOSQUITOES_AND_HOUSEFLIES/);
  assert.match(atmosphere, /KANO_INSTANCED_INSECT_WINGS/);
});
