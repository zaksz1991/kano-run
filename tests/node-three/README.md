Node-only copies of the three.js add-ons the game imports as `three/addons/...` (three.js r170, MIT licence, headers kept in each file).
In the browser these come from the CDN named in index.html's import map. Node has no such map, so `tests/three-resolver.mjs`
points `three/addons/<path>` here and `three` at `vendor/three.module.js`. This folder is not deployed (see `.vercelignore`: /tests).
