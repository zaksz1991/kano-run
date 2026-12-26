import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as core from '../js/KanoAnalyticsCore.mjs';
import { createAnalytics } from '../js/KanoAnalytics.js';
import { EVENT_SCHEMA, validateEvent, validateBatch, MAX_BATCH } from '../api/_analytics-schema.js';
import handler, { lagosDay as serverLagosDay } from '../api/event.js';
import { summarize, formatReport, parseField, shareAtLeast, medianBucket } from '../scripts/analytics-report.mjs';
import { startupFiles } from '../scripts/generate-preload.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

/* ---------- buckets ---------- */

test('every number is put in the bucket the report expects (boundaries included)', () => {
  assert.equal(core.fpsBucket(14.9), '<15');
  assert.equal(core.fpsBucket(15), '15-29');
  assert.equal(core.fpsBucket(29.99), '15-29');
  assert.equal(core.fpsBucket(30), '30-44');
  assert.equal(core.fpsBucket(45), '45-59');
  assert.equal(core.fpsBucket(60), '60+');
  assert.equal(core.fpsBucket(144), '60+');
  assert.equal(core.secondsBucket(0), '<30');
  assert.equal(core.secondsBucket(30), '30-60');
  assert.equal(core.secondsBucket(599), '300-600');
  assert.equal(core.secondsBucket(3600), '600+');
  assert.equal(core.dropsBucket(0), '0');
  assert.equal(core.dropsBucket(2), '1-2');
  assert.equal(core.dropsBucket(3), '3-5');
  assert.equal(core.dropsBucket(10), '6-10');
  assert.equal(core.dropsBucket(11), '11+');
  assert.equal(core.lcpBucket(2499), '<2.5s');
  assert.equal(core.lcpBucket(2500), '2.5-4s');
  assert.equal(core.lcpBucket(20000), '15s+');
  assert.equal(core.clsBucket(0.0999), '<0.1');
  assert.equal(core.clsBucket(0.1), '0.1-0.25');
  assert.equal(core.clsBucket(0.3), '0.25+');
  assert.equal(core.loadBucket(4999), '<5s');
  assert.equal(core.loadBucket(150000), '120s+');
  assert.equal(core.streakBucket(0), '0');
  assert.equal(core.streakBucket(3), '2-3');
  assert.equal(core.streakBucket(14), '14+');
  assert.equal(core.countBucket(0), '0');
  assert.equal(core.countBucket(4), '2-5');
  assert.equal(core.countBucket(99), '6+');
});

test('a missing or broken number counts as the smallest bucket, never a wrong large one', () => {
  for (const f of [core.fpsBucket, core.secondsBucket, core.dropsBucket, core.lcpBucket, core.loadBucket, core.streakBucket]) {
    assert.equal(f(undefined), f(0), String(f));
    assert.equal(f(NaN), f(0), String(f));
  }
});

test('unknown words become "unknown", unknown modes become career', () => {
  assert.equal(core.netBucket('5g'), 'unknown');
  assert.equal(core.netBucket(undefined), 'unknown');
  assert.equal(core.gfxBucket('ultra-mega'), 'unknown');
  assert.equal(core.modeBucket('<script>'), 'career');
});

/* ---------- the browser and the server agree ---------- */

const sweep = (from, to, step) => { const out = []; for (let x = from; x <= to; x += step) out.push(x); return out; };
const valuesOf = (fn, inputs) => [...new Set(inputs.map(fn))].sort();

test('the browser can produce exactly the values the server accepts, no more and no fewer', () => {
  const same = (got, want, label) => assert.deepEqual(got, [...want].sort(), label);
  same(valuesOf(core.fpsBucket, sweep(0, 200, 0.5)), EVENT_SCHEMA.perf.fps, 'fps');
  same(valuesOf(core.secondsBucket, sweep(0, 4000, 1)), EVENT_SCHEMA.run_end.secs, 'secs');
  same(valuesOf(core.dropsBucket, sweep(0, 40, 1)), EVENT_SCHEMA.run_end.drops, 'drops');
  same(valuesOf(core.lcpBucket, sweep(0, 40000, 10)), EVENT_SCHEMA.vitals.lcp, 'lcp');
  same(valuesOf(core.clsBucket, sweep(0, 1, 0.005)), EVENT_SCHEMA.vitals.cls, 'cls');
  same(valuesOf(core.loadBucket, sweep(0, 300000, 100)), EVENT_SCHEMA.first_playable.t, 't');
  same(valuesOf(core.streakBucket, sweep(0, 400, 1)), EVENT_SCHEMA.session_start.streak, 'streak');
  same(valuesOf(core.countBucket, sweep(0, 60, 1)), EVENT_SCHEMA.errors.js, 'errors');
  same([...new Set(core.MODES)].sort(), EVENT_SCHEMA.run_start.mode, 'modes');
});

