import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createWebGLUnavailableError,
  isWebGLUnavailableError,
  shouldRebuild3DAfterFrameError,
} from '../js/KanoRenderModePolicy.js';

test('there is no way to ask for 2D any more', async () => {
  const policy = await import('../js/KanoRenderModePolicy.js');
  assert.equal(policy.canUse2D, undefined);
});

test('only a tagged no-WebGL probe error is classified as truly unavailable', () => {
  assert.equal(isWebGLUnavailableError(createWebGLUnavailableError()), true);
  assert.equal(isWebGLUnavailableError(new Error('renderer constructor failed')), false);
  assert.equal(isWebGLUnavailableError(Object.assign(new Error('context lost'), { code: 'KANO_WEBGL_TEMPORARILY_UNAVAILABLE' })), false);
});

test('a context or frame error after 3D is running asks for a 3D rebuild, not a mode change', () => {
  assert.equal(shouldRebuild3DAfterFrameError({ renderMode: '3D', runtimeFailureCount: 1 }), false);
  assert.equal(shouldRebuild3DAfterFrameError({ renderMode: '3D', runtimeFailureCount: 2 }), true);
  assert.equal(shouldRebuild3DAfterFrameError({ renderMode: 'NONE', runtimeFailureCount: 4 }), false);
});
