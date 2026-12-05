import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../css/kano-responsive-upgrade.css', import.meta.url), 'utf8');

test('compact HUD leaves room for the pause/menu button', () => {
  assert.match(css, /#kano-compact-driving-hud \.kcdh-head \{ padding-right: 48px !important;/);
});

test('reverse label wraps instead of being cut off', () => {
  assert.match(css, /#drive-controls \.control\.reverse \{[^}]*white-space: normal !important;/);
});

test('landscape phones get a slim HUD strip and compact pop-ups', () => {
  const start = css.indexOf('@media (orientation: landscape) and (max-height: 520px)');
  assert.ok(start > 0, 'landscape block exists');
  const block = css.slice(start);
  for (const needle of ['#kano-compact-driving-hud', '#kano-radio-hud', '.kano-day-hud', '.event-card', '.kano-interaction-hint', '#kano-chatter', '#kano-day-banner']) {
    assert.ok(block.includes(needle), `${needle} handled in landscape`);
  }
});

test('time-of-day banner no longer shows the tall picture', () => {
  assert.match(css, /#kano-day-banner svg \{ display: none !important; \}/);
});

test('run report buttons sit in one compact row on landscape phones', () => {
  assert.match(css, /#over-screen \.over-panel > \.menu-actions \{\s*grid-template-columns: repeat\(4, minmax\(0, 1fr\)\) !important;/);
});

test('start screen uses two columns on landscape phones so START DRIVING is on screen', () => {
  assert.match(css, /#start-screen \.start-card \{[^}]*column-count: 2;/);
  assert.match(css, /#start-screen \.start-card > \.start-fields \{ break-before: column;/);
});

test('end-of-shift button moves clear of the hunger and fatigue bars on landscape phones', () => {
  assert.match(css, /#kano-end-shift \{ bottom: 100px !important;/);
});

test('flood rain slides on the GPU instead of repainting the screen every frame', async () => {
  const { readFileSync } = await import('node:fs');
  const game = readFileSync(new URL('../js/game.js', import.meta.url), 'utf8');
  const rain = game.slice(game.indexOf('showRain('), game.indexOf('rememberPeople()'));
  assert.ok(rain.includes('translate3d'), 'rain uses a transform animation');
  assert.ok(!rain.includes('background-position'), 'rain no longer animates background-position');
});
