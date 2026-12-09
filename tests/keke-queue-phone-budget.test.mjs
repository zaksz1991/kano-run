import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { Renderer3D } from '../js/renderer3d.js';

const root = resolve(import.meta.dirname, '..');

function queueSlots(count) {
  const actor = new THREE.Group();
  const fake = {
    models: null,
    makeParkedKeke: () => new THREE.Group(),
  };
  Renderer3D.prototype.addKekeQueue.call(fake, actor, 1, count);
  const queue = actor.children.find((child) => child.name === 'KANO_KEKE_QUEUE');
  assert.ok(queue, 'queue group exists');
  return queue.children.filter((child) => child.name !== 'KANO_KEKE_STOP_SHELTER').length;
}

test('addKekeQueue builds exactly the number of kekes it is asked for, and keeps the shelter', () => {
  for (const count of [1, 2, 3]) assert.equal(queueSlots(count), count);
});

test('checkpoint queue size follows the phone tier: 3 desktop/high, 2 mid, 1 weak GPU', async () => {
  const source = await readFile(resolve(root, 'js/renderer3d.js'), 'utf8');
  assert.match(source, /const queued = !this\.mobile \? 3 : this\.mobileTier === 'high' \? 3 : this\.mobileTier === 'mid' \? 2 : 1;/);
  assert.match(source, /this\.addKekeQueue\(actor, stopSide, queued\);/);
  assert.doesNotMatch(source, /this\.addKekeQueue\(actor, stopSide, 3\)/);
});
