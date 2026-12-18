// Lets Node tests resolve `import 'three'` and `three/addons/...` locally (the same three.js the browser import map names),
// and gives them the small browser event shim.
import { register } from 'node:module';
import './node-browser-shim.mjs';
register('./three-resolver.mjs', import.meta.url);