test('every event the browser builds passes the server check', () => {
  const made = [];
  for (const age of [0, 1, 7, 30, 90, 500, -4]) for (const device of ['phone', 'desktop']) for (const gfx of ['low', 'medium', 'high', 'ultra', undefined, 'x']) {
    made.push(core.sessionStart({ age, device, gfx, a11y: age % 2 === 0, net: ['4g', '3g', undefined, 'wifi'][Math.abs(age) % 4], streak: age }));
    made.push(core.perf({ fps: age * 2, device, gfx }));
    made.push(core.vitals({ lcp: age * 900, cls: age / 50, device }));
    made.push(core.firstPlayable({ ms: age * 2500, device, net: '4g' }));
  }
  for (const mode of [...core.MODES, 'nonsense', undefined]) {
    made.push(core.runStart({ mode }));
    made.push(core.runEnd({ mode, drops: 4, seconds: 200 }));
  }
  made.push(core.errors({ js: 0, res: 9 }));
  for (const ev of made) assert.ok(validateEvent(ev), JSON.stringify(ev));
});

test('the server refuses anything that is not on its list', () => {
  const ok = core.runEnd({ mode: 'career', drops: 3, seconds: 100 });
  assert.equal(validateEvent(ok), 'run_end|mode=career|drops=3-5|secs=60-120');
  const bad = [
    null, 'run_end', {}, { e: 'run_end' }, { e: 'run_end', p: null },
    { e: 'unknown', p: {} },
    { e: '__proto__', p: {} }, { e: 'constructor', p: {} }, { e: 'toString', p: {} },
    { e: 'run_end', p: { mode: 'career', drops: '3-5' } },
    { e: 'run_end', p: { mode: 'career', drops: '3-5', secs: '999' } },
    { e: 'run_end', p: { mode: 'career|x=1', drops: '3-5', secs: '60-120' } },
    { e: 'run_end', p: { mode: 5, drops: '3-5', secs: '60-120' } },
    { e: 'session_start', p: { age: 1.5, device: 'phone', gfx: 'low', a11y: 'none', net: '4g', streak: '0' } },
    { e: 'session_start', p: { age: 91, device: 'phone', gfx: 'low', a11y: 'none', net: '4g', streak: '0' } },
    { e: 'session_start', p: { age: '3', device: 'phone', gfx: 'low', a11y: 'none', net: '4g', streak: '0' } },
  ];
  for (const b of bad) assert.equal(validateEvent(b), null, JSON.stringify(b));
});

test('extra properties are dropped, so nothing else can be smuggled into storage', () => {
  const field = validateEvent({ e: 'run_start', p: { mode: 'career', name: 'Musa', id: 'abc-123' } });
  assert.equal(field, 'run_start|mode=career');
});

test('a batch must be version 1 and hold between 1 and 20 events', () => {
  const ev = core.runStart({ mode: 'fuel' });
  assert.equal(validateBatch(null), null);
  assert.equal(validateBatch({ v: 2, ev: [ev] }), null);
  assert.equal(validateBatch({ v: 1, ev: 'x' }), null);
  assert.equal(validateBatch({ v: 1, ev: [] }), null);
  assert.equal(validateBatch({ v: 1, ev: Array(MAX_BATCH + 1).fill(ev) }), null);
  assert.equal(validateBatch({ v: 1, ev: Array(MAX_BATCH).fill(ev) }).length, MAX_BATCH);
  assert.deepEqual(validateBatch({ v: 1, ev: [ev, { e: 'nope', p: {} }, ev] }), ['run_start|mode=fuel', 'run_start|mode=fuel']);
});

/* ---------- days, privacy signals, device ---------- */

test('Nigerian calendar day (UTC+1) and days since first visit', () => {
  assert.equal(core.lagosDay(Date.parse('2026-12-26T23:30:00Z')), '2026-12-27');
  assert.equal(core.lagosDay(Date.parse('2026-12-26T22:59:00Z')), '2026-12-26');
  assert.equal(serverLagosDay(Date.parse('2026-12-26T23:30:00Z')), '2026-12-27');
  assert.equal(core.ageDays('2026-12-26', '2026-12-26'), 0);
  assert.equal(core.ageDays('2026-12-20', '2026-12-27'), 7);
  assert.equal(core.ageDays('2026-01-01', '2026-12-27'), 90);
  assert.equal(core.ageDays('2026-12-30', '2026-12-27'), 0);
  assert.equal(core.ageDays('garbage', '2026-12-27'), 0);
});

