# ChatGPT frontend source extraction map

Sole reference: `frontend/web-frontend-source` (decompiled ChatGPT web frontend, read-only).
Live replica: `python3 server/app.py` on 127.0.0.1:4173; reach it from containerized browsers
through a host-forwarded proxy (see below). The earlier Figma mirror was retired on
2026-12-28 — it captured Pizzazz app-widget internals rather than the native frontend,
and the porting target is the native frontend alone.

## Measured ground truth (light theme, desktop 1280px)

### Conversation layout
- Message/turn column: **768px** (max-w-3xl) centered in main; assistant markdown width = column width.
- Assistant markdown body: **font-size 16px / line-height 26px**, weight 400, color `#0d0d0d`,
  letter-spacing normal. Font stack: `-apple-system-body, ui-sans-serif, -apple-system, system-ui, "Segoe UI", Helvetica, Arial, sans-serif` (+ emoji fonts).
- User bubble: right-aligned, `max-width: 70%` (--user-chat-width), `padding: 10px 16px`,
  radius **22px**, font 16px/26px. In the current build the bubble is accent-tinted
  (bg `#e8f3fe`, text `#0c274a` — `--color-background-user-message` resolves to the accent at root);
  the pre-accent baseline in the theme bootstrap is `rgb(233 233 233 / 50%)` with `#0d0d0d` text
  (matches the gray bubbles in the Figma frames). Dark bootstrap: `rgb(50 50 50 / 85%)` / `#fff`.
- Turn gap user-bubble-bottom → assistant-text-top ≈ 92px including reasoning row; paragraph
  rhythm below.

### Type scale (theme overrides Tailwind defaults)
xs 11px · sm 12px · base 14px · lg 16px · xl 28px · 2xl 36px · 3xl 48px
(line heights are ratios: xs 1.33, sm 1.43, base 1.5, lg 1.56)
Card/prose content mostly uses `text-sm` (12px!) and `text-base` (14px) — smaller than assumed.

### Markdown rhythm (assistant)
- `--markdown-space = font-size/4` (4px at 16px). Paragraph+paragraph margin-block: `space*4` = **16px**.
- Non-first blocks: margin-top `space*2` = 8px. Heading→paragraph and some transitions: margin-top 0.
- Lists: loose-list paragraph separation `space*4`; task checkboxes use grid with auto + 1fr columns.
- Inline code: `radius-sm`, `bg surface-secondary`, padding `2px 4px`, font-size sm.
- Code block (pre): `radius-xl` (12px), `bg surface-secondary`, padding `space*2` (8px+).
- Tables: separate borders, header bottom border, cell padding-block `space*2..2.5`.

### Theme tokens (light; dark in bootstrap)
- Foreground `#0d0d0d` / secondary `#5d5d5d` / tertiary `#8f8f8f`.
- Surface `#fcfcfc`; elevated primary `#fff`; secondary/callout/action-bar `#f3f3f3`; editor `#f9f9f9`.
- Borders: standard `rgb(0 0 0 / 10%)`, heavy 15%, light 5%.
- Buttons: primary `#0d0d0d` bg (hover `#000000cc`) + `#fff` text; secondary `#f3f3f3` bg,
  hover 5% black, active 10%; tertiary transparent + `#8f8f8f` text; outline border 15% black, hover `#f9f9f9`.
- Composer primary (send): `#000` light / `#fff` dark — black/white, not accent blue.
- Accent: base `#3a83f7`, text/icon accent `#2c67c5`, soft accent bg `#e8f3fe`.
- Radius: xl 12px, 2xl 16px, 3xl 20–24px (bubble measures 22px — scoped override).

## Product carousel + card (modules i5TL, LnYo, rKmd) — the native media-result system

### Carousel track
- Container: `relative my-3`, container-query context `@container/product-carousel`.
- Track: `hide-scrollbar flex snap-x snap-mandatory overflow-x-auto py-2 gap-4`.
- Item basis: mobile/default `calc((100%-1rem)/2)` (2-up); `@xl` container: `calc((100%-2rem)/3)` (3-up);
  sidebar variant fixed `basis-40` (160px) with `-me-6 gap-3 pe-6` bleed.
- Scroll arrows: `hidden md:flex`, circular (`radius=full`), `shadow-sm`, absolute inset-center,
  offset `-translate-y-[135%]`; scroll animation ease `[0.165, 0.84, 0.44, 1]`, snap disabled during
  programmatic scroll, RTL-aware, edge visibility tracked via ResizeObserver.
- Optional merchant heading above track: `mb-3 text-lg font-semibold text-default`.

### Card (no chrome — no border, no background)
- Wrapper: `group/product-card relative min-w-0 shrink-0 snap-start`; width comes from carousel;
  standalone default `w-[10.5rem]` (168px).
