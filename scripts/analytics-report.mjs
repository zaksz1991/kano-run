#!/usr/bin/env node
/**
 * Reads the anonymous counts the game has collected and prints a plain report:
 * daily players, how many come back after 1, 7 and 30 days, how fast the game runs on real
 * devices, how long the first load takes, where runs end, and how many pages logged errors.
 *
 *   KANO_ANALYTICS_KEY=... node scripts/analytics-report.mjs                       (reads https://kano-run.vercel.app)
 *   KANO_ANALYTICS_KEY=... node scripts/analytics-report.mjs --url https://your-domain --days 30
 *   node scripts/analytics-report.mjs --file counts.json                           (the JSON that GET /api/event returns)
 *
 * What the numbers are: "sessions" is browsers that opened the game that day (each browser is counted once a day),
 * not people. Someone who clears their browser data, or plays on two phones, counts as new each time, so the
 * retention rates are a little low.
 */
import { readFileSync } from 'node:fs';

export function parseField(field) {
  const [event, ...rest] = String(field).split('|');
  const props = {};
  for (const part of rest) {
    const i = part.indexOf('=');
    if (i > 0) props[part.slice(0, i)] = part.slice(i + 1);
  }
  return { event, props };
}

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const bump = (map, key, n) => { map[key] = (map[key] || 0) + n; };
const sum = (obj) => Object.values(obj).reduce((a, b) => a + b, 0);

const FPS_ORDER = ['<15', '15-29', '30-44', '45-59', '60+'];
const FPS_FLOOR = { '<15': 0, '15-29': 15, '30-44': 30, '45-59': 45, '60+': 60 };
const LOAD_ORDER = ['<5s', '5-15s', '15-30s', '30-60s', '60-120s', '120s+'];
const SECS_ORDER = ['<30', '30-60', '60-120', '120-300', '300-600', '600+'];

/** Share of samples whose bucket starts at or above `floor` frames per second. */
export function shareAtLeast(buckets, floor) {
  const total = sum(buckets);
  if (!total) return null;
  let ok = 0;
  for (const [b, n] of Object.entries(buckets)) if (FPS_FLOOR[b] >= floor) ok += n;
  return ok / total;
}

/** The bucket that holds the middle value, given the buckets in order. */
export function medianBucket(buckets, order) {
  const total = sum(buckets);
  if (!total) return null;
  let run = 0;
  for (const b of order) {
    run += buckets[b] || 0;
    if (run * 2 >= total) return b;
  }
  return null;
}

export function summarize(days) {
  const dates = Object.keys(days).sort();
  const out = {
    dates,
    daily: [],
    retention: {},
    device: {}, gfx: {}, net: {}, a11y: {}, streak: {},
    firstPlayable: {},
    perf: {},
    vitals: { lcp: {}, cls: {} },
    runs: { started: {}, ended: {}, drops: {}, secs: {} },
    errors: { events: 0, js: {}, res: {} },
    totals: { sessions: 0, newBrowsers: 0 },
  };
  const sessionsOn = {}; // date -> { age -> count }
  for (const date of dates) {
    let sessions = 0;
    let fresh = 0;
    sessionsOn[date] = {};
    for (const [field, raw] of Object.entries(days[date])) {
      const n = Number(raw) || 0;
      const { event, props } = parseField(field);
      if (event === 'session_start') {
        sessions += n;
        if (props.age === '0') fresh += n;
        bump(sessionsOn[date], props.age, n);
        bump(out.device, props.device, n);
        bump(out.gfx, props.gfx, n);
        bump(out.net, props.net, n);
        bump(out.a11y, props.a11y, n);
        bump(out.streak, props.streak, n);
      } else if (event === 'first_playable') {
        bump(out.firstPlayable, props.t, n);
      } else if (event === 'perf') {
        const group = `${props.device}/${props.gfx}`;
        out.perf[group] = out.perf[group] || {};
        bump(out.perf[group], props.fps, n);
      } else if (event === 'vitals') {
        bump(out.vitals.lcp, props.lcp, n);
        bump(out.vitals.cls, props.cls, n);
      } else if (event === 'run_start') {
        bump(out.runs.started, props.mode, n);
      } else if (event === 'run_end') {
        bump(out.runs.ended, props.mode, n);
        bump(out.runs.drops, props.drops, n);
        bump(out.runs.secs, props.secs, n);
      } else if (event === 'errors') {
        out.errors.events += n;
        bump(out.errors.js, props.js, n);
        bump(out.errors.res, props.res, n);
      }
    }
    out.daily.push({ date, sessions, newBrowsers: fresh, returning: sessions - fresh });
    out.totals.sessions += sessions;
    out.totals.newBrowsers += fresh;
  }
  // Day-N retention: of the browsers first seen on day C, how many opened the game exactly N days later.
  // A browser seen on date D with age=N was first seen on D-N, so the cohort is found without any ID.
  const last = dates[dates.length - 1];
  for (const n of [1, 7, 30]) {
    let cohort = 0;
    let returned = 0;
    for (const date of dates) {
      const fresh = Number(sessionsOn[date]['0']) || 0;
      const when = addDays(date, n);
      if (!fresh || when > last) continue; // that day has not happened yet in this data
      cohort += fresh;
      returned += Number(sessionsOn[when]?.[String(n)]) || 0;
    }
    out.retention[`d${n}`] = { cohort, returned, rate: cohort ? returned / cohort : null };
  }
  return out;
}

