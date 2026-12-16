# Search and share metadata

Everything search engines and share bots read is generated from one file: `scripts/seo.config.json`.

| You change | Run | It rewrites |
|---|---|---|
| a title, description, keyword, share image, the site address, or add a page | `node scripts/generate-seo.mjs` (or `npm run seo`) | `public/robots.txt`, `public/sitemap.xml`, and the block between `<!-- SEO:START -->` and `<!-- SEO:END -->` in `index.html`, `about.html`, `privacy.html`, `terms.html` |

`npm test` fails if any of those files drift from the config (`node scripts/generate-seo.mjs --check`), so a hand edit cannot go unnoticed. Never edit inside the SEO block by hand.

## What is generated per page

`<title>`, meta description, keywords, robots, canonical, Open Graph (type, site name, locale, title, description, url, image with size, type and alt), Twitter Card (summary_large_image, plus `twitter:site`), and JSON-LD (Organization, WebSite, VideoGame on the home and About pages, WebPage/AboutPage). No ratings or reviews are invented.

## Keywords and the X handle

- `keywords` in the config feeds the `<meta name="keywords">` tag on every page and the `keywords` field of the VideoGame schema. Google ignores the tag, so it does not help ranking; some other search engines and tools still read it. A page can have its own list with a `keywords` array in its `pages` entry.
- `twitter.site` is the X handle shown on share cards (now `@iamzaksz`). The generator refuses anything that is not `@` plus 1 to 15 letters, digits or underscores. Remove the `twitter` block to leave the tag out.

## Adding a page

1. Create the `.html` file with an empty `<!-- SEO:START -->` / `<!-- SEO:END -->` pair in its `<head>`.
2. Add an entry to `pages` in `scripts/seo.config.json` (`file`, `path`, `kind`, `title` up to 60 characters, `description` 70 to 160).
3. Run `npm run seo`.

## Moving to a custom domain

Change `siteUrl` in `scripts/seo.config.json`, run `npm run seo`, deploy, then add the new site in Google Search Console.

## Live tab title

`js/KanoSeoMeta.js` changes only the open tab's title and description as the player moves between Play, My Life, Challenges, Missions and driving. It never changes the canonical link or `og:url`; bots read the static tags.

## After deploying

- Open `https://kano-run.vercel.app/robots.txt` and `/sitemap.xml`.
- Google Search Console: add the site, then submit `sitemap.xml` (needs your own Google login).
- Facebook and WhatsApp keep an old preview for days. Paste the address into the Facebook Sharing Debugger and press "Scrape Again"; WhatsApp then picks up the new card.
- Share image: `public/icons/share-card.jpg`, 1200×630 JPEG under 300 KB. WhatsApp can skip larger images.
- The schema in the page has not been through Google's Rich Results Test or the schema.org validator from this workspace. Paste the page address into https://validator.schema.org after deploying.
