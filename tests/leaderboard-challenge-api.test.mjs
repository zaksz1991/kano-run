import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SPONSORED_IDS } from '../js/KanoSponsoredRoutes.js';

process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example.test';
process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';
const { default: handler } = await import('../api/leaderboard.js');

function call({ method = 'GET', url = '/api/leaderboard', body } = {}) {
  const sent = [];
  globalThis.fetch = async (_url, init) => {
    const commands = JSON.parse(init.body);
    sent.push(...commands);
    return { ok: true, json: async () => commands.map((c) => ({ result: c[0] === 'ZREVRANGE' ? [] : 1 })) };
  };
  const res = { headers: {}, statusCode: 0, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b || ''; return this; } };
  const req = { method, url, headers: {}, body };
  return handler(req, res).then(() => ({ status: res.statusCode, json: res.body ? JSON.parse(res.body) : null, sent }));
}
const run = (extra = {}) => ({
  sessionId: 'a1b2c3d4-e5f6-4789-a1b2-c3d4e5f6a7b8', runId: crypto.randomUUID(), tribe: 'hausa', mode: 'career',
  score: 5200, distance: 2.4, seconds: 300, displayName: 'Tester', driver: 'RuffNeck', ...extra,
});
const zadds = (sent) => sent.filter((c) => c[0] === 'ZADD').map((c) => c[1]);

test('the server knows exactly the challenges the game has', () => {
  const src = readFileSync(new URL('../api/leaderboard.js', import.meta.url), 'utf8');
  const listed = /VALID_CHALLENGES = new Set\(\[([^\]]+)\]\)/.exec(src)[1].match(/'([a-z0-9-]+)'/g).map((x) => x.replace(/'/g, ''));
  assert.deepEqual(listed, SPONSORED_IDS);
});

test('a finished challenge is also stored on that challenge\'s own board', async () => {
  const r = await call({ method: 'POST', body: run({ challenge: 'zoo-road' }) });
  assert.equal(r.status, 201);
  const keys = zadds(r.sent);
  assert.equal(keys.length, 3);
  assert.ok(keys.some((k) => k.endsWith(':all')) && keys.some((k) => k.endsWith(':tribe:hausa')));
  assert.ok(keys.includes('kano-life:leaderboard:v1:challenge:zoo-road'));
  assert.equal(r.json.row.challenge, 'zoo-road');
  // each board is trimmed to its best 500
  assert.ok(r.sent.some((c) => c[0] === 'ZREMRANGEBYRANK' && c[1].endsWith(':challenge:zoo-road')));
});

test('a normal run, or an unknown challenge name, only goes to the usual boards', async () => {
  for (const body of [run(), run({ challenge: 'made-up' }), run({ challenge: '' }), run({ challenge: '../../all' })]) {
    const r = await call({ method: 'POST', body });
    assert.equal(r.status, 201);
    assert.equal(zadds(r.sent).length, 2);
    assert.equal(r.json.row.challenge, undefined);
  }
});

test('a challenge run still has to pass the same checks as any other score', async () => {
  const r = await call({ method: 'POST', body: run({ challenge: 'zoo-road', score: 9_000_000, seconds: 60 }) });
  assert.equal(r.status, 422);
  assert.equal(r.sent.length, 0);
});

test('a challenge board can be read; an unknown one cannot', async () => {
  const ok = await call({ url: '/api/leaderboard?board=challenge:sabon-gari&limit=5' });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.board, 'challenge:sabon-gari');
  assert.deepEqual(ok.sent[0].slice(0, 2), ['ZREVRANGE', 'kano-life:leaderboard:v1:challenge:sabon-gari']);
  for (const bad of ['challenge:nope', 'challenge:', 'challenge:../all', 'tribe:hausa']) {
    const r = await call({ url: `/api/leaderboard?board=${encodeURIComponent(bad)}` });
    assert.equal(r.status, 400, bad);
  }
  // the old boards are unchanged
  assert.equal((await call({ url: '/api/leaderboard?board=hausa' })).status, 200);
  assert.equal((await call({ url: '/api/leaderboard' })).json.board, 'all');
});
