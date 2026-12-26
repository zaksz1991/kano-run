# Kano Run: launch readiness report (fix363)

Date: 26 December 2026. Covers everything built from fix283 to fix363.

**How to read this.** I could not run Google Lighthouse here (it is not installed and the package registry is blocked), and
nothing was tested on a real phone. Every number below is one of three kinds, and each is marked:

- **Measured**: I measured it in a real browser (Chromium on a software graphics renderer, throttled to Lighthouse's mobile settings).
- **Replicated**: I re-implemented the Lighthouse check and ran it on the real pages.
- **Estimated**: calculated from the measurements with Lighthouse's published scoring curves. This is *not* a Lighthouse result.

**Run Lighthouse yourself on the deployed address before you quote any score** (steps in `DEPLOYMENT_CHECKLIST.md`).

---

## 1. Launch readiness score: **64 / 100**

| Area | Weight | Score | Evidence in one line |
|---|---:|---:|---|
| Game and content | 25 | 70 | Phases 0–9 built; 2,123 automated checks pass. Never played on a real phone. No recordings for market, street or call-to-prayer sound, and pickup, crash and button sounds are silent. |
| Speed and loading | 20 | 40 | Estimated Lighthouse Performance 45–55. First visit on 3G is heavy. No real-device frame rate yet. |
| Security and privacy | 15 | 75 | Headers, strict statistics endpoint, no secrets, privacy page now truthful. Backends never run against your real Upstash/Vercel. |
| Accessibility | 10 | 80 | No serious or moderate problems left in my audit. Not tested with TalkBack, VoiceOver or colour-blind players. |
| Search and sharing | 10 | 90 | Every replicable check passes on all four pages. Real WhatsApp/Facebook/X previews untested. |
| Analytics and operations | 10 | 60 | Built and tested against a stand-in database. Not live. No error monitoring or uptime check. |
| Legal and commercial | 10 | 40 | Privacy and terms pages exist. No payment provider. Rights to models and audio unconfirmed. |
| **Total** | **100** | **64** | |

The weights and scores are my judgement, written down so you can change them. They are not an industry standard.

**Verdict.** Ready for a **free soft launch** (no payments, no paid sponsors) once the deploy checklist is done. **Not ready for a
commercial launch** until the blockers below are cleared. A soft launch is also the quickest way to clear some of them,
because the new statistics will give you the real-phone frame rates and retention numbers I cannot produce.

---

## 2. Blockers for a commercial launch

**Must clear before you take money or sell sponsor space**

1. **Performance 95+ is not reachable with the current page.** Estimated 45–55 (section 4). It needs a structural change, not tuning: show
   a light static title page first and load the 3D engine only when the player taps START. That changes the title screen from the live 3D
   street to a still image, so it is your decision. I did not make it.
2. **No real-device numbers.** The 30 / 45 / 60 FPS targets and Lighthouse's real scores are unverified. Deploy, run Lighthouse on the
   live address, open the game on a real mid-range and a low-end Android phone with `?perf=1`, and read the statistics report after a few days.
3. **Backends never tested against the real services.** The leaderboard, live-player count, total-player count and the new statistics endpoint
   were tested only with a stand-in for Upstash. Set the environment variables (checklist, section B) and run the smoke tests.
4. **Rights to your assets.** I cannot verify the licence or origin of the 3D models and audio. The radio stations carry real broadcaster names
   (for example Radio Kano and Cool FM). If any station audio is a recording of a real broadcast or commercial music, you need permission before charging
   money or selling sponsorship. Keep the licence or permission for every model and audio file.
5. **No way to get paid.** Payments are off by design: there is no payment provider, no webhook verification, no refund or consumer terms. The cosmetic
   store works only with in-game naira. Real-money sales need a provider, server-side receipt checks (the framework is there), and terms.
6. **Legal review.** The privacy page is accurate to the code, but have a lawyer check it against Nigeria's NDPA 2023 (including whether you
   must register with the NDPC), and against EU/UK rules if you market there. Check the age rating and the terms before you take money.

**Should clear, but do not block a soft launch**

