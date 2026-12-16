import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync('css/kano-title-screen.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const renderer = readFileSync('js/renderer3d.js', 'utf8');

function block(source, header) {
  const start = source.indexOf(header);
  assert.ok(start >= 0, `missing ${header}`);
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('unbalanced');
}

const land = block(css, '@media (orientation: landscape) and (max-height: 520px)');

test('phone held sideways: panel on the right, logo left, tabs under the road', () => {
  assert.match(land, /\.start-card\s*\{[^}]*padding:[^;]*max\(54%, calc\(100% - 400px\)\)/s, 'the card leaves a left region for the street');
  assert.match(land, /\.start-card > h1\s*\{[^}]*position:\s*absolute/s, 'logo is pinned top-left');
  assert.match(land, /#kano-start-tabs\s*\{[^}]*width:\s*calc\(max\(54%, 100% - 400px\) - 24px\)/s, 'tab bar fits inside the left region');
  assert.match(land, /#kano-start-tabs\s*\{[^}]*transform:\s*none/s);
  assert.match(land, /\.kano-legal\s*\{\s*display:\s*none/s, 'legal row does not take panel height');
});

test('tab bar is fixed so the scrolling pages cannot carry it off screen', () => {
  assert.match(css, /#kano-start-tabs\s*\{\s*position:\s*fixed !important/);
});

test('the in-game tiles are hidden while People, Life & Career or Garage is open', () => {
  assert.match(css, /body:has\(#social-drama-screen:not\(\.hidden\), #kano-life-career-screen:not\(\.hidden\), #garage-screen:not\(\.hidden\)\) #kano-compact-driving-hud\s*\{\s*visibility:\s*hidden !important/);
});

test('title camera moves the keke into the left region on a sideways phone', () => {
  assert.match(renderer, /const sideways = onTitle && vw > vh && vh <= 520;/);
  assert.match(renderer, /const shift = sideways \? 0\.2 : 0;/);
  assert.match(renderer, /setViewOffset\(width, height, shift \* width, lift \* height, width, height\)/);
});
