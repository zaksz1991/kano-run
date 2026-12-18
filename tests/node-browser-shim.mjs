// A small browser stand-in for Node tests. Game modules call window.addEventListener / window.dispatchEvent while they
// load (wallet updates, mission levels, settings). Node has EventTarget and CustomEvent but no global listeners, so
// tests that set `globalThis.window = globalThis` would crash at import. Loaded by register-three.mjs (npm test's --import).
const target = new EventTarget();
for (const name of ['addEventListener', 'removeEventListener', 'dispatchEvent']) {
  if (typeof globalThis[name] === 'function') continue;
  Object.defineProperty(globalThis, name, { value: target[name].bind(target), configurable: true, writable: true });
}
if (typeof globalThis.CustomEvent !== 'function') {
  globalThis.CustomEvent = class CustomEvent extends Event {
    constructor(type, init = {}) { super(type, init); this.detail = init.detail ?? null; }
  };
}
