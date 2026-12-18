import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const threeUrl = pathToFileURL(join(here, '..', 'vendor', 'three.module.js')).href;
const ADDONS = 'three/addons/';

// `three` -> the copy in vendor/ (what the browser import map points at, but local), and `three/addons/<file>` -> the
// Node-only copies in tests/node-three/ (the browser takes those from the CDN).
export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'three') return { url: threeUrl, shortCircuit: true };
  if (specifier.startsWith(ADDONS)) {
    const file = join(here, 'node-three', specifier.slice(ADDONS.length));
    if (existsSync(file)) return { url: pathToFileURL(file).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
