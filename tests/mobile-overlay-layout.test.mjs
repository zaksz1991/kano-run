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

test('radio chip is placed under the day panel at every screen height, not at a percentage', () => {
  assert.match(css, /#kano-radio-hud \{ top: 202px !important; \}/);
  // the landscape rule that follows must still be able to move it up
  assert.ok(css.indexOf('#kano-radio-hud { top: 202px') < css.indexOf('#kano-radio-hud { top: 52px'));
});

test('background label and render badge never print over the title on wide screens', () => {
  assert.match(css, /\n\.sky-label, \.render-badge \{ display: none !important; \}/);
});

test('challenge card follows the pick-up card instead of a fixed top', () => {
  const guide = readFileSync(new URL('../js/KanoStopGuide.js', import.meta.url), 'utf8');
  assert.ok(guide.includes("getElementById('kano-hud-stack')"), 'reads the stack position');
  assert.ok(guide.includes('board.dataset.shown !== html'), 'does not rewrite unchanged text');
});

test('nothing prints over an open decision pop-up', () => {
  for (const sel of ['#kano-radio-hud', '#kano-chatter', '#kano-day-banner', '.kano-interaction-hint']) {
    assert.ok(css.includes(`body:has(#event-card:not(.hidden)) ${sel}`), `${sel} hidden while a pop-up is open`);
  }
});

test('pop-ups are compact on short portrait phones', () => {
  assert.match(css, /@media \(orientation: portrait\) and \(max-height: 740px\) \{\s*\.event-card \{ padding: 14px 16px !important; \}/);
  assert.match(css, /\.event-card \.kano-break-scene svg \{ height: 58px !important; \}/);
});
