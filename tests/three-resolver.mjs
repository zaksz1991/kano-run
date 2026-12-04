import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const threeUrl = pathToFileURL(join(here, '..', 'vendor', 'three.module.js')).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'three') return { url: threeUrl, shortCircuit: true };
  return nextResolve(specifier, context);
}
