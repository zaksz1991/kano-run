# RuffNeck advertising signs

The street carries 20 RuffNeck Entertainment advertisements, one for each of the 18 services in the brief, one for the RuffNeck
platforms and one for the free "20 AI Prompts for Nigerian Businesses" guide. They are drawn on signs the street already had, plus a
few blade signs on existing buildings. Nothing about driving, passengers, money, fuel, routes, saves or menus is touched.

## Where they appear

| Sign | Phone | Desktop | How |
|---|---|---|---|
| Roadside boards (`KANO_RUFFNECK_AD`, the steel boards beside the road) | 2 | 3 | They already existed. Same size, number and spacing. They now sit in gaps between buildings instead of half inside one. |
| Older RuffNeck signboards (the yellow/green boards from `Renderer3D.addBillboard`) | 5 | 5 | Same place, post and frame. Only the picture changed, and the board grew to the 2:1 shape of the pictures. |
| Blade signs on building walls (`KANO_RUFFNECK_WALL_ADS`) | 3 | 6 | New. One flat plane each, above head height, hung over the pavement from an existing building. |

Two signs never show the same advertisement at once. A sign changes to the next advertisement each time it scrolls round to the far
end of the street, out of sight.

## Files

- `public/assets/ads/ads.json` - the list: brand details and the 20 ads. **Change text here.**
- `public/assets/ads/ad-NN-*.webp` (1024x512) and `ad-NN-*-m.webp` (640x320, phones) - the pictures.
- `scripts/make-ruffneck-ads.py` - redraws every picture from `ads.json`. Not deployed.
- `js/KanoRoadsideAdsUpgrade.js` - loads the list and pictures (after the keke has arrived), owns the boards and shares the
  pictures with the other signs.
- `js/KanoRuffneckWallAds.js` - the wall signs and the reuse of the older signboards. Loaded after the list arrives, so it adds
  nothing to the start-up download.

## Change an ad

1. Edit its entry in `public/assets/ads/ads.json` (headline, services, tagline, colours, icon).
2. Run `python3 scripts/make-ruffneck-ads.py cv` (use the ad `id`, or no argument to redraw all 20). It needs Pillow with WebP.
3. Commit the new `.webp` files and `ads.json`.

## The logo

No logo file was in the project, so the pictures carry a drawn RuffNeck wordmark in the brand colours. To use the real logo, save it as
`public/assets/ads/ruffneck-logo.png` (transparent background, wider than tall) and run the script with no argument. It is picked up
automatically.

## Cost

- Pictures load one or two at a time, at low priority, and only after the keke has arrived. A picture that is not in yet shows a
  painted version of the same ad.
- Each picture is 25-45 KB. Only the ones on screen (and the next ones) are ever downloaded. The service worker keeps them.
- Wall signs add 0-3 draw calls and a few triangles. Boards and signs hide when the game has to shed load (governor level 3).

## Sponsors

The sponsor system is unchanged: `public/sponsors.json` still decides whether any paid campaign shares the boards (at most 40%, always
marked AD).

## Tests

`npm test` includes `tests/ruffneck-ads.test.mjs`: contact details exact, 20 distinct ads covering every service, every picture present
and within its size budget, signs reuse the existing boards, and the ad code touches no game value.