7. No error monitoring beyond a count of errors; no uptime check. Add a free uptime monitor and read Vercel's function logs for the first week.
8. Real-phone testing of touch controls, sound autoplay, memory on 2 GB phones, and TalkBack.
9. three.js still comes from a CDN (`cdn.jsdelivr.net`) with no integrity check. After the first visit a pinned copy is cached by the service worker. Self-hosting it removes the dependency; I could not download the files here.
10. The leaderboard trusts scores sent by the phone (it only checks they are plausible). Do not give real prizes based on it.
11. 202 runtime patches across 85 files make the game fragile to change. The tests catch regressions, but every new feature costs more than it should.

---

## 3. Lighthouse audit

Target: Performance 95, Accessibility 95, SEO 100, Best Practices 100 (mobile).

| Category | Target | What I can say | Status |
|---|---:|---|---|
| Performance | 95 | **Estimated 45–55** (section 4) | ❌ not met |
| Accessibility | 95 | No serious or moderate problems in my replicated audit (section 6). Lighthouse uses axe-core; I could not run it. I expect 90+ but have not confirmed it. | ⚠ unverified |
| SEO | 100 | All checks I can replicate pass on all four pages (section 5). | ⚠ unverified, likely |
| Best Practices | 100 | HTTPS, no mixed content, no page errors in my runs (the only console errors came from services my test setup does not have), security headers present. I did not check for deprecated-API warnings. Lighthouse's "no browser errors in the console" check will fail if the backend settings are missing and the live-count calls return errors. | ⚠ unverified |

Why I can't give a number: Lighthouse needs the real deployed address, a real network trace, and a real graphics chip. My workspace has none of them.

---

## 4. Performance audit

**Measured**, mobile profile (412×823 at 1.75×, 1.6 Mbps, 150 ms round trip, 4× CPU slowdown, no cache). The graphics were software-rendered, which
puts more work on the main thread than a real phone's GPU would, so treat TBT as pessimistic.

| Metric | Result | Lighthouse "good" | |
|---|---:|---:|---|
| First Contentful Paint | 0.84–1.12 s | ≤ 1.8 s | ✅ |
| Largest Contentful Paint | 6.7–7.2 s | ≤ 2.5 s | ❌ |
| Cumulative Layout Shift | 0.047 | ≤ 0.1 | ✅ |
| Total Blocking Time, FCP to page load | ≈ 1.5 s | ≤ 0.2 s | ❌ |
| Total Blocking Time, FCP to 15 s | ≈ 5.6 s | ≤ 0.2 s | ❌ |
| Longest single task | 1.1 s | | ❌ |
| Transferred by page load / requests | 736 KB / 128 | | |
| Transferred after 30 s / requests | 6.2 MB / 373 | | models ≈ 4.7 MB, scripts ≈ 1.4 MB |
| Start-up scripts (compressed) | 357.6 KB of a 360 KB limit | | headroom nearly used |

**Estimated** score from those numbers with Lighthouse's published curves (FCP 10%, Speed Index 10%, LCP 25%, TBT 30%, CLS 25%):

| Case | Performance |
|---|---:|
| As measured, TBT to page load | 51 |
| As measured, TBT to 15 s | 47 |
| Fix LCP only (TBT still high) | 70 |

Speed Index was not measured; I assumed it is within Lighthouse's "good" range, which is generous.
The two metrics that cap the score are LCP and Total Blocking Time. The game starts about 107 script files and builds a live 3D street at the same time as the title
screen, so the main thread is busy for tens of seconds. Tuning will not reach 95. What would:

1. **A static title page** (text, logo, a still of the street) that is interactive in about a second, and **START DRIVING loads the engine, models and life layer**. This is the only change that can move LCP and TBT into the green.
2. Self-host three.js (one fewer origin, no CDN round trip). Needs the files from the registry.
3. A bundler to cut 107 start-up files to a handful (needs the registry, which is blocked here).

Already done in earlier phases: keke downloads first on slow links; developer-only code taken out of the start-up list; texture memory down 29%; hidden scenery and far people not drawn (about 18% fewer triangles); memory leaks fixed; per-frame script time down about 16%; life and career scripts load after the keke arrives.
Not done: GPU-compressed textures, occlusion culling, lower-detail models for mid-distance stalls and people.

