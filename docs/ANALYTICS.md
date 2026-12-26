# Anonymous statistics (analytics)

Added in fix362 (the `/stats` page in fix363). This is how Kano Run finds out whether people come back, how fast the game runs on real
phones, and where runs end, without a player ID, a cookie, or anything a player types.

## Switching it on

It needs the same two Upstash settings the leaderboard already uses, plus one secret to read the numbers.
In Vercel, Project → Settings → Environment Variables (Production):

| Name | Value | Why |
|---|---|---|
| `UPSTASH_REDIS_REST_URL` | already set for the leaderboard | where counts are stored |
| `UPSTASH_REDIS_REST_TOKEN` | already set for the leaderboard | |
| `KANO_ANALYTICS_KEY` | a password you make up: 30 or more random letters and numbers | the password for the `/stats` page; only you can read the counts. The game works without it, you just cannot see the numbers. |
| `KANO_ALLOWED_ORIGINS` | only if you use a custom domain: `https://kano-run.vercel.app,https://your-domain.ng` | the statistics endpoint already accepts your own domain, but the leaderboard needs this |

Without the Upstash settings the endpoint still answers `204` and drops the events (the response header
`X-Kano-Analytics` says `not-configured`), so a player never sees an error. After deploying, check it:

```bash
curl -si -X POST https://kano-run.vercel.app/api/event \
  -H 'Content-Type: text/plain' \
  --data '{"v":1,"ev":[{"e":"run_start","p":{"mode":"career"}}]}' | grep -i -E "^HTTP|x-kano"
# expected: HTTP/2 204   and   x-kano-analytics: stored
```

## Reading the numbers

**Open `https://kano-run.vercel.app/stats`** (your own site), type the password, choose how many days, and press *Show numbers*.
The page is not listed in search, keeps the password only until you close the tab, and draws everything as plain text.

(For people who prefer a terminal: `KANO_ANALYTICS_KEY=your-key node scripts/analytics-report.mjs --days 30`, or `npm run analytics:report -- --days 30`. It prints the same report.)

It shows players per day, **1-day, 7-day and 30-day retention**, devices and graphics levels, how long the first
load takes, frames per second by device, page speed as players saw it, where runs end, and how many pages logged errors.

How retention is worked out without any ID: the game sends "days since this browser first opened the game" (0 to 90)
once a day. A browser seen today with age 7 was first seen 7 days ago, so day-7 retention for a day's newcomers is
(browsers seen 7 days later with age 7) ÷ (browsers seen that day with age 0). Browsers whose day N has not happened yet
are left out.

## What is sent (and nothing else)

| Event | When | Properties (all bucketed) |
|---|---|---|
| `session_start` | once per browser per day | days since first visit (0–90), phone/desktop, graphics level, connection type, accessibility options on/off, daily-streak range |
| `first_playable` | the player's keke has arrived | time range (`<5s` … `120s+`), device, connection |
| `run_start` | a run begins | game mode |
| `run_end` | a run ends | mode, drop-offs range, time range |
| `perf` | up to 6 times a visit, a 6-second window every 40 s of real driving | frames-per-second range, device, graphics level |
| `vitals` | once, after 25 s or when the tab is hidden | largest-paint range, layout-shift range, device |
| `errors` | only if something was logged | number of script errors and failed files, as `0 / 1 / 2-5 / 6+` (never the message) |

`api/_analytics-schema.js` is the whole list. The server drops anything else, and extra properties are ignored, so
free text cannot get stored even if someone calls the endpoint by hand.

**Never collected:** name, player ID, email, IP address (it is used only as a one-way hash for the rate limit and is gone
after 60 seconds), user agent, device model, location, anything typed, error text, money, scores, save data.

**Kept on the device:** `kano.analytics.v1` in localStorage: the date of the first visit, the last day reported, and the
on/off choice. Only the number of days since the first visit ever leaves the device.

**Stored on the server:** daily totals, `kano-an:v1:YYYY-MM-DD` (a Redis hash of `field → count`), deleted after 100 days.

## Player control

- **Settings → Anonymous statistics → Off** (Life & Career → Settings in the game; the pause menu points there).
- A button on the Privacy page does the same without opening the game.
- Automatically **off** when the browser sends Do Not Track or Global Privacy Control.
- `window.kanoAnalytics.peek()` in the browser console shows what is waiting to be sent.

## Limits to know about

- **Sessions are browsers, not people.** Clearing site data or switching phones makes someone "new". Retention is therefore a little low.
- **A run's length is wall-clock time** from start to end, including pauses. A run that is continued after a soft game-over is reported once.
- **Frame rate is sampled while driving only**, 6 s windows. Phones that cannot run the game at all never reach a sample, so check `first_playable` and the error share too.
- **The first-load time is when the page noticed the keke** (it checks every second), so it can be up to about a second late.
- **Page errors before the game's script loads are counted** (a tiny inline counter in `index.html`), but errors inside models fetched with `fetch()` are not.
- **Legal:** the statistics are on by default with an easy off switch and no personal data. Whether that is enough depends on where your players are and how you market. If you target the EU or UK, or add advertising, ask a lawyer whether you need an opt-in banner. Nigeria's NDPA 2023 may also require registration with the NDPC at some size.

## Files

`js/KanoAnalyticsCore.mjs` (rules) · `js/KanoAnalytics.js` (page side, loaded after the keke arrives) ·
`api/event.js` (endpoint) · `api/_analytics-schema.js` (what is allowed) · `js/KanoAnalyticsReport.mjs` (the report) ·
`stats.html` + `js/KanoStatsPage.js` (the page you read it on) · `scripts/analytics-report.mjs` (terminal version) ·
`tests/analytics.test.mjs` (37 tests including "the browser can only make what the server accepts").