test('nothing is reported when the player or the browser says no', () => {
  assert.equal(core.shouldTrack({}), true);
  assert.equal(core.shouldTrack({ optOut: true }), false);
  assert.equal(core.shouldTrack({ dnt: true }), false);
  assert.equal(core.shouldTrack({ gpc: true }), false);
  assert.deepEqual(core.privacySignals({ doNotTrack: '1' }, {}), { dnt: true, gpc: false });
  assert.deepEqual(core.privacySignals({ doNotTrack: 'unspecified' }, { doNotTrack: '1' }), { dnt: true, gpc: false });
  assert.deepEqual(core.privacySignals({ globalPrivacyControl: true }, {}), { dnt: false, gpc: true });
  assert.deepEqual(core.privacySignals({ doNotTrack: '0' }, {}), { dnt: false, gpc: false });
});

test('saved state is read safely and holds only dates and the off switch', () => {
  assert.deepEqual(core.readState('{"first":"2026-12-01","last":"2026-12-05","off":true,"id":"abc"}'), { first: '2026-12-01', last: '2026-12-05', off: true });
  assert.deepEqual(core.readState('not json'), { first: '', last: '', off: false });
  assert.deepEqual(core.readState(null), { first: '', last: '', off: false });
  assert.deepEqual(core.readState('{"first":"yesterday","off":"yes"}'), { first: '', last: '', off: false });
});

test('a phone is a small touch screen', () => {
  assert.equal(core.deviceBucket({ width: 412, height: 800, coarse: true }), 'phone');
  assert.equal(core.deviceBucket({ width: 1280, height: 800, coarse: false }), 'desktop');
  assert.equal(core.deviceBucket({ width: 1280, height: 800, coarse: true }), 'desktop');
  assert.equal(core.deviceBucket({ width: 768, height: 1024, coarse: true }), 'desktop', 'a tablet counts with the larger screens');
  assert.equal(core.deviceBucket({ width: 915, height: 412, coarse: true }), 'phone', 'a phone held sideways');
});

/* ---------- the browser side, with a pretend page ---------- */

function fakePage({ stored = null, dnt = false, gpc = false, game = null, now = Date.parse('2026-12-26T10:00:00Z'), kekeDone = true } = {}) {
  const store = new Map(stored ? [['kano.analytics.v1', stored]] : []);
  const sent = [];
  const timers = [];
  const rafs = [];
  let clock = now;
  let perfClock = 12_000;
  const doc = {
    hidden: false,
    documentElement: { getAttributeNames: () => doc.attrs },
    attrs: ['lang'],
    listeners: {},
    addEventListener(name, fn) { (doc.listeners[name] ||= []).push(fn); },
    removeEventListener(name, fn) { doc.listeners[name] = (doc.listeners[name] || []).filter((f) => f !== fn); },
  };
  const win = {
    kanoGame: game, __kanoKekeState: () => ({ done: kekeDone }), __kanoErr: { js: 0, res: 0 },
    kanoGraphics: { preset: 'medium' }, innerWidth: 412, innerHeight: 800,
    matchMedia: () => ({ matches: true }),
    listeners: {},
    addEventListener(name, fn) { (win.listeners[name] ||= []).push(fn); },
    setInterval: () => 0,
  };
  const env = {
    storage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, v); } },
    navigator: { doNotTrack: dnt ? '1' : null, globalPrivacyControl: gpc, connection: { effectiveType: '3g' } },
    window: win, document: doc,
    now: () => clock, perfNow: () => perfClock,
    send: (body, beacon) => sent.push({ body: JSON.parse(body), beacon }),
    raf: (fn) => rafs.push(fn),
    setTimeout: (fn, ms) => timers.push({ fn, ms }),
  };
  return { env, store, sent, timers, rafs, win, doc, advance: (ms) => { clock += ms; perfClock += ms; } };
}
const playingGame = (extra = {}) => ({ state: 'PLAY', mode: 'timeAttack', s: { runStartedAt: 1000, drops: 0, runEnded: false }, ...extra });