**Frame rate: not measured on any real device.** My test machine runs the game at 5–6 FPS on a software renderer, so it says nothing about phones.
The new statistics record frames per second in ranges on real phones (target 30+ on low-end, 45+ mid-range, 60 on desktop).

---

## 5. SEO audit

**Replicated** on the raw HTML (no JavaScript), as a search or share bot sees it.

| Check | `/` | `/about` | `/privacy` | `/terms` |
|---|:--:|:--:|:--:|:--:|
| Title (length) | ✅ 59 | ✅ 55 | ✅ 25 | ✅ 23 |
| Meta description (length) | ✅ 147 | ✅ 147 | ✅ 88 | ✅ 126 |
| Canonical points at itself | ✅ | ✅ | ✅ | ✅ |
| One `<h1>` | ✅ | ✅ | ✅ | ✅ |
| `lang`, viewport | ✅ | ✅ | ✅ | ✅ |
| Open Graph (title, description, image, url, type, site name) | ✅ | ✅ | ✅ | ✅ |
| Twitter card incl. `twitter:site` `@iamzaksz` | ✅ | ✅ | ✅ | ✅ |
| JSON-LD parses (VideoGame, Organization, WebSite, WebPage) | ✅ | ✅ | ✅ | ✅ |
| Images have alt text; no "click here" links | ✅ | ✅ | ✅ | ✅ |

