import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

// The title framing used setViewOffset(1, 1, ...). three's setViewOffset also sets camera.aspect = fullWidth / fullHeight,
// so the camera became square (aspect 1) on a tall phone screen: the whole street was stretched about twice as tall,
// and it stayed that way after the title screen closed. These tests run the real renderer methods on a real camera.
const { default: Renderer3D } = await import('../js/renderer3d.js').then((m) => ({ default: m.Renderer3D || m.default }));

function fakeRenderer(width, height, title) {
  const camera = new THREE.PerspectiveCamera(58, 1, 0.5, 125);
  const self = {
    camera,
    ready: true,
    disposed: false,
    canvas: { getBoundingClientRect: () => ({ width, height }) },
    renderer: { getPixelRatio: () => 1, setSize() {} },
    _titleScreenEl: { classList: { contains: () => !title }, dataset: { kpage: 'play' } },
    isTitleScreenUp: Renderer3D.prototype.isTitleScreenUp,
  };
  return self;
}
const aspectOf = (camera) => camera.projectionMatrix.elements[5] / camera.projectionMatrix.elements[0];

for (const [w, h] of [[412, 785], [360, 640], [320, 568], [844, 390], [768, 1024]]) {
  test(`aspect stays ${w}x${h} on the title screen and after it closes`, () => {
    globalThis.window = Object.assign(globalThis.window || {}, { innerWidth: w, innerHeight: h });
    const r = fakeRenderer(w, h, true);
    Renderer3D.prototype.resize.call(r);
    Renderer3D.prototype.applyTitleFraming.call(r);
    assert.ok(Math.abs(r.camera.aspect - w / h) < 1e-6, `title aspect ${r.camera.aspect}`);
    assert.ok(Math.abs(aspectOf(r.camera) - w / h) < 1e-6, `title projection ${aspectOf(r.camera)}`);
    // title closes
    r._titleScreenEl = { classList: { contains: () => true }, dataset: {} };
    Renderer3D.prototype.applyTitleFraming.call(r);
    assert.equal(r.camera.view?.enabled ?? false, false);
    assert.ok(Math.abs(r.camera.aspect - w / h) < 1e-6, `driving aspect ${r.camera.aspect}`);
    assert.ok(Math.abs(aspectOf(r.camera) - w / h) < 1e-6, `driving projection ${aspectOf(r.camera)}`);
  });
}

test('a rotation while the title is up keeps the right shape', () => {
  globalThis.window = Object.assign(globalThis.window || {}, { innerWidth: 412, innerHeight: 785 });
  const r = fakeRenderer(412, 785, true);
  Renderer3D.prototype.resize.call(r);
  Renderer3D.prototype.applyTitleFraming.call(r);
  globalThis.window.innerWidth = 844; globalThis.window.innerHeight = 390;
  r.canvas.getBoundingClientRect = () => ({ width: 844, height: 390 });
  Renderer3D.prototype.resize.call(r);
  Renderer3D.prototype.applyTitleFraming.call(r);
  assert.ok(Math.abs(aspectOf(r.camera) - 844 / 390) < 1e-6);
});

test('no other code sets a square view offset', () => {
  for (const f of ['js/renderer3d.js']) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), /setViewOffset\(1,\s*1,/);
  }
});
