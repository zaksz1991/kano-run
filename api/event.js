// Anonymous game statistics: counts only.
//
//   POST /api/event   one batch of events from the browser (see api/_analytics-schema.js for exactly what is allowed)
//   GET  /api/event   the stored counts, only with `Authorization: Bearer <KANO_ANALYTICS_KEY>`
//
// What is stored: for each day, how many times each allowed event (with its allowed, bucketed
// properties) happened. No player ID, no IP address, no user agent, nothing a player typed.
// The IP address is used for one thing: a rate limit, as a one-way hash that is gone after 60 seconds
// (the same way api/leaderboard.js does it).
//
// Storage is Upstash Redis, with the same two environment variables as the leaderboard.
// Without them the endpoint still answers, drops the events, and says so in the `X-Kano-Analytics` header.
import { createHash, timingSafeEqual } from 'node:crypto';
import { validateBatch } from './_analytics-schema.js';

const KEY_PREFIX = 'kano-an:v1';
const KEEP_SECONDS = 100 * 24 * 3600;
const RATE_WINDOW_SECONDS = 60;
const MAX_REQUESTS_PER_WINDOW = 40;
const MAX_BODY_CHARS = 4096;
const MAX_READ_DAYS = 100;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function allowedOrigins() {
  const configured = String(process.env.KANO_ALLOWED_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean);
  return new Set(configured.length ? configured : ['https://kano-run.vercel.app', 'http://localhost:5173', 'http://127.0.0.1:5173']);
}

// A request from the site's own pages is always welcome, so a custom domain works without extra setup.
function originAllowed(req) {
  const origin = String(req.headers?.origin || '');
  if (!origin) return true;
  if (allowedOrigins().has(origin)) return true;
  try { return new URL(origin).host === String(req.headers?.host || ''); } catch { return false; }
}

function send(res, status, body, extra = {}) {
  res.statusCode = status;
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [name, value] of Object.entries(extra)) res.setHeader(name, value);
  if (body === null) return res.end();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.end(JSON.stringify(body));
}

function parseBody(req) {
  const raw = req.body;
  if (raw && typeof raw === 'object' && !Buffer.isBuffer(raw)) return raw;
  const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : raw;
  if (typeof text !== 'string' || text.length > MAX_BODY_CHARS) return null;
  try { return JSON.parse(text); } catch { return null; }
}

function redisCredentials() {
  const baseUrl = String(process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
  const token = String(process.env.UPSTASH_REDIS_REST_TOKEN || '');
  return baseUrl && token ? { baseUrl, token } : null;
}

async function pipeline(credentials, commands) {
  const response = await fetch(`${credentials.baseUrl}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${credentials.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(4500),
  });
  if (!response.ok) throw new Error('storage_unavailable');
  const results = await response.json();
  if (!Array.isArray(results) || results.some((r) => r?.error)) throw new Error('storage_error');
  return results;
}

// Nigeria is UTC+1 all year, and that is where the players are.
export const lagosDay = (now = Date.now()) => new Date(now + 3_600_000).toISOString().slice(0, 10);

function clientHash(req) {
  const forwarded = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = forwarded || String(req.headers?.['x-real-ip'] || 'unknown');
  return createHash('sha256').update(ip).digest('hex').slice(0, 24);
}

function keyMatches(given, expected) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(String(expected || ''));
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

async function record(req, res) {
  if (!originAllowed(req)) return send(res, 403, { ok: false, error: 'origin_not_allowed' });
  const batch = validateBatch(parseBody(req));
  if (!batch) return send(res, 400, { ok: false, error: 'invalid_batch' });
  const credentials = redisCredentials();
  // Nothing to store (or nowhere to store it): still a quiet success, so a player's console stays clean.
  if (!credentials || batch.length === 0) return send(res, 204, null, { 'X-Kano-Analytics': credentials ? 'empty' : 'not-configured' });
  try {
    const rateKey = `${KEY_PREFIX}:rate:${clientHash(req)}`;
    const rate = await pipeline(credentials, [['INCR', rateKey], ['EXPIRE', rateKey, String(RATE_WINDOW_SECONDS)]]);
    if (!(Number(rate[0]?.result) <= MAX_REQUESTS_PER_WINDOW)) return send(res, 429, { ok: false, error: 'rate_limited' }, { 'Retry-After': String(RATE_WINDOW_SECONDS) });
    const dayKey = `${KEY_PREFIX}:${lagosDay()}`;
    await pipeline(credentials, [...batch.map((field) => ['HINCRBY', dayKey, field, '1']), ['EXPIRE', dayKey, String(KEEP_SECONDS)]]);
    return send(res, 204, null, { 'X-Kano-Analytics': 'stored' });
  } catch {
    return send(res, 204, null, { 'X-Kano-Analytics': 'dropped' });
  }
}

async function read(req, res) {
  const expected = process.env.KANO_ANALYTICS_KEY;
  const auth = String(req.headers?.authorization || '');
  if (!expected || !auth.startsWith('Bearer ') || !keyMatches(auth.slice(7), expected)) return send(res, 401, { ok: false, error: 'unauthorized' });
  const credentials = redisCredentials();
  if (!credentials) return send(res, 503, { ok: false, error: 'storage_not_configured' });
  const url = new URL(req.url || '/', 'http://localhost');
  const to = DAY.test(url.searchParams.get('to') || '') ? url.searchParams.get('to') : lagosDay();
  const days = Math.max(1, Math.min(MAX_READ_DAYS, Math.floor(Number(url.searchParams.get('days'))) || 14));
  const dates = [];
  for (let i = 0; i < days; i += 1) dates.push(new Date(Date.parse(`${to}T00:00:00Z`) - i * 86_400_000).toISOString().slice(0, 10));
  try {
    const results = await pipeline(credentials, dates.map((d) => ['HGETALL', `${KEY_PREFIX}:${d}`]));
    const out = {};
    dates.forEach((date, i) => {
      const flat = Array.isArray(results[i]?.result) ? results[i].result : [];
      const counts = {};
      for (let k = 0; k + 1 < flat.length; k += 2) counts[flat[k]] = Number(flat[k + 1]) || 0;
      if (Object.keys(counts).length) out[date] = counts;
    });
    return send(res, 200, { ok: true, version: 1, days: out });
  } catch {
    return send(res, 502, { ok: false, error: 'storage_unavailable' });
  }
}

export default async function handler(req, res) {
  if (req.method === 'POST') return record(req, res);
  if (req.method === 'GET') return read(req, res);
  res.setHeader('Allow', 'GET, POST');
  return send(res, 405, { ok: false, error: 'method_not_allowed' });
}