- `robots.txt`: `Allow: /`, `Disallow: /api/`, sitemap line present. `sitemap.xml`: 4 addresses, current last-modified dates.
- Share image: 1200×630 JPEG, 92 KB (under WhatsApp's roughly 300 KB limit).
- `npm run seo:check` reports the generated files are up to date; the SEO tests pass.
- Fixed in this pass: the footer links on About, Privacy and Terms were 20–23 px tall and are now 44 px.
- **Not checked:** the live site, real WhatsApp/Facebook/X previews, Google's Rich Results Test, Search Console. Do these after deploying.
- Honest limit: this makes the site *eligible* to be found. It does not control ranking. A game that is mostly a canvas has little text for a search engine to read; the About page carries the words for the target keywords.

---

## 6. Accessibility audit

**Replicated** with `scripts/a11y-audit.js` (WCAG 2.2 AA checks for names, target size, contrast, headings, ids, focus), run on the title screen at phone and desktop size,
on the Settings panel (with the new statistics row), and on the About, Privacy and Terms pages.

| Page | Serious / moderate | Advisory only (44 px targets) |
|---|:--:|:--:|
| Title, 412×800 | 0 | 16 |
| Title, 1280×800 | 0 | 15 |
| Settings, 412×800 and 1280×800 | 0 | 12 + 12 |
| Privacy, Terms, About | 0 | 1, 2, 2 |

- Fixed in this pass: the footer links on the legal pages were below the WCAG 2.2 minimum target size (24 px). They failed before this fix.
- The new "Anonymous statistics" switch has a label, a description, and keyboard access.
- From fix361: colour-blind modes, high contrast, large buttons, reduced motion, keyboard navigation with focus trapping, spoken status messages, pinch-zoom restored.
- **Not met or not tested:** nobody has tried it with TalkBack or VoiceOver; the road itself is not perceivable without sight (status messages cover speed, fuel, boarding); some HUD captions are 10 px; text drawn straight on the moving 3D scene can briefly dip below 4.5:1 contrast.
- "WCAG AA compliant" is a claim I cannot make from an automated pass. Say "built to WCAG 2.2 AA with an automated audit clean" until a real assistive-technology test is done.

---

## 7. Security audit

| # | Finding | Severity | Status |
|---|---|---|---|
| S1 | No Content-Security-Policy, framing protection or HSTS | Medium | **Fixed.** CSP (scripts only from this site and the three.js CDN, no framing, no plugins), `X-Frame-Options: DENY`, HSTS (2 years, no sub-domains), `Cross-Origin-Opener-Policy`. The CSP was checked against the whole game (title, menus, garage, driving, pause): 0 violations. Tests keep it in step with the code. |
| S2 | CSP allows `'unsafe-inline'` scripts and styles | Low–Medium | Open. The page has inline boot scripts. Removing it needs a build step (hashes or nonces). The policy still blocks outside scripts, framing, and plugins. |
| S3 | three.js loaded from a CDN with no integrity check | Medium | Open. Limited to one host by the CSP; a pinned copy is cached after the first visit. Fix: self-host (needs the package files). |
| S4 | Leaderboard scores come from the phone | Medium (business) | Open. Server checks plausibility (money and distance against play time) and rate-limits. No real prizes on it. |
| S5 | Text from outside the device shown on the page | — | Checked. Leaderboard names are drawn with `textContent`; the server strips control characters and `<>`. The other innerHTML uses render the game's own data. I did not read all 99 line by line. |
| S6 | Secrets in the repository | — | None found (pattern scan, tested). Server settings are four environment variables. |
| S7 | New statistics endpoint | — | Strict list of allowed values, 4 KB cap, 20 events per request, rate limit on a one-way hash of the address, no reflection, no cookies, reads need a secret key (constant-time compare). |
| S8 | Same-origin check on the APIs | Low | The leaderboard needs `KANO_ALLOWED_ORIGINS` to include any custom domain or it answers 403. The statistics endpoint accepts its own domain without it. |
| S9 | Cloud-save (Supabase) code with a placeholder address | Low | Switched off. Needs its own review (row-level security) before it is turned on. |
| S10 | Payments | — | None live. A real provider needs webhook signature checks, which are not built. |
| S11 | Dev files reachable on the live site | Low | Fixed in fix318 (`.vercelignore` plus redirects). Keep the hidden `.vercelignore` in the upload. |
| S12 | Dependencies | — | No runtime packages besides three.js. **`npm audit` not run** (registry blocked). Run it on your computer. |
| S13 | Links that open a new tab | — | All have `rel="noopener"` (tested). |

Not done: a penetration test, Vercel Firewall rules, bot protection on the leaderboard.

---

## 8. Analytics implementation

Built and tested; **not live until you set the environment variables.** Full description in `ANALYTICS.md`.

- Counts only, bucketed, no ID or cookie, off by switch or Do Not Track / Global Privacy Control, loaded after the keke arrives (start-up size unchanged at 357.6 KB).
- Answers: day-1, day-7 and day-30 return rates, real-phone frame rates, first-load time, where runs end, how many pages logged errors.
- Read it on your own site at `/stats` (password = `KANO_ANALYTICS_KEY`); `npm run analytics:report` prints the same report in a terminal.
- Privacy page rewritten to describe it truthfully (the old text said "no analytics"), with an on/off button that works without opening the game. It also no longer says "no ads", since the game shows billboards for your own services.

---

## 9. What changed in fix363

- `vercel.json`: Content-Security-Policy, X-Frame-Options, HSTS, Cross-Origin-Opener-Policy.
- New: `api/event.js`, `api/_analytics-schema.js`, `js/KanoAnalytics.js`, `js/KanoAnalyticsCore.mjs`, `js/KanoAnalyticsReport.mjs`, `stats.html`, `js/KanoStatsPage.js`, `scripts/analytics-report.mjs`, `tests/analytics.test.mjs`, `tests/security-headers.test.mjs`, and these docs.
- `index.html`: an inline error counter and the statistics script in the after-keke loader.
- `privacy.html`: statistics section, on/off button, truthful wording. `about.html`, `terms.html`, `privacy.html`: footer links now 44 px tall.
- 47 new tests; all 2,123 pass.

## 10. Recommended order from here

1. Deploy fix363, add the `KANO_ANALYTICS_KEY` password in Vercel (and check the two database settings are there), run the checklist.
2. Run Lighthouse on the live address and record the scores next to my estimates.
3. Play on a real low-end and mid-range phone; note `?perf=1` numbers.
4. Soft launch free. After a week read `npm run analytics:report`.
5. Decide on the static title page (blocker 1). It is the single biggest speed gain.
6. Confirm rights to assets, get legal review, pick a payment provider, then open the store for real money.
