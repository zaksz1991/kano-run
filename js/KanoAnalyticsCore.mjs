/**
 * Anonymous statistics: the rules (pure, so they can be tested).
 *
 * What the game may report is exactly what api/_analytics-schema.js accepts: a handful of
 * event names with bucketed properties ("fps 30-44", "3-5 drop-offs"). There is no player ID,
 * no free text and no error message. The only thing kept on the device is the date the game
 * was first opened, and only the number of days since then ever leaves it ("age"), so the
 * counts can show how many people come back after 1, 7 and 30 days.
 *
 * Nothing is sent when the player has switched it off, or when the browser asks not to be
 * tracked (Do Not Track or Global Privacy Control).
 */

export const ANALYTICS_STORAGE_KEY = 'kano.analytics.v1';
export const ENDPOINT = '/api/event';
export const MAX_BATCH = 20;
export const MAX_QUEUE = 60;
export const MAX_AGE_DAYS = 90;
export const FLUSH_EVERY_MS = 30_000;

const pick = (value, bounds, labels) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return labels[0]; // a missing number counts as the smallest bucket
  for (let i = 0; i < bounds.length; i += 1) if (n < bounds[i]) return labels[i];
  return labels[labels.length - 1];
};

export const secondsBucket = (s) => pick(s, [30, 60, 120, 300, 600], ['<30', '30-60', '60-120', '120-300', '300-600', '600+']);
export const dropsBucket = (n) => pick(Math.floor(Number(n)), [1, 3, 6, 11], ['0', '1-2', '3-5', '6-10', '11+']);
export const fpsBucket = (f) => pick(f, [15, 30, 45, 60], ['<15', '15-29', '30-44', '45-59', '60+']);
export const lcpBucket = (ms) => pick(ms, [2500, 4000, 8000, 15000], ['<2.5s', '2.5-4s', '4-8s', '8-15s', '15s+']);
export const clsBucket = (v) => pick(v, [0.1, 0.25], ['<0.1', '0.1-0.25', '0.25+']);
export const loadBucket = (ms) => pick(ms, [5000, 15000, 30000, 60000, 120000], ['<5s', '5-15s', '15-30s', '30-60s', '60-120s', '120s+']);
export const streakBucket = (n) => pick(Math.floor(Number(n)), [1, 2, 4, 7, 14], ['0', '1', '2-3', '4-6', '7-13', '14+']);
export const countBucket = (n) => pick(Math.floor(Number(n)), [1, 2, 6], ['0', '1', '2-5', '6+']);

export const netBucket = (type) => (['slow-2g', '2g', '3g', '4g'].includes(type) ? type : 'unknown');
export const gfxBucket = (level) => (['low', 'medium', 'high', 'ultra'].includes(level) ? level : 'unknown');
export const MODES = ['career', 'timeAttack', 'fuel', 'matchDrop', 'potholes', 'freeRoam'];
export const modeBucket = (mode) => (MODES.includes(mode) ? mode : 'career');

/** The calendar day in Nigeria (UTC+1 all year) as YYYY-MM-DD. */
export const lagosDay = (now = Date.now()) => new Date(now + 3_600_000).toISOString().slice(0, 10);

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Whole days between two YYYY-MM-DD dates, kept between 0 and 90. A bad date counts as today. */
export function ageDays(first, today) {
  if (!DAY.test(first || '') || !DAY.test(today || '')) return 0;
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86_400_000);
  return Number.isFinite(days) ? Math.max(0, Math.min(MAX_AGE_DAYS, days)) : 0;
}

/** Whether the game may report at all. */
export function shouldTrack({ optOut = false, dnt = false, gpc = false } = {}) {
  return !(optOut || dnt || gpc);
}

/** Browser signals, read from navigator/window (anything that is missing counts as "not set"). */
export function privacySignals(nav = {}, win = {}) {
  return {
    dnt: nav.doNotTrack === '1' || nav.doNotTrack === 'yes' || win.doNotTrack === '1' || nav.msDoNotTrack === '1',
    gpc: nav.globalPrivacyControl === true,
  };
}

/** What is kept on the device: when the game was first opened, the last day it was reported, and whether the player turned it off. */
export function readState(raw) {
  let parsed = null;
  try { parsed = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { parsed = null; }
  const ok = (v) => (typeof v === 'string' && DAY.test(v) ? v : '');
  return { first: ok(parsed?.first), last: ok(parsed?.last), off: parsed?.off === true };
}

/** A phone (a touch screen whose short side is under 600 CSS pixels) or "desktop" (anything larger: laptops, desktops, tablets). */
export const deviceBucket = ({ width = 0, height = 0, coarse = false } = {}) => (coarse && Math.min(width, height) < 600 ? 'phone' : 'desktop');

export const event = (name, props) => ({ e: name, p: props });

export function sessionStart({ age, device, gfx, a11y, net, streak }) {
  return event('session_start', {
    age: Math.max(0, Math.min(MAX_AGE_DAYS, Math.floor(Number(age)) || 0)),
    device, gfx: gfxBucket(gfx), a11y: a11y ? 'some' : 'none', net: netBucket(net), streak: streakBucket(streak),
  });
}
export const firstPlayable = ({ ms, device, net }) => event('first_playable', { t: loadBucket(ms), device, net: netBucket(net) });
export const runStart = ({ mode }) => event('run_start', { mode: modeBucket(mode) });
export const runEnd = ({ mode, drops, seconds }) => event('run_end', { mode: modeBucket(mode), drops: dropsBucket(drops), secs: secondsBucket(seconds) });
export const perf = ({ fps, device, gfx }) => event('perf', { fps: fpsBucket(fps), device, gfx: gfxBucket(gfx) });
export const vitals = ({ lcp, cls, device }) => event('vitals', { lcp: lcpBucket(lcp), cls: clsBucket(cls), device });
export const errors = ({ js, res }) => event('errors', { js: countBucket(js), res: countBucket(res) });

/** The request body for up to 20 events, or null when there is nothing to send. */
export function makeBatch(events) {
  const list = (Array.isArray(events) ? events : []).slice(0, MAX_BATCH);
  return list.length ? JSON.stringify({ v: 1, ev: list }) : null;
}

/** Frames per second from a count of frames and the time they took. */
export const framesPerSecond = (frames, ms) => (ms > 0 ? (frames * 1000) / ms : 0);

/** Which measuring windows of real driving to take: a few seconds out of each 40, at most six a visit. */
export const PERF_WINDOW_MS = 6000;
export const PERF_EVERY_MS = 40_000;
export const PERF_MAX_SAMPLES = 6;
