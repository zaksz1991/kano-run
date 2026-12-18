import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// A tiny localStorage, set before the module loads (the module reads it lazily, never at import time).
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
const ui = await import('../js/KanoSponsoredRoutesUi.js');
const src = readFileSync(new URL('../js/KanoSponsoredRoutesUi.js', import.meta.url), 'utf8');
const QUEUE = 'kano-run-challenge-queue-v1';
const game = { driver: { name: 'Ruffneck' }, s: { score: 3500, distance: 4.2, elapsed: 94.4, dialect: 'hausa' } };
const queued = () => JSON.parse(store.get(QUEUE) || '[]');

test('a finished challenge becomes a plain, valid board entry', () => {
  store.clear();
  store.set('kano.player.handle', 'Hassan <b>K</b>');
  const body = ui.buildSubmission(game, 'zoo-road');
  assert.equal(body.challenge, 'zoo-road');
  assert.equal(body.mode, 'career');
  assert.equal(body.tribe, 'hausa');
  assert.equal(body.score, 3500);
  assert.equal(body.seconds, 94);
  assert.equal(body.displayName, 'Hassan bKb', 'markup characters are stripped from the name');
  assert.match(body.sessionId, /^[a-f0-9-]{16,64}$/i);
  assert.notEqual(body.runId, ui.buildSubmission(game, 'zoo-road').runId, 'each run has its own id');
  assert.equal(body.sessionId, ui.buildSubmission(game, 'zoo-road').sessionId, 'the phone keeps one session id');
});

test('no saved name: a neutral driver name, never empty', () => {
  store.clear();
  assert.match(ui.buildSubmission(game, 'sabon-gari').displayName, /^Kano Driver [A-F0-9]{4}$/);
});

test('sent once when the server accepts, kept when it is busy or down, dropped when it refuses for good', async () => {
  store.clear();
  const calls = [];
  const answer = (status) => { globalThis.fetch = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { status, ok: status < 300, json: async () => ({}) }; }; };

  store.set(QUEUE, JSON.stringify([ui.buildSubmission(game, 'zoo-road')]));
  answer(200); await ui.flushSubmissions();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/leaderboard');
  assert.equal(calls[0].body.challenge, 'zoo-road');
  assert.equal(queued().length, 0, 'accepted: removed');

  store.set(QUEUE, JSON.stringify([ui.buildSubmission(game, 'zoo-road')]));
  answer(503); await ui.flushSubmissions();
  assert.equal(queued().length, 1, 'server busy or not set up yet: kept for later');
  answer(429); await ui.flushSubmissions();
  assert.equal(queued().length, 1, 'rate limited: kept for later');

  globalThis.fetch = async () => { throw new Error('offline'); };
  await ui.flushSubmissions();
  assert.equal(queued().length, 1, 'offline: kept for later');

  answer(422); await ui.flushSubmissions();
  assert.equal(queued().length, 0, 'refused as implausible: dropped, not retried forever');
});

test('the queue is capped and the older global-board script is not pulled in', () => {
  assert.match(src, /\.slice\(-10\)/, 'at most 10 waiting scores');
  assert.doesNotMatch(src, /^\s*(import|export)[^\n]*(GlobalLeaderboardBridge|KanoCloudSave)|import\([^)]*(GlobalLeaderboardBridge|KanoCloudSave)/m, 'the unfinished cloud sign-in panel is not loaded');
  assert.match(src, /void flushSubmissions\(\)/, 'waiting scores are sent again on start and when the phone is back online');
});