const pct = (v) => (v === null || v === undefined ? 'no data' : `${(v * 100).toFixed(1)}%`);
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const dist = (obj, order) => {
  const total = sum(obj);
  const keys = order ? order.filter((k) => obj[k]) : Object.keys(obj).sort();
  return total ? keys.map((k) => `${k}: ${obj[k]} (${pct(obj[k] / total)})`).join(', ') : 'no data';
};

export function formatReport(s) {
  const lines = [];
  lines.push('# Kano Run: anonymous statistics report', '');
  lines.push(s.dates.length ? `Days with data: ${s.dates[0]} to ${s.dates[s.dates.length - 1]} (${s.dates.length}). Sessions: ${s.totals.sessions}, first-time browsers: ${s.totals.newBrowsers}.` : 'No data yet.', '');
  lines.push('## Players each day', '', table(['Day', 'Sessions', 'New', 'Returning'], s.daily.map((d) => [d.date, d.sessions, d.newBrowsers, d.returning])), '');
  lines.push('## Retention', '', table(['Return after', 'Browsers first seen', 'Came back that day', 'Rate'], [1, 7, 30].map((n) => {
    const r = s.retention[`d${n}`];
    return [`${n} day${n > 1 ? 's' : ''}`, r.cohort, r.returned, pct(r.rate)];
  })), '', 'Only first-seen days old enough to have a day N in the data are counted.', '');
  lines.push('## Devices', '', `- Device: ${dist(s.device)}`, `- Graphics level: ${dist(s.gfx)}`, `- Connection: ${dist(s.net)}`, `- Accessibility options on: ${dist(s.a11y)}`, '');
  lines.push('## First load', '', `- Time until the keke arrives: ${dist(s.firstPlayable, LOAD_ORDER)}`, `- Median: ${medianBucket(s.firstPlayable, LOAD_ORDER) || 'no data'}`, '');
  lines.push('## Speed while driving (frames per second)', '');
  const groups = Object.keys(s.perf).sort();
  lines.push(groups.length ? table(['Device/graphics', 'Samples', '30+ fps', '45+ fps', '60+ fps', 'Spread'], groups.map((g) => [g, sum(s.perf[g]), pct(shareAtLeast(s.perf[g], 30)), pct(shareAtLeast(s.perf[g], 45)), pct(shareAtLeast(s.perf[g], 60)), dist(s.perf[g], FPS_ORDER)])) : 'No data yet.', '');
  lines.push('Targets: low-end phones 30+, mid-range 45+, desktop 60.', '');
  lines.push('## Page speed as players saw it', '', `- Largest contentful paint: ${dist(s.vitals.lcp, ['<2.5s', '2.5-4s', '4-8s', '8-15s', '15s+'])}`, `- Layout shift: ${dist(s.vitals.cls, ['<0.1', '0.1-0.25', '0.25+'])}`, '');
  const started = sum(s.runs.started);
  lines.push('## Runs', '', `- Started: ${started} (${dist(s.runs.started)})`, `- Ended: ${sum(s.runs.ended)}`, `- Drop-offs per run: ${dist(s.runs.drops, ['0', '1-2', '3-5', '6-10', '11+'])}`, `- Time per run: ${dist(s.runs.secs, SECS_ORDER)}`, '');
  lines.push('## Errors', '', `- Sessions that logged any error: ${s.errors.events} (${s.totals.sessions ? pct(s.errors.events / s.totals.sessions) : 'no data'} of sessions)`, `- Script errors: ${dist(s.errors.js, ['1', '2-5', '6+'])}`, `- Files that failed to load: ${dist(s.errors.res, ['1', '2-5', '6+'])}`, '');
  return lines.join('\n');
}

async function main(argv) {
  const arg = (name, fallback) => {
    const i = argv.indexOf(name);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
  };
  let payload;
  const file = arg('--file');
  if (file) {
    payload = JSON.parse(readFileSync(file, 'utf8'));
  } else {
    const key = process.env.KANO_ANALYTICS_KEY;
    if (!key) { console.error('Set KANO_ANALYTICS_KEY (the same value as the server setting) or pass --file counts.json'); process.exit(2); }
    const base = arg('--url', 'https://kano-run.vercel.app').replace(/\/+$/, '');
    const days = Math.max(1, Math.min(100, Number(arg('--days', '30')) || 30));
    const response = await fetch(`${base}/api/event?days=${days}`, { headers: { Authorization: `Bearer ${key}` } });
    if (!response.ok) { console.error(`The server answered ${response.status}. Check the key and that UPSTASH_REDIS_REST_URL / TOKEN are set.`); process.exit(1); }
    payload = await response.json();
  }
  console.log(formatReport(summarize(payload.days || payload)));
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) await main(process.argv.slice(2));
