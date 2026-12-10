import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const models = readFileSync(new URL('../js/ModelManager.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

// Runs the real download queue from ModelManager.js (the part between its constants and fetchOnce) with stand-in jobs.
function makeQueue() {
  const from = models.indexOf('const GLB_PARALLEL');
  const to = models.indexOf('function fetchOnce');
  assert.ok(from > 0 && to > from, 'queue code found');
  const window = {};
  const factory = new Function('window', `${models.slice(from, to)}; return { withGlbSlot };`);
  const { withGlbSlot } = factory(window);
  const started = [];
  const finish = new Map();
  const ask = (name) => {
    const url = `/assets/models/${name}`;
    return withGlbSlot(url, () => { started.push(name); return new Promise((resolve) => finish.set(name, resolve)); });
  };
  const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
  return { window, ask, started, finish, tick };
}

test('while the keke downloads, no other model starts', async () => {
  const q = makeQueue();
  q.ask('world/market/market-stall-veg.glb');
  q.ask('vehicles/keke/keke-3.glb');
  q.ask('world/market/market-stall-fish.glb');
  q.ask('world/props/Bench.glb');
  await q.tick();
  assert.deepEqual(q.started, ['world/market/market-stall-veg.glb', 'vehicles/keke/keke-3.glb'], 'only the file that was already running plus the keke');
  q.finish.get('world/market/market-stall-veg.glb')();
  await q.tick();
  assert.equal(q.started.length, 2, 'a finished stall does not let the next stall share the keke\'s bandwidth');
  assert.equal(q.window.__kanoKekeState().done, false);
  q.finish.get('vehicles/keke/keke-3.glb')();
  await q.tick();
  assert.equal(q.window.__kanoKekeState().done, true);
  assert.ok(q.started.includes('world/market/market-stall-fish.glb') && q.started.includes('world/props/Bench.glb'), 'the street models start as soon as the keke is in');
});

test('with no keke asked for, models still download one after another', async () => {
  const q = makeQueue();
  q.ask('world/props/Bench.glb');
  q.ask('world/props/Stop-sign.glb');
  await q.tick();
  assert.deepEqual(q.started, ['world/props/Bench.glb'], 'the keke grace period keeps one place free');
});

test('the keke state is published for the page', () => {
  assert.match(models, /window\.__kanoKekeState = \(\) => \(\{ done: glbKekeDone, started: glbFirstAt > 0 \}\)/);
});

test('the life and career scripts wait for the keke, but never for long', () => {
  assert.match(html, /function kekeStillComing\(since\)/);
  assert.match(html, /Date\.now\(\) - since > 45000\) return false/, 'the wait is capped');
  assert.match(html, /loadWhenKekeIn\(Date\.now\(\)\)/);
  assert.match(html, /window\.__kanoKekeState/);
  const gate = html.indexOf('function loadWhenKekeIn');
  const idle = html.indexOf('requestIdleCallback(loadAll', gate);
  assert.ok(gate > 0 && idle > gate, 'loadAll is only reached through the keke gate');
});

test('after the keke, the street\'s buildings and signs download before the people and stalls', async () => {
  const q = makeQueue();
  q.ask('vehicles/keke/keke-3.glb');
  q.ask('world/market/market-stall-veg.glb');
  q.ask('characters/passengers/Man.glb');
  q.ask('characters/pedestrians/hijab-woman-a.glb');
  q.ask('world/animals/goat.glb');
  q.ask('vehicles/special/city_bus.glb');
  await q.tick();
  // The buildings are asked for later, once the keke has been parsed: they still jump the queue.
  q.ask('world/buildings-suburban/building-type-d.glb');
  q.ask('world/props/Traffic-Light.glb');
  q.ask('world/roads/light-square.glb');
  q.finish.get('vehicles/keke/keke-3.glb')();
  const order = [];
  for (let i = 0; i < 12 && q.started.length < 9; i++) {
    await q.tick();
    for (const name of q.started) if (!order.includes(name) && q.finish.has(name)) { order.push(name); q.finish.get(name)(); }
  }
  const at = (name) => q.started.indexOf(name);
  for (const street of ['world/buildings-suburban/building-type-d.glb', 'world/props/Traffic-Light.glb', 'world/roads/light-square.glb']) {
    assert.ok(at(street) < at('characters/passengers/Man.glb'), `${street} before the passenger`);
    assert.ok(at(street) < at('characters/pedestrians/hijab-woman-a.glb'), `${street} before the pedestrian`);
  }
  assert.ok(at('characters/passengers/Man.glb') < at('world/animals/goat.glb'), 'people before animals');
  assert.ok(at('world/animals/goat.glb') >= 0 && at('vehicles/special/city_bus.glb') >= 0, 'everything still downloads in the end');
});

test('the four ranks are told to the browser as high, auto, auto, low', () => {
  assert.match(models, /priority: \['high', 'auto', 'auto', 'low'\]\[glbRank\(url\)\]/);
  assert.match(models, /function glbRank\(url\) \{[\s\S]*return 2;\s*\}/);
});
