# Accessibility & QA report (fix361)

Target: **WCAG 2.2 level AA** for the menus, panels and driving controls. Tested in a real
browser (Chromium, software GL) at 320×568, 360×640, 412×800, 568×320 and 844×390.
**Not tested:** a real phone, TalkBack / VoiceOver, a hardware keyboard on a phone, or a real
colour-blind player. Read "What this does not prove" before you tell anyone the game is "compliant".

## What a player gets

Open **ACCESSIBILITY** (top-right of the title screen, or *Pause menu → Accessibility*):

| Setting | Options | What it does |
|---|---|---|
| Colour-blind mode | Off · Red-green · Blue-yellow | Status colours, meters, notices, the pick-up / drop-off / fuel tags and the 3D markers switch to palettes that stay apart under colour-vision simulation. Meters get stripes, notices get ✔ / ✖, tags get ▲ / ▼ / ● — colour is never the only cue. |
| Contrast | Automatic · High · Normal | High contrast: black panels, white 2 px borders, yellow focus ring, underlined links. "Automatic" follows the phone's own *increase contrast* setting. |
| Button size | Standard · Large | Large: every control at least 44 px, most 48 px or more (steering buttons 68 px tall), text 12% bigger in panels. |
| Motion | Automatic · Reduce · Full | Reduce: no animations or transitions, no crash camera shake. "Automatic" follows *reduce motion*. |
| Spoken status messages | On · Off | Boarding, drop-off, low fuel, low condition and level-ups are announced to screen readers. |

Choices are saved on the phone and applied before the first paint.

**Keyboard:** Tab / Shift+Tab move through the open screen only (the HUD and steering buttons behind
a menu are switched off, and Tab wraps inside it). Enter / Space press the focused button. Esc closes
the open panel and puts focus back on the button that opened it. Driving keys are unchanged
(← → / A D lane, ↑ / W gas, ↓ / Space brake, H horn, R reverse). **I** reads out speed, fuel, condition,
passengers and score. A "Skip to the game" link is the first Tab stop.

**Screen readers:** every screen is a named dialog (`role="dialog" aria-modal`) or the "Main menu"
region; close buttons say "Close …" instead of "×"; the canvas has a text description; the minimap is
an image with a label; the HUD is no longer a live region (it changed every frame and would have been
read out constantly) — important changes go through one polite announcer instead.

## Faults the audit found, and what was done

| # | Fault (WCAG) | Before | Now |
|---|---|---|---|
| 1 | Pinch-zoom locked for the whole game (1.4.4) | viewport had `maximum-scale=1, user-scalable=no` | Page can be zoomed; only gestures that start on the road, HUD or steering buttons are swallowed |
| 2 | Steering buttons, HUD and menu button could be reached with Tab *under* the title screen and menus (2.4.3) | 6–7 controls per screen | Everything behind the top screen is `inert` + `aria-hidden`, Tab is trapped in the top layer |
| 3 | Game keys swallowed inside menus: Space and arrows were taken by the game even with a menu button focused (2.1.1) | Space could not press a focused button | Keys typed inside a screen / dialog belong to it; Space / Enter on a focused button press it |
| 4 | Duplicate element ids (4.1.1) — and **a probable real bug**: the people / settlement / civic panels looked up `#kds-notice`, `#kcp-notice` by id on the whole page, so a message could land in the wrong panel | 6 clashing ids across 6 modules | Each panel has its own id (`kds-day-*`, `kcp-civic-notice`, `kfe-stylesheet`, `kfe-festival-style`) |
| 5 | Targets under 24×24 px (2.5.8) | footer links 11–15 px tall, "About · Privacy" summary 18 px | ≥ 24 px everywhere (close buttons 30 px wide, most controls ≥ 32 px) |
| 6 | Dialogs without names or roles; "×" buttons without labels (4.1.2) | 4 screens, 2 close buttons | All named |
| 7 | Live region around 16 changing HUD values (4.1.3) | whole HUD `aria-live` | Removed; one announcer |
| 8 | No visible focus ring on several custom buttons (2.4.7) | inconsistent | One 3 px yellow ring with a dark halo on everything focusable |
| 9 | Text too small to read on a phone | 7.5 px steering labels at 360 px, 8 px HUD labels and challenge cards, 9 px labels | ≥ 10 px (HUD labels, 360 px steering labels, challenge cards), 11 px on menus |
| 10 | "KANO RUN" HUD brand measured 1.65:1 over a bright sky (1.4.3) | bare text | on a dark chip |
| 11 | No focus management: opening a panel left focus on the page behind (2.4.3) | | Focus moves into the panel and returns afterwards |

The audit script (`scripts/a11y-audit.js`) can be pasted into the browser console on any screen:
`await window.kanoA11yAudit()` lists issues by rule. It checks names, target sizes, contrast on solid
backgrounds, duplicate ids, headings, dialogs, live regions and controls covered by other controls.
Text over the game picture is measured by the test harness from real pixels.

## What this does not prove

* **No real-device or screen-reader testing.** The labels, order and announcements are checked in
  the DOM and with simulated keyboard input, not read aloud by TalkBack or VoiceOver.
* **The 3D scene is visual.** Steering, traffic and pick-up pads cannot be perceived without sight;
  the announcements cover status, not the road. Do not claim full accessibility for blind players.
* **Colour-blind palettes are checked by simulation** (Machado 2009 matrices, CIE ΔE), not by
  colour-blind players. Traffic lights, the sky and the model textures are unchanged.
* **Contrast over the moving picture** is a snapshot: text drawn directly on the road can fall
  below 4.5:1 for a moment. Most HUD text now sits on dark chips; the remainder is listed below.
* **Large text** enlarges panels 12%; the in-game HUD text keeps its size (it is already ≥ 10 px).
* Some labels are still 10 px (HUD captions such as SPEED / FUEL, the 360 px steering buttons). WCAG has no minimum text size, but they are small; *Large* does not enlarge the HUD.
* Targets between 24 and 44 px remain on Standard (AA needs 24 px; 44 px is AAA). Turn on *Large*.
* Old Android WebViews without `inert` fall back to the Tab trap and `aria-hidden` only.

## Re-running the checks

* `npm test` — `tests/accessibility.test.mjs` (settings, palettes under colour-vision simulation,
  focus logic, announcements, the early-settings snippet, static page checks).
* Console: `kanoA11y.set('colorblind','redgreen')`, `kanoA11y.set('targets','large')`,
  `kanoA11y.set('contrast','high')`, `kanoA11y.reset()`, `kanoA11y.summary()`.