- Layout: `flex flex-col gap-2 pb-2`; clickable area `rounded-xl` with focus-visible ring.
- Image container: `relative overflow-clip rounded-xl bg-[#F3F3F3]` (light gray even in dark mode),
  default aspect **`aspect-[13/16]` portrait** (square only in the sidebar variant);
  img `absolute inset-0 h-full w-full`, object-fit cover when near-square else contain,
  object-top for portrait; hover scale `group-hover:scale-[1.02]` on card presentation.
  Merchant badge overlay: absolute `start-2 top-2`, neutral/warning chip, truncated.
- Text block: `flex flex-col gap-1 px-1`.
- Title: `line-clamp-2 text-sm font-medium text-default` (12px medium!).
- Price/merchant row: `text-sm text-secondary`, `·`-separated, merchant truncates.
- Description: `line-clamp-2 text-sm text-secondary`.
- Rating: `text-sm text-secondary`, format `4.5` or `4.5 (1.2K)`.
- Hero variant: `text-lg font-semibold` title, aspect-1.45 image landscape on mobile.
- Block (compact) variant: `flex-row gap-4 py-2`, image `size-22.5` (90px) with `border border-default`,
  rounded-2xl.


## Local business / entity metadata (modules t0R7, iNJb)
- Entity detail title: `text-card-title` = **22px/28px, weight 510**, break-words.
- Metadata rows: `flex min-h-11 items-center gap-4` (44px rows, 16px gutter); text `text-base font-medium`.
- Metadata inline lists: `flex min-w-0 flex-wrap gap-2`.
- Section separation: `mt-3 border-t border-default`.
- Action pills: `h-7.5 px-4` (30px), primary solid (black in light) or `border-default` outline.
- Verification/claim rows use `text-sm text-secondary` with 14px icons.

## Notes / gaps
- App-widget internals (Pizzazz restaurant cards/detail, mosaic, map panels in the Figma frames)
  render inside sandboxed iframes and are NOT in this source. Use the Figma geometry for those,
  but express them in the native design language above.
- Map canvas: module `ZDRB ChatGptMapboxCanvas` (50KB, Mapbox-based); mock server exposes
  `/local/restaurants` places fixtures. Extraction pending.
- Widget host: `Mmh4 ChatGptEcosystemWidgetContent` + `TU9V` (iframe sandbox, inline vs dialog/fullscreen
  display modes). Extraction pending.
- Image lightbox: `BuMe ChatGptImageLightbox` — extraction pending.
- Composer: form is `relative flex flex-col gap-2` in the 768px column; send button token-sized
  black/white circle. Detailed extraction pending.

## Live-replica access recipe (browser is containerized; cannot reach host loopback)
1. `cd frontend/web-frontend-source && python3 server/app.py` (binds 127.0.0.1:4173).
2. `python3 /tmp/injectproxy.py 4176 4173` — host-forwarding proxy on 0.0.0.0:4176 that injects a
   `crypto.randomUUID` polyfill into HTML (needed because http over IP is not a secure context).
3. Navigate the containerized browser to `http://172.17.0.1:4176/` (docker0 host IP).
4. Deep links redirect to `/`; navigate client-side by clicking links instead.

## Port status (2026-12-27 round 1, verified in storybook renders)

Ported and verified with computed-style measurements at 390px and 1280px:

- OpenUI media carousel: container-relative widths — 2-up `(100cqi - 1rem)/2` below 36rem,
  3-up `(100cqi - 2rem)/3` at/above (`.carouselRegion` is the inline-size container); gap 16px;
  arrows hidden below md/coarse pointers; snap-x mandatory; hidden scrollbar.
- Media cards: square cover images, `radius-xl` + permanent `#f3f3f3` backdrop (also in dark —
  matches the reference), text inset 4px, title 12px/17px weight 500 line-clamp-2,
  captions 12px secondary line-clamp-2, no card chrome. Card typography is owned by the card
  structure (overrides component-level sizes inside image-first carousel items).
- OpenUI type scale: Text xs 11/15 · sm 12/17 · md 14/21 · lg 16/25; Caption 12/17;
  Title sm 14/20 · md 16/25 · lg 22/28 (= card-title) · xl 28/39 · 2xl 36/48 · 3xl 48/58.
- Transcript: assistant markdown body line-height corrected 22px → 1.625 (16/26 as measured);
  user bubble geometry aligned — max-width 70%, padding 10px 16px, radius 22px, line-height 1.625.
  ~~Bubble color matches the reference accent tint~~ — SUPERSEDED 2026-12-31: the product
  accent settled on monochrome inversion per DESIGN.md, so the user bubble is the neutral
  HeroUI default surface and the blue tint port was reversed. Geometry still stands.
