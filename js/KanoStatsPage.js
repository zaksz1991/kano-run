// The /stats page: type the password, see the anonymous statistics. Everything is drawn with textContent
// (never innerHTML), and the password is only kept for this browser tab (sessionStorage).
import { summarize, formatReport } from './KanoAnalyticsReport.mjs';

const KEY_STORE = 'kano.stats.pw';
const $ = (id) => document.getElementById(id);
const status = $('status');
const report = $('report');

const say = (text, error = false) => { status.textContent = text; status.className = error ? 'error' : ''; };

const MESSAGES = {
  401: 'That password is not right, or KANO_ANALYTICS_KEY has not been added in Vercel yet (and the site redeployed afterwards).',
  503: 'The database is not connected. Check the Upstash settings in Vercel.',
  502: 'The database did not answer. Try again in a minute.',
  404: 'This page could not find the numbers service. Open it on your live site, not from a file.',
};

/** Draws the report text (headings, bullet lists, tables) as page elements, without any HTML parsing. */
export function drawReport(markdown, into) {
  into.replaceChildren();
  let list = null;
  let table = null;
  const closeBlocks = () => { list = null; table = null; };
  for (const line of String(markdown).split('\n')) {
    if (/^\|/.test(line)) {
      const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      if (cells.every((c) => /^-+$/.test(c))) continue; // the divider row
      if (!table) {
        list = null;
        const wrap = document.createElement('div');
        wrap.className = 'scroll';
        table = document.createElement('table');
        wrap.append(table);
        into.append(wrap);
        const head = document.createElement('tr');
        for (const c of cells) { const th = document.createElement('th'); th.scope = 'col'; th.textContent = c; head.append(th); }
        table.append(head);
      } else {
        const row = document.createElement('tr');
        for (const c of cells) { const td = document.createElement('td'); td.textContent = c; row.append(td); }
        table.append(row);
      }
      continue;
    }
    table = null;
    if (/^# /.test(line)) { closeBlocks(); continue; } // the page already has its own title
    if (/^## /.test(line)) { closeBlocks(); const h = document.createElement('h2'); h.textContent = line.slice(3); into.append(h); continue; }
    if (/^- /.test(line)) {
      if (!list) { list = document.createElement('ul'); into.append(list); }
      const li = document.createElement('li'); li.textContent = line.slice(2); list.append(li);
      continue;
    }
    list = null;
    if (line.trim()) { const p = document.createElement('p'); p.textContent = line; into.append(p); }
  }
}

async function load(key, days) {
  say('Loading…');
  report.replaceChildren();
  let response;
  try {
    response = await fetch(`/api/event?days=${encodeURIComponent(days)}`, { headers: { Authorization: `Bearer ${key}` }, cache: 'no-store' });
  } catch {
    say('Could not reach the site. Check your internet and try again.', true);
    return;
  }
  if (!response.ok) { say(MESSAGES[response.status] || `The server answered ${response.status}.`, true); return; }
  let payload;
  try { payload = await response.json(); } catch { say('The server sent something unexpected.', true); return; }
  try { sessionStorage.setItem(KEY_STORE, key); } catch { /* fine: the password just is not remembered */ }
  const summary = summarize(payload.days || {});
  say(summary.dates.length ? `Showing ${summary.dates.length} day${summary.dates.length > 1 ? 's' : ''} with visits.` : 'No visits counted yet. Play the game once, wait a minute, and try again.');
  drawReport(formatReport(summary), report);
}

if (typeof document !== 'undefined' && $('form')) {
  try { $('key').value = sessionStorage.getItem(KEY_STORE) || ''; } catch { /* ignore */ }
  $('form').addEventListener('submit', (event) => {
    event.preventDefault();
    const key = $('key').value.trim();
    if (key) load(key, $('days').value);
  });
}
