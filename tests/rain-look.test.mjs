import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const atmosphere = readFileSync(new URL('../js/KanoAtmosphere.js', import.meta.url), 'utf8');
const renderer = readFileSync(new URL('../js/renderer3d.js', import.meta.url), 'utf8');

test('rain is drawn: it rides on a scene group that follows the camera, not on the undrawn camera', () => {
  assert.match(atmosphere, /KANO_WEATHER_RIG/);
  assert.match(atmosphere, /rain\.onBeforeRender = followCamera/);
  assert.match(atmosphere, /rigHost\.add\(this\.rain\)/);
  assert.doesNotMatch(atmosphere, /camera\.add\(this\.rain\)/);
});

test('rain streaks are thin quads (a 1 px line vanishes on a phone) and stay cheap', () => {
  assert.match(atmosphere, /new THREE\.MeshBasicMaterial\(\{ color: 0xdcecf6/);
  assert.match(atmosphere, /const rainCount = this\.mobile \? 120 : 200;/);
});

test('rain leaves puddles on the road in one draw call, lifted off the tarmac', () => {
  assert.match(atmosphere, /KANO_RAIN_PUDDLES/);
  assert.match(atmosphere, /new THREE\.InstancedMesh\(geometry, this\.puddleMaterial, count\)/);
  assert.match(atmosphere, /dummy\.position\.set\(spec\.x, 0\.085,/);
  assert.match(atmosphere, /this\.setWetRoad\(rainy\)/);
});

test('rain turns the sky and haze overcast', () => {
  assert.match(renderer, /const raining = state\.environment === 'rainPuddles'/);
  assert.match(renderer, /raining \? 0x9db0ba : 0x8ccde5/);
});

test('a muddy stretch shows brown mud patches with the same one-draw-call mesh', () => {
  assert.match(atmosphere, /env === 'muddy' && \(sceneName === 'road' \|\| inGame\)/);
  assert.match(atmosphere, /this\.puddles\.visible = rainy \|\| muddy/);
  assert.match(atmosphere, /setHex\(0x5e4328\)/);
});