- Buttons: `.button--primary` now inverts the canvas (#0d0d0d light / white dark, 80%/90%
  hover/press steps) instead of the blue accent — matches both DESIGN.md and the reference.
  `.button--secondary` foreground neutralized to default ink (#f3f3f3/#0d0d0d as measured).
- Verification fixture: `OpenUiMediaCarousel` story in design/ComponentCatalog.stories.tsx
  (accepts `openui` URL param for ad-hoc programs; DSL root must be `root = ...`).

Deliberate deviations documented: card image aspect is square cover (the reference's 13/16
portrait + contain is product-cutout-specific); radius-xl reads 10px here vs 12px upstream.

## Round 2 measurements (composer, send, map, entity detail)

Composer box (measured authentic light default, desktop):
- radius 26px, no visible border — the hairline lives inside the shadow stack:
  `0 0 0 1px rgb(0 0 0 / 4%), 0 2px 8px rgb(0 0 0 / 4%), 0 4px 80px 8px rgb(0 0 0 / 2.4%)`.
- dark scheme: no border either; inset hairline highlight `inset 0 0 1px rgb(255 255 255 / 20%)`.
- editor text 16px/26px (same as transcript body).

Send button (both states measured):
- constant accent blue `#2c67c5` in both schemes, white icon, 36px circle;
  disabled = same blue at opacity 0.5 (never neutral).
- NOTE on provenance: the shipped CSS resolves `--color-background-composer-primary` to
  #2c67c5 at root level even though the inline `@layer theme` bootstrap seeds monochrome
  (#000 light/#fff dark) — the unlayered app CSS wins the cascade. The 2026-12-28 decision
  to port the blue send button and accent bubble was SUPERSEDED 2026-12-31: the product
  keeps the monochrome inverted accent per DESIGN.md, so this blue measurement is reference
  evidence only, not a porting target.

Map canvas (module ZDRB + consumers AaHX/cELB/TdDl):
- inline embed: `rounded-3xl` (~20-24px), `overflow-hidden`, `bg-surface-secondary` backdrop
  while tiles load.
- the tall composite (`h-115` 460px mobile / `md:h-180` 720px, `md:grid-cols-[5fr_7fr]`
  map+list split) is the EXPANDED places experience, not the inline embed — inline maps in
  Figma frames run ~260px tall at mobile column width. Production default 320px stands.
- floating control chips overlay the canvas at `start-3 top-3` / `end-3 top-3` (z-20).

Entity detail (expanded):
- title reads at card-title measure: 22px/28px weight 510 (upstream variable font).
- metadata rows `min-h-11 gap-4 py-2`; disclosure chips `rounded-lg border-subtle
  bg-surface-secondary/92 px-3 py-2 text-sm`.

Ported in round 2: map container radius/clip/backdrop (`.openUiMap`); expanded entity
title sizing; composer radius 26px + shadow stack per scheme, transparent border with
forced-colors fallback. (The blue send button port from this round was reversed with the
monochrome accent decision — see the superseded note above.)

Still open: image lightbox, widget host inline/fullscreen mechanics, markdown table/code
polish pass, radio-list visual verification fixture, entity side-panel architecture
(reference opens entity details in a side panel, not a modal — architectural, not cosmetic).

## Round 3 (2026-12-28): entity anatomy rebuilt on the source-native row

Measured anatomy (modules RzWK hover card / t0R7 metadata / iNJb detail panel):
- Inline entities are compact horizontal rows, never media mosaics: 64px square thumb
  (`size-16`, rounded-xl, object-cover, `bg-text/10` placeholder), title one-line clamp
  weight 500, meta one-line clamp `text-secondary`, gap-3. No card border/background.
- Multiple photos never form a collage; the detail experience lays them out in a
  horizontal snap strip (same idiom as the product carousel).
- Detail panel: `ps-5 pe-6` padding, metadata rows `min-h-11 gap-4` at text-base
  font-medium, action pills `h-7.5 px-4` with black/white inversion, sections
  separated by `border-t`.
- Map+list composite (AaHX) exists but is the expanded places experience — not how
  inline entities render.

Ported: entity inline rendering rewritten to the row anatomy (first image becomes the
thumb, remaining images only appear in the expanded detail as a snap strip); the mosaic
grid, media card chrome and circular score disc removed; badge is now a small neutral
text pill; model-facing schema guidance updated to match. Verified in storybook:
thumb 64px/radius-10px, title 14px w500, meta 14px `#5d5d5d`.

Chrome alignment this round: light canvas `#fcfcfc` (measured body color); sidebar is
seamless with the canvas (no rail border — measured 0px).

2026-12-31 correction pass: the blue user bubble ported in this round was reversed — the
product accent is monochrome inversion per DESIGN.md, so bubbles and the send button are
neutral. Phone transcript measurements corrected: on a true mobile viewport (overlay
scrollbars) the reference transcript and composer share the same 16px gutters — the
earlier "26px content inset" reading was a desktop `scrollbar-gutter: stable both-edges`
artifact, and the empty home reserves no 10px right gutter. Tool rows in the reference
scan as one line with the target inside the action phrase ("Searched the web for …").