test('the first visit reports one session, "age 0", the keke arriving, and remembers only dates', () => {
  const page = fakePage();
  const a = createAnalytics(page.env);
  a.tick();
  assert.deepEqual(a.peek().map((e) => e.e), ['session_start', 'first_playable']);
  assert.deepEqual(a.peek()[0].p, { age: 0, device: 'phone', gfx: 'medium', a11y: 'none', net: '3g', streak: '0' });
  assert.equal(a.peek()[1].p.t, '5-15s');
  assert.deepEqual(JSON.parse(page.store.get('kano.analytics.v1')), { first: '2026-12-26', last: '2026-12-26', off: false });
  a.tick();
  assert.equal(a.peek().length, 2, 'a second look does not repeat anything');
});

test('coming back later reports how many days since the first visit; the same day twice reports once', () => {
  const day7 = fakePage({ stored: JSON.stringify({ first: '2026-12-19', last: '2026-12-25', off: false }) });
  const a = createAnalytics(day7.env);
  a.tick();
  assert.equal(a.peek()[0].p.age, 7);
  const same = fakePage({ stored: JSON.stringify({ first: '2026-12-26', last: '2026-12-26', off: false }) });
  const b = createAnalytics(same.env);
  b.tick();
  assert.equal(b.peek().some((e) => e.e === 'session_start'), false);
});

test('the daily streak and accessibility options only change which bucket is reported', () => {
  const page = fakePage();
  page.store.set('kano-life-save-v4', JSON.stringify({ daily: { streak: 9 }, money: 123456 }));
  page.doc.attrs = ['lang', 'data-a11y-cb'];
  const a = createAnalytics(page.env);
  a.tick();
  assert.equal(a.peek()[0].p.streak, '7-13');
  assert.equal(a.peek()[0].p.a11y, 'some');
  assert.ok(!JSON.stringify(a.peek()).includes('123456'), 'no money, no save data');
});

test('Do Not Track and Global Privacy Control switch everything off', () => {
  for (const flags of [{ dnt: true }, { gpc: true }]) {
    const page = fakePage({ ...flags, game: playingGame() });
    const a = createAnalytics(page.env);
    a.tick(); a.tick();
    a.flush();
    assert.equal(a.enabled, false);
    assert.equal(a.browserOptOut, true);
    assert.equal(a.peek().length, 0);
    assert.equal(page.sent.length, 0);
    assert.equal(page.store.has('kano.analytics.v1'), false, 'nothing is even stored');
  }
});

test('the player can switch it off: the queue is emptied, nothing more is sent, and the choice is kept', () => {
  const page = fakePage({ game: playingGame() });
  const a = createAnalytics(page.env);
  a.tick();
  assert.ok(a.peek().length > 0);
  a.optOut();
  assert.equal(a.peek().length, 0);
  assert.equal(a.playerChoice, 'off');
  a.tick(); a.flush();
  assert.equal(page.sent.length, 0);
  assert.equal(JSON.parse(page.store.get('kano.analytics.v1')).off, true);
  const later = createAnalytics(fakePage({ stored: page.store.get('kano.analytics.v1') }).env);
  later.tick();
  assert.equal(later.enabled, false, 'still off next visit');
  a.optIn();
  assert.equal(a.enabled, true);
});

test('a run is reported once when it starts and once when it ends, with bucketed numbers', () => {
  const page = fakePage();
  const game = { state: 'PLAY', mode: 'timeAttack', s: { runStartedAt: page.env.now(), drops: 0, runEnded: false } };
  page.win.kanoGame = game;
  const a = createAnalytics(page.env);
  a.tick();
  a.tick();
  assert.equal(a.peek().filter((e) => e.e === 'run_start').length, 1);
  assert.deepEqual(a.peek().find((e) => e.e === 'run_start').p, { mode: 'timeAttack' });
  assert.equal(page.timers.length, 1, 'the first speed check is booked');
  assert.equal(page.timers[0].ms, 15_000);
  page.advance(95_000);
  game.state = 'OVER'; game.s.runEnded = true; game.s.drops = 4;
  a.tick(); a.tick();
  const ends = a.peek().filter((e) => e.e === 'run_end');
  assert.equal(ends.length, 1);
  assert.deepEqual(ends[0].p, { mode: 'timeAttack', drops: '3-5', secs: '60-120' });
  // the next run is counted separately
  page.advance(10_000);
  game.state = 'PLAY'; game.mode = 'fuel'; game.s = { runStartedAt: page.env.now(), drops: 0, runEnded: false };
  a.tick();
  assert.deepEqual(a.peek().filter((e) => e.e === 'run_start').map((e) => e.p.mode), ['timeAttack', 'fuel']);
  assert.equal(page.timers.length, 1, 'the speed checks are booked once per visit, not once per run');
});

