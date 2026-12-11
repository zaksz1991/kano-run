import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../css/kano-title-screen.css', import.meta.url), 'utf8');

test('the title screen is the live 3D street, not a still picture or a second 3D window', () => {
  // The old menu fetched a still keke picture and then started a second WebGL context for an in-card stage. Both are gone:
  // the game's own renderer (already running behind the screen) is the backdrop.
  assert.doesNotMatch(html, /kano-life-keke-hero\.webp/);
  assert.doesNotMatch(html, /kano-keke-hero/);
  assert.doesNotMatch(main, /^import '\.\/KanoStartStage\.js';/m);
});

test('the title screen stylesheet is loaded after the other start-page styles and avoids blur', () => {
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(links[links.length - 1], '/css/kano-title-screen.css');
  assert.ok(links.indexOf('/css/kano-title-screen.css') > links.indexOf('/css/kano-responsive-upgrade.css'));
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /backdrop-filter|filter:\s*blur/, 'blur is too slow on low-end phones');
  assert.match(css, /#start-btn/);
});

test('every start-page control id and handler hook is still in the markup', () => {
  for (const id of ['start-btn', 'help-btn', 'route-select', 'driver-select', 'mode-select', 'daily-login-btn', 'garage-btn', 'life-career-btn']) {
    assert.ok(html.includes(`id="${id}"`), `${id} must stay`);
  }
});
