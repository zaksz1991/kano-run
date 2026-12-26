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
import { parseField, shareAtLeast, medianBucket, summarize, formatReport } from '../js/KanoAnalyticsReport.mjs';

export { parseField, shareAtLeast, medianBucket, summarize, formatReport };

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
