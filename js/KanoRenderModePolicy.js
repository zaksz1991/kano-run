/**
 * Kano Run renderer policy. There is no 2D mode: if WebGL cannot start, the game shows a message and keeps
 * retrying 3D (js/main.js showNo3DMessage).
 */
export const WEBGL_UNAVAILABLE_CODE = 'KANO_WEBGL_UNAVAILABLE';

export function createWebGLUnavailableError() {
  const error = new Error('WebGL is unavailable in this browser or device.');
  error.name = 'KanoWebGLUnavailableError';
  error.code = WEBGL_UNAVAILABLE_CODE;
  return error;
}

export function isWebGLUnavailableError(error) {
  return error?.code === WEBGL_UNAVAILABLE_CODE;
}

/** Frame/render faults should recover the WebGL renderer, not switch modes. */
export function shouldRebuild3DAfterFrameError({
  renderMode = 'NONE',
  runtimeFailureCount = 0,
} = {}) {
  return renderMode === '3D' && Number(runtimeFailureCount) >= 2;
}
