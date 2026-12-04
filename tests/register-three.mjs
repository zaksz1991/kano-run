// Lets Node tests resolve `import 'three'` to the copy in vendor/, the same file the browser import map uses.
import { register } from 'node:module';
register('./three-resolver.mjs', import.meta.url);