test('the keke arrival is reported only once it has really arrived', () => {
  const page = fakePage({ kekeDone: false });
  const a = createAnalytics(page.env);
  a.tick();
  assert.equal(a.peek().some((e) => e.e === 'first_playable'), false);
  page.win.__kanoKekeState = () => ({ done: true });
  a.tick();
  assert.equal(a.peek().filter((e) => e.e === 'first_playable').length, 1);
});

test('frames per second are measured for a few seconds of real driving, and spoiled by pausing or hiding', () => {
  const game = playingGame();
  const page = fakePage({ game });
  const a = createAnalytics(page.env);
  a.takeWindow();
  assert.equal(page.rafs.length, 1);
  // 6.1 seconds at 31 frames a second
  let t = 0;
  for (let i = 0; i < 400 && page.rafs.length; i += 1) { const fn = page.rafs.shift(); t += 1000 / 31; fn(t); }
  const sample = a.peek().find((e) => e.e === 'perf');
  assert.ok(sample, 'a perf event was made');
  assert.equal(sample.p.fps, '30-44');
  assert.deepEqual(Object.keys(sample.p), ['fps', 'device', 'gfx']);
  assert.equal(page.timers.at(-1).ms, 40_000, 'the next check is booked 40 s later');

  const paused = fakePage({ game: playingGame() });
  const b = createAnalytics(paused.env);
  b.takeWindow();
  paused.rafs.shift()(0); paused.rafs.shift()(16);
  paused.win.kanoGame.state = 'MENU';
  paused.rafs.shift()(32);
  paused.rafs.splice(0);
  assert.equal(b.peek().some((e) => e.e === 'perf'), false, 'a paused game is not counted');

  const hidden = fakePage({ game: playingGame() });
  const c = createAnalytics(hidden.env);
  hidden.doc.hidden = true;
  c.takeWindow();
  assert.equal(hidden.rafs.length, 0, 'nothing is measured while the tab is hidden');
});

test('at most six speed samples are taken in one visit', () => {
  const game = playingGame();
  const page = fakePage({ game });
  const a = createAnalytics(page.env);
  for (let k = 0; k < 9; k += 1) {
    a.takeWindow();
    let t = 0;
    while (page.rafs.length) { const fn = page.rafs.shift(); t += 100; fn(t); }
  }
  assert.equal(a.peek().filter((e) => e.e === 'perf').length, 6);
});

test('error counts are sent as a number bucket, never as text, and only when there were errors', () => {
  const page = fakePage();
  const a = createAnalytics(page.env);
  a.start();
  page.win.__kanoErr = { js: 3, res: 0 };
  page.doc.hidden = true;
  for (const fn of page.doc.listeners.visibilitychange || []) fn();
  const body = page.sent.at(-1);
  assert.equal(body.beacon, true, 'sent with sendBeacon when the tab is hidden');
  const err = body.body.ev.find((e) => e.e === 'errors');
  assert.deepEqual(err, { e: 'errors', p: { js: '2-5', res: '0' } });
  assert.ok(validateBatch(body.body));
  const clean = fakePage();
  const b = createAnalytics(clean.env);
  b.start();
  clean.doc.hidden = true;
  for (const fn of clean.doc.listeners.visibilitychange || []) fn();
  assert.equal(clean.sent.flatMap((s) => s.body.ev).some((e) => e.e === 'errors'), false, 'a clean visit sends no error event');
});

test('what is sent is a valid batch of at most 20 events, as plain text JSON the server accepts', () => {
  const page = fakePage({ game: playingGame() });
  const a = createAnalytics(page.env);
  a.tick();
  for (let i = 0; i < 25; i += 1) { page.win.kanoGame.s = { runStartedAt: 5000 + i, drops: i, runEnded: false }; page.win.kanoGame.state = 'PLAY'; a.tick(); }
  a.flush();
  assert.ok(page.sent.length >= 1);
  for (const { body } of page.sent) {
    assert.ok(body.ev.length <= 20);
    assert.ok(validateBatch(body), 'the server accepts it');
    assert.ok(body.ev.every((e) => validateEvent(e)));
  }
});

