# Kano Run: deployment checklist

Tick each box in order. Items marked **GATE** must pass before you tell anyone the game is live.

## A. Before you upload

- [ ] Note the current production deployment in Vercel (Deployments tab). It is your one-click rollback.
- [ ] Upload the zip over the repository, **including the hidden `.vercelignore`** (some file explorers hide files that start with a dot).
- [ ] Delete these old files if they are still in the repository (a zip cannot delete): `js/KanoLeftFrontage.js`, `js/KanoRightFrontage.js`, `js/KanoRoadSidesFix.js`. Nothing loads them; leaving them is harmless but untidy.
- [ ] Commit to `main`. Wait for the Vercel build to show **Ready**.

## B. Vercel settings (Project → Settings → Environment Variables → Production)

- [ ] `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set (the leaderboard and live counts need them).
- [ ] `KANO_ANALYTICS_KEY` is added. It is just a password you make up (30 or more random letters and numbers), and it is the password for your `/stats` page. Add it in Vercel's website: project → Settings → Environment Variables → Name `KANO_ANALYTICS_KEY`, Value = your password, tick **Production**, Save. Add it **before** you upload the zip so the new deployment picks it up (otherwise press Redeploy afterwards). Keep a copy of the password somewhere safe. The game works without it; you just cannot read the numbers.
- [ ] If you use a custom domain: `KANO_ALLOWED_ORIGINS` lists every address players use, comma separated, for example `https://kano-run.vercel.app,https://play.example.ng`.
- [ ] Redeploy after changing any variable (they apply to new deployments only).

## C. Smoke tests on the live address (replace the domain if needed)

```bash
D=https://kano-run.vercel.app
# 1. Security headers  → expect all four
curl -sI $D/ | grep -i -E "content-security-policy|x-frame-options|strict-transport-security|cross-origin-opener-policy"
# 2. Search files
curl -s $D/robots.txt ; curl -s $D/sitemap.xml | grep -c "<loc>"        # → 4
# 3. Statistics endpoint  → HTTP 204 and x-kano-analytics: stored
curl -si -X POST $D/api/event -H 'Content-Type: text/plain' \
  --data '{"v":1,"ev":[{"e":"run_start","p":{"mode":"career"}}]}' | grep -i -E "^HTTP|x-kano"
# 5. Leaderboard answers  → JSON, not an error
curl -s "$D/api/leaderboard?board=all&limit=5" | head -c 300
# 6. Dev files are not served  → each should redirect (307) to /
curl -sI $D/tests/ | head -1 ; curl -sI $D/docs/SEO.md | head -1 ; curl -sI $D/APPLY.txt | head -1
```

- [ ] **GATE** headers present (step 1), `x-kano-analytics: stored` (step 3).
- [ ] Open `https://kano-run.vercel.app/stats`, type your password, press **Show numbers**. After the step-3 test you should see 1 run started. ("That password is not right" means the variable is missing or the site was not redeployed after adding it.)
- [ ] Step 5 answers without a 5xx error. Also open the game with the browser's Network tab open: `/api/live-users` and `/api/players-ever` should answer 200. A 5xx on any of them means the Upstash settings are missing, and it logs console errors that lower the Lighthouse Best Practices score.

## D. In a real browser (a real Android phone, not a desktop window)

- [ ] First visit on mobile data: the title appears, START DRIVING works, your keke arrives, you can drive.
- [ ] Pick up and drop off one passenger; the radio plays sound; the horn plays your horn file.
- [ ] Open the game with `?perf=1` at the end of the address (or tap the top-left corner 5 times). Write down FPS, triangles, and "Graphics …" for a low-end and a mid-range phone. Targets: 30+ low-end, 45+ mid-range.
- [ ] Life & Career → Settings shows **Anonymous statistics**; switch it Off and On; the Privacy page button does the same.
- [ ] Rotate to sideways and back; the buttons stay reachable.
- [ ] Open the browser console on a desktop visit: **no red errors** and no "Content Security Policy" messages. A CSP message means something I could not test is blocked; tell me which and I will add it.

## E. Lighthouse (record the real scores here)

Chrome → DevTools → Lighthouse → **Mobile**, **Navigation**, in a private window with extensions off. Or paste the address into PageSpeed Insights.

| Category | Target | Home page | /about |
|---|---:|---:|---:|
| Performance | 95 | ____ (my estimate 45–55) | ____ |
| Accessibility | 95 | ____ | ____ |
| Best Practices | 100 | ____ | ____ |
| SEO | 100 | ____ | ____ |

- [ ] Save the report (the ⋮ menu → Save as JSON) so I can read the failures and fix them.

## F. Search and sharing

- [ ] Google Search Console: add the property, verify, **submit `https://kano-run.vercel.app/sitemap.xml`**.
- [ ] Rich Results Test (search.google.com/test/rich-results): paste the home page address. Expect VideoGame.
- [ ] Facebook Sharing Debugger: press **Scrape Again** on the home page.
- [ ] X Card Validator or just post the link; check the image and `@iamzaksz`.
- [ ] Send the link in WhatsApp to yourself; check the preview image.

## G. After launch: first 72 hours

- [ ] Day 1, 2, 3: open `/stats` and choose 7 days. Look at: sessions, first-load time, frame rates, share of sessions with errors.
- [ ] Vercel → Logs: look for 4xx/5xx on `/api/*`.
- [ ] Add a free uptime monitor on the home page and on `/api/live-users`.
- [ ] Day 7 and day 30: read the Retention table on `/stats`.

## H. Rollback

- **Whole release:** Vercel → Deployments → the previous Ready deployment → **Promote to Production**. Takes seconds.
- **Only the security policy** (if it blocks something): delete the `Content-Security-Policy` block from `vercel.json` and redeploy. Tell me what was blocked.
- **Only the statistics:** delete the `/js/KanoAnalytics.js` lines from the loader in `index.html` and redeploy (removing `KANO_ANALYTICS_KEY` only hides the numbers; it does not stop the counting).

## I. Go / no-go

| Gate | Soft launch (free) | Commercial launch (money, sponsors) |
|---|:--:|:--:|
| Sections A–D pass | required | required |
| Lighthouse recorded | recommended | required, and Performance plan agreed |
| Real-phone frame rate recorded | recommended | required |
| Rights to every model and audio file confirmed | recommended | **required** |
| Legal review of privacy and terms (NDPA) | recommended | **required** |
| Payment provider, receipt checks, refund terms | not needed | **required** |
| Error monitoring and uptime check | recommended | required |