test('private browsing (storage that throws) never breaks the game', () => {
  const page = fakePage();
  page.env.storage = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
  const a = createAnalytics(page.env);
  assert.doesNotThrow(() => { a.tick(); a.optOut(); a.optIn(); });
});

/* ---------- the server ---------- */

function call(handlerFn, { method = 'POST', body, headers = {}, url = '/api/event' } = {}) {
  const res = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b || ''; } };
  return Promise.resolve(handlerFn({ method, body, headers: { host: 'kano-run.vercel.app', ...headers }, url }, res)).then(() => res);
}
const goodBody = () => JSON.stringify({ v: 1, ev: [core.runStart({ mode: 'career' }), core.perf({ fps: 31, device: 'phone', gfx: 'low' })] });

async function withRedis(fn, { configured = true, fail = false, rate = 1, hgetall = [] } = {}) {
  const saved = { fetch: globalThis.fetch, url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN };
  const calls = [];
  if (configured) { process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example'; process.env.UPSTASH_REDIS_REST_TOKEN = 'tok'; } else { delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN; }
  globalThis.fetch = async (url, init) => {
    const commands = JSON.parse(init.body);
    calls.push({ url, auth: init.headers.Authorization, commands });
    if (fail) return { ok: false, json: async () => [] };
    return { ok: true, json: async () => commands.map((c) => (c[0] === 'INCR' ? { result: rate } : c[0] === 'HGETALL' ? { result: hgetall.shift() || [] } : { result: 1 })) };
  };
  try { return await fn(calls); } finally {
    globalThis.fetch = saved.fetch;
    for (const [k, v] of [['UPSTASH_REDIS_REST_URL', saved.url], ['UPSTASH_REDIS_REST_TOKEN', saved.token]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

test('a valid batch is counted per day, per field, and nothing else is stored', async () => {
  await withRedis(async (calls) => {
    const res = await call(handler, { body: goodBody(), headers: { 'x-forwarded-for': '41.58.1.2', 'user-agent': 'Mozilla/5.0 Secret', origin: 'https://kano-run.vercel.app' } });
    assert.equal(res.statusCode, 204);
    assert.equal(res.headers['x-kano-analytics'], 'stored');
    const writes = calls.at(-1).commands;
    assert.deepEqual(writes.slice(0, 2).map((c) => c[0]), ['HINCRBY', 'HINCRBY']);
    assert.deepEqual(writes.slice(0, 2).map((c) => c[2]), ['run_start|mode=career', 'perf|fps=30-44|device=phone|gfx=low']);
    assert.match(writes[0][1], /^kano-an:v1:\d{4}-\d{2}-\d{2}$/);
    assert.equal(writes.at(-1)[0], 'EXPIRE');
    const everything = JSON.stringify(calls);
    assert.ok(!everything.includes('41.58.1.2'), 'the IP address is never stored');
    assert.ok(!everything.includes('Secret') && !everything.includes('Mozilla'), 'the user agent is never stored');
  });
});

test('the rate limit works on a one-way hash of the address', async () => {
  await withRedis(async (calls) => {
    await call(handler, { body: goodBody(), headers: { 'x-forwarded-for': '41.58.1.2' } });
    const rateKey = calls[0].commands[0][1];
    assert.match(rateKey, /^kano-an:v1:rate:[a-f0-9]{24}$/);
    assert.deepEqual(calls[0].commands[1], ['EXPIRE', rateKey, '60']);
  });
  await withRedis(async () => {
    const res = await call(handler, { body: goodBody() });
    assert.equal(res.statusCode, 429);
    assert.equal(res.headers['retry-after'], '60');
  }, { rate: 41 });
});

test('without storage set up it still answers quietly, so a player never sees an error', async () => {
  await withRedis(async (calls) => {
    const res = await call(handler, { body: goodBody() });
    assert.equal(res.statusCode, 204);
    assert.equal(res.headers['x-kano-analytics'], 'not-configured');
    assert.equal(calls.length, 0);
  }, { configured: false });
  await withRedis(async () => {
    const res = await call(handler, { body: goodBody() });
    assert.equal(res.statusCode, 204);
    assert.equal(res.headers['x-kano-analytics'], 'dropped');
  }, { fail: true });
});

test('wrong origin, wrong method and bad bodies are refused; the site\'s own domain is always allowed', async () => {
  await withRedis(async () => {
    assert.equal((await call(handler, { body: goodBody(), headers: { origin: 'https://evil.example' } })).statusCode, 403);
    assert.equal((await call(handler, { body: goodBody(), headers: { origin: 'https://my-domain.ng', host: 'my-domain.ng' } })).statusCode, 204);
    assert.equal((await call(handler, { body: goodBody(), headers: { origin: 'https://kano-run.vercel.app' } })).statusCode, 204);
    assert.equal((await call(handler, { body: 'not json' })).statusCode, 400);
    assert.equal((await call(handler, { body: JSON.stringify({ v: 1, ev: [] }) })).statusCode, 400);
    assert.equal((await call(handler, { body: 'x'.repeat(5000) })).statusCode, 400);
    assert.equal((await call(handler, { body: JSON.parse(goodBody()) })).statusCode, 204, 'an already-parsed JSON body works too');
    const put = await call(handler, { method: 'PUT', body: goodBody() });
    assert.equal(put.statusCode, 405);
    assert.equal(put.headers.allow, 'GET, POST');
  });
});

test('the counts can only be read with the secret key', async () => {
  const saved = process.env.KANO_ANALYTICS_KEY;
  try {
    delete process.env.KANO_ANALYTICS_KEY;
    assert.equal((await call(handler, { method: 'GET' })).statusCode, 401, 'no key set on the server: nobody can read');
    assert.equal((await call(handler, { method: 'GET', headers: { authorization: 'Bearer ' } })).statusCode, 401);
    process.env.KANO_ANALYTICS_KEY = 'secret-key-123';
    assert.equal((await call(handler, { method: 'GET' })).statusCode, 401);
    assert.equal((await call(handler, { method: 'GET', headers: { authorization: 'Bearer wrong' } })).statusCode, 401);
    await withRedis(async (calls) => {
      const res = await call(handler, { method: 'GET', url: '/api/event?days=2&to=2026-12-26', headers: { authorization: 'Bearer secret-key-123' } });
      assert.equal(res.statusCode, 200);
      const json = JSON.parse(res.body);
      assert.deepEqual(json.days, { '2026-12-26': { 'run_start|mode=career': 4, 'perf|fps=30-44|device=phone|gfx=low': 2 } });
      assert.deepEqual(calls[0].commands.map((c) => c[1]), ['kano-an:v1:2026-12-26', 'kano-an:v1:2026-12-25']);
      const big = await call(handler, { method: 'GET', url: '/api/event?days=5000', headers: { authorization: 'Bearer secret-key-123' } });
      assert.equal(calls.at(-1).commands.length, 100, 'at most 100 days');
      assert.equal(big.statusCode, 200);
    }, { hgetall: [['run_start|mode=career', '4', 'perf|fps=30-44|device=phone|gfx=low', '2'], []] });
  } finally { if (saved === undefined) delete process.env.KANO_ANALYTICS_KEY; else process.env.KANO_ANALYTICS_KEY = saved; }
});

/* ---------- the report ---------- */

function sample() {
  const s = (age, device = 'phone', n = 1) => [`session_start|age=${age}|device=${device}|gfx=low|a11y=none|net=3g|streak=0`, n];
  return {
    '2026-12-01': Object.fromEntries([s(0, 'phone', 100), ['perf|fps=15-29|device=phone|gfx=low', 6], ['perf|fps=30-44|device=phone|gfx=low', 4], ['first_playable|t=15-30s|device=phone|net=3g', 60], ['first_playable|t=30-60s|device=phone|net=3g', 40]]),
    '2026-12-02': Object.fromEntries([s(0, 'phone', 50), s(1, 'phone', 30)]),
    '2026-12-08': Object.fromEntries([s(7, 'phone', 20), s(0, 'desktop', 10), ['run_start|mode=career', 7], ['run_end|mode=career|drops=3-5|secs=60-120', 5], ['errors|js=1|res=0', 2], ['vitals|lcp=8-15s|cls=<0.1|device=phone', 9]]),
  };
}

test('retention: browsers first seen on a day, counted again exactly N days later', () => {
  const s = summarize(sample());
  assert.deepEqual(s.retention.d1, { cohort: 150, returned: 30, rate: 0.2 }, 'day 12-01 and 12-02 cohorts, 12-02 and 12-03 returns');
  assert.equal(s.retention.d7.cohort, 100, 'only 12-01 is old enough to have a day 7 in the data');
  assert.equal(s.retention.d7.returned, 20);
  assert.equal(s.retention.d30.cohort, 0);
  assert.equal(s.retention.d30.rate, null, 'no data is not 0%');
  assert.equal(s.totals.sessions, 100 + 50 + 30 + 20 + 10);
  assert.equal(s.daily[2].newBrowsers, 10);
});

test('speed shares, medians and the whole report', () => {
  const s = summarize(sample());
  assert.equal(shareAtLeast(s.perf['phone/low'], 30), 0.4);
  assert.equal(shareAtLeast(s.perf['phone/low'], 45), 0);
  assert.equal(shareAtLeast({}, 30), null);
  assert.equal(medianBucket(s.firstPlayable, ['<5s', '5-15s', '15-30s', '30-60s', '60-120s', '120s+']), '15-30s');
  const md = formatReport(s);
  for (const part of ['# Kano Run: anonymous statistics report', '## Retention', '## Speed while driving', '## First load', '## Errors', 'phone/low', '40.0%', '20.0%']) assert.ok(md.includes(part), part);
  assert.ok(formatReport(summarize({})).includes('No data yet.'));
  assert.deepEqual(parseField('run_end|mode=career|drops=3-5'), { event: 'run_end', props: { mode: 'career', drops: '3-5' } });
});

/* ---------- what is shipped ---------- */

test('the browser code does not touch cookies, fingerprints or user-agent strings', () => {
  for (const file of ['js/KanoAnalytics.js', 'js/KanoAnalyticsCore.mjs', 'api/event.js', 'api/_analytics-schema.js']) {
    const src = read(file).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    for (const banned of [/document\.cookie/, /navigator\.userAgent/, /userAgentData/, /toDataURL/, /getImageData/, /deviceMemory/, /hardwareConcurrency/, /enumerateDevices/, /canvas/i, /fingerprint/i]) {
      assert.doesNotMatch(src, banned, `${file} must not use ${banned}`);
    }
  }
  const server = read('api/event.js').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.equal((server.match(/x-forwarded-for|x-real-ip/gi) || []).length, 2, 'the address is read in one place only, for the hash');
});

test('analytics loads after the keke arrives, not in the start-up download', () => {
  assert.ok(!startupFiles().some((f) => /KanoAnalytics/.test(f)));
  const html = read('index.html');
  assert.match(html, /stats\.src = '\/js\/KanoAnalytics\.js'/);
  assert.match(html, /window\.__kanoErr=\{js:0,res:0\}/);
});

test('the privacy page tells the truth about the statistics and how to switch them off', () => {
  const html = read('privacy.html');
  assert.doesNotMatch(html, /no analytics|do not run [^.]*analytics/i, 'the old "no analytics" promise is gone');
  assert.match(html, /anonymous (usage )?statistics/i);
  assert.match(html, /Do Not Track/i);
  assert.match(html, /Global Privacy Control/i);
  assert.match(html, /kano\.analytics\.v1/, 'the page can switch it off itself');
  assert.match(html, /Life &amp; Career|Life & Career/);
});

test('the endpoint matches the content security policy', () => {
  const config = JSON.parse(read('vercel.json'));
  const csp = config.headers.find((h) => h.source === '/(.*)').headers.find((h) => h.key === 'Content-Security-Policy').value;
  assert.match(csp, /connect-src 'self'/);
  assert.equal(core.ENDPOINT, '/api/event');
});

test('the /stats page is private, not in search, and draws text only', () => {
  const html = read('stats.html');
  assert.match(html, /<meta name="robots" content="noindex,nofollow"/);
  assert.doesNotMatch(html, /rel="canonical"|og:title/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, 'no inline script, so it works under the content security policy without exceptions');
  assert.match(html, /src="\/js\/KanoStatsPage\.js"/);
  assert.doesNotMatch(read('public/sitemap.xml'), /stats/);
  assert.doesNotMatch(read('public/robots.txt'), /stats/, 'robots.txt does not advertise the page');
  const page = read('js/KanoStatsPage.js').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.doesNotMatch(page, /innerHTML|insertAdjacentHTML|document\.write|localStorage/);
  assert.match(page, /sessionStorage/);
});

test('the report code runs in the browser as well as in Node, and both ways give the same answer', async () => {
  const shared = read('js/KanoAnalyticsReport.mjs');
  assert.doesNotMatch(shared, /from 'node:|require\(|process\./, 'no Node-only code, so the page can load it');
  const cli = await import('../scripts/analytics-report.mjs');
  const browser = await import('../js/KanoAnalyticsReport.mjs');
  assert.equal(cli.summarize, browser.summarize);
  assert.equal(cli.formatReport, browser.formatReport);
});
