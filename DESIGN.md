# Socrates design system — production Web

**Scope:** `frontend-next/` (React Router, Mantine, Apps SDK UI, assistant-ui) — the only
production web tree. The legacy Vite `frontend/` tree has been deleted; its historical
contract is [DESIGN.legacy.md](DESIGN.legacy.md) and is not a current reference.
The Android client owns its native design. Do not transplant Web CSS into either client.

## Sources and authority

- [OpenAI Apps SDK UI](https://github.com/openai/apps-sdk-ui) — pinned npm version in
  `frontend-next/package.json`; reusable controls, theme semantics, icons, accessibility.
- [OpenAI UI guidelines](https://developers.openai.com/plugins/concepts/ui-guidelines) — conversation
  surfaces, visual hierarchy, responsive layout, interaction and accessibility.
- [OpenAI engineering notes on ChatGPT apps](https://developers.openai.com/blog/15-lessons-building-chatgpt-apps) — keep contextual UI state and pick each surface for its job.
- [shadcn theming](https://ui.shadcn.com/docs/theming) — semantic roles over ad hoc values, not a second theme stack.
- [OpenAI frontend guidance](https://developers.openai.com/api/docs/guides/frontend-prompt) —
  feature-complete states, stable geometry, restrained decoration, screenshot verification.
- [ChatKit widgets](https://developers.openai.com/api/docs/guides/chatkit-widgets) and
  [actions](https://developers.openai.com/api/docs/guides/chatkit-actions) — patterns for interactive
  results, not a required runtime or backend.
- [OpenAI brand guidelines](https://openai.com/brand/) — third-party marks are not Socrates branding.

These public materials are design references, not ChatGPT's internal specification. **By product
owner decision (2026-12-21), Socrates web surfaces may closely mirror a third-party reference
interface, including reproducing its proprietary interface layout, tokens and interaction
patterns 1:1.** Keep Socrates' own brand name, functional scope and product-specific pages where
they differ; never present third-party brand marks or assets as Socrates branding. The actual
pinned package, theme source and accepted Socrates tests are authoritative for implementation; do
not turn a measurement or generic prompt into an undocumented global token.

### Web activity in a conversation

- While tools stream, show one stable activity entry, not a rotating stack of transient rows.
  On completion report only distinct valid sources returned by successful searches and page reads. This count
  doesn't mean that the model read every page. Offer details on demand and keep results in prose.
- Source rows show the page title first and the host separately, using a single list and preserving
  mobile tap targets. Keep a bare lookup's Sources control after the prose; never show a duplicate.

- Update the current action in place. Keep individual lookup failures offstage.
  Preserve successful links in Sources and state remaining material limitations in the answer.

### Phone navigation drawer

- Separate section shortcuts, conversation history, and the fixed bottom actions. Make new chat the
  only filled command; group search, settings, and account as secondary actions.
- Use one quiet pill for the current conversation, one overflow menu per row, and existing 44 px
  touch targets. Keep related chat actions in the menu rather than adding a second trailing control.
- Use pure black ink on white and pure white ink on black in the standard theme. Show selection
  with a single neutral fill, not a second text color.
- Only the list scrolls. Keep the footer out of the scroll area and clear of the bottom safe area.
  Closing the drawer returns to its trigger; dismissing search returns to its drawer shortcut.

### Interactive results inside an answer

- Use an inline widget when the user can learn or act without leaving the answer: a chart with
  controls, small comparison, or focused calculator. Do not repeat its content in a tool card.
- Use an expanded workspace for long reports, multi-panel editing, and page-sized visualizations.
  Keep contextual access to the conversation and preserve inputs when moving between views.
- Load the renderer only for answers that use it. Show prose and the composer independently of
  renderer loading, and keep a local source fallback if the renderer cannot load. An unfinished
  generated program must not run actions. Render validated declarative components, not arbitrary
  model-supplied scripts.
- For dashboards, place one filter above the results. Derive metrics, chart and detail table from
  the same filtered rows; keep units visible and show a clear empty state instead of a blank chart.
- Track model/tool latency separately from browser readiness. A faster renderer is not evidence
  that the provider generated tokens faster.

## Owners and component selection

| Concern | Single owner |
| --- | --- |
| Semantic palette, typography, geometry and motion | [app/theme.css](frontend-next/app/theme.css) |
| Mantine variants, overlays and reduced motion | [app/lib/theme.ts](frontend-next/app/lib/theme.ts) |
| SDK CSS integration | [app/sdk-ui.css](frontend-next/app/sdk-ui.css) |
| Global focus and page styling | [app/styles.css](frontend-next/app/styles.css) |
| Shared UI and icon vocabulary | [app/ui](frontend-next/app/ui) |
| Component selection and examples | [Component registry](frontend-next/design/COMPONENTS.md) |
| Feature-specific styles | CSS modules beside their owning feature |

SDK controls are preferred where an equivalent fits the established behavior. Mantine owns
layout and focus-managed dialogs, drawers, and provider state. Keep a single theme preference;
avoid duplicate control implementations, extra UI libraries or unneeded wrappers. Reuse
`app/ui/icons.tsx` for standard glyphs; add a semantic role there when needed. SDK is the first
choice, approved fallbacks stay in that file. Provider marks and data/educational SVGs are distinct.

**Brand assets:** `assets/brand/` owns the artwork. Use `BrandMark` inside product chrome;
`scripts/render-brand-assets.mjs` updates the raster aliases used by marketing and the app.
The standalone status HTML uses the same published raster at `https://topodrive.top/favicon.png`
because the status vhost publishes the HTML but not its own brand image. Provider marks remain separate.

## Visual grammar

- Reading and actual work are primary. Keep navigation quiet, place actions where they are used,
  reserve color for meaning and emphasis, and avoid decorative gradients or nested cards.
- Apply semantic `--sc-*` roles. Do not put a second palette/geometry ladder in a route. The
  default palettes alias SDK semantics.
- Page and sidebar: `--sc-canvas` / `--sc-sidebar`; content surface: `--sc-panel`;
  overlay: `--sc-float` / `--sc-dialog`; hover/selected: `--sc-hover` / `--sc-active`.
  Text: `--sc-text`, `--sc-dimmed`, `--sc-faint`; borders: `--sc-line*`;
  action: `--sc-action` / `--sc-action-text`. Test contrast on the actual surface.
- Use the existing UI/CJK/monospace font variables. The application UI follows ChatGPT's measured
  system sans/mono stack (2026-12-21); Inter, JetBrains Mono and Newsreader remain loaded only as
  document/slide artwork faces for the library studio. Align prose, formulas and code, and don't
  introduce unlicensed fonts. Keep hierarchy economical and permit text wrapping and zoom.
- Common control targets are 32/36 px desktop and 44 px mobile/coarse pointer; use
  `--sc-control-small`, `--sc-control`, `--sc-control-touch`. Use the row/control/panel/menu/dialog/
  composer/bubble/pill radius roles, not arbitrary numbers. The main reading measure is 48rem,
  phone transcript gutters 16px, and the mobile breakpoint is 48em.
- Use existing `--sc-motion-*` and easing roles. Animate orientation and feedback, not every
  incoming token. No `transition: all`. Respect reduced motion, forced colors and focus return.
- For new design tokens, document the role and its consumers, and update the theme centrally.
  Content-specific artwork/chart colors and geometries are exceptions, not structural UI styles.

### Token roles established during migration

- Radius: compact controls and inline code use `--sc-radius-compact` (6px);
  true circular geometry uses `--sc-radius-circle` (50%), not the pill radius.
  Existing responsive/rem geometry stays responsive; avoid converting it to px.
- Motion: press, loading reveal, content reveal, slider drag, source stagger and
  recurring busy indicators have named roles in `app/theme.css`. They preserve
  established timings and existing reduced-motion guards; startup recovery delays
  and the reduced-motion nonzero sentinel are not ordinary animation tokens.
  Continuous busy pulses (tool/figure activity dots) use the symmetric
  `--sc-ease-pulse`; transform sheens stay linear so their cadence does not
  accelerate or stall at the loop boundary.
- Document paper and media overlays have fixed content roles that intentionally
  do not flip with appearance. Syntax and file-type accents remain scheme-aware.
  Default-dark mobile drawer, editor and attachment roles remain scoped to their
  original consumers; do not reuse these as a general palette.
- Type and spacing: font sizes use the `--sc-fs-*` ladder (2xs–2xl, with
  `--sc-fs-body` for transcript prose), line heights use `--sc-leading-*`
  (tight/snug/normal/prose), and weights use `--sc-weight-regular|medium|bold|strong`.
  Gaps, padding and margins use the rem `--sc-sp-*` rungs; px stays for
  hairlines and control geometry. Function-based fluid sizes (calc/clamp) are
  geometry, not ladder rungs.
- Figures and data: `--sc-figure-gutter` is the shared padding inside figure and
  chart-widget frames; `--sc-chart-line` and `--sc-chart-grid` are the scheme-aware
  chart axis and grid roles. All chart, figure and sandboxed-document colours are
  resolved through one owner, `features/chat/viz/themeColors.ts`; the literals in
  that module are first-paint fallbacks only and match the SDK steps. Series remain
  on `--sc-data-1..6`; fixed media/artwork colors are not chart roles.
  `--sc-note-1..4` are scheme-aware whiteboard sticky-note tints of the data palette
  with `--sc-text` as ink (consumer: `viz/Whiteboard.tsx` and `chat.module.css`).
  `--sc-motion-chart-in` / `--sc-motion-chart-update` alias the 200ms/100ms chart
  runtime durations; the chart runtime animates settled updates (first paint draws
  immediately) and disables motion under reduced motion. ECharts accepts named
  easing curves only, so `cubicOut` is the documented engine-side match for the
  theme's decelerating enter curve.
  Fixed media roles added for the sent-image lightbox (`--sc-media-viewer-*`) and
  the near-white tile behind dark non-mono connector marks (`--sc-mark-tile`) never
  flip with the appearance.
- Ink and fixed media roles added during the studio pass: `--sc-text-success`
  is the confirmed-outcome green (SDK green steps, 4.6:1 light / 7.5:1 dark)
  and `--sc-text-danger` the failure ink (SDK red steps, 6.0:1 light / 6.8:1
  dark); both replace Mantine `c="teal|red"`, whose text shades measure 2.5:1
  and 3.2:1 on the light canvas. One-line outcomes use the `scTextSuccess` /
  `scTextDanger` utilities in `app/styles.css`; component variants keep their
  own color props. `--sc-presenter-*` describe the
  fullscreen slide presenter only — a fixed stage that never flips with the
  appearance, because the slide paper behind it is already a fixed document
  surface. Do not reuse the presenter roles for ordinary dark chrome.
- `--sc-faint` is tertiary ink (timestamps, unit labels, the prose link rule,
  small caps labels), so it must clear AA on the surface it sits on: the light
  step is measured at 4.9:1 on the canvas and 4.5:1 on the user bubble. A
  darker or lighter substitute has to keep both figures.
- Standard dark controls: use the SDK segmented thumb (or `--sc-segment-selected`
  for a locally styled track) for mutually exclusive choices, never the adjacent
  editor/menu surface. Use `--sc-sidebar-hover` and `--sc-sidebar-fill` for
  workspace and settings navigation in this palette; leave other palettes on
  their surface-specific fallbacks. Verify focus against the selected fill.
- OpenAI/ChatGPT reference alignment (2026-12-21): the standard palette follows the live
  measured ChatGPT web surfaces and controls (1440/2000 desktop and 390 mobile, light/dark).
  Light: canvas and sidebar `#fcfcfc` with a 1px `rgba(0,0,0,.1)` sidebar edge, white composer
  with a 1px `rgba(0,0,0,.1)` edge and the layered shadow, and user bubble `#edf3fe` with
  `#2451da` ink. Dark: canvas and sidebar `#000000` with a 1px
  `rgba(255,255,255,.15)` sidebar edge, composer `#212121` with a 1px `rgba(255,255,255,.15)`
  edge and `inset 0 0 1px rgba(255,255,255,.2)`, tools menu `#303030`, selected/hover row
  `#383838`, and user bubble `#020562` with `#f6f9ff` ink on desktop and phone (the live
  conversation probe on 2026-12-21 corrected the earlier neutral-bubble assumption; both
  schemes share the 22px `--sc-radius-bubble` and 10/16 padding), plus neutral phone chrome
  (`#212121` menu/drawer, `#1b1b1b` segment track with a `#212121` thumb). **Send discs are
  monochrome in every composer** (white disc with dark arrow in dark;
  black disc with white arrow in light) via `--sc-composer-send` / `--sc-composer-send-ink`;
  blue `#3a83f7` stays reserved for focus, links and real voice controls (no fake voice button
  without a voice feature). Other filled action accents keep the deeper `#3e66bf` (white text
  clears AA at 5.4:1). The switch keeps OpenAI `blue-400`; controls show no focus box/ring in
  normal appearance (hover/active fills and the caret carry feedback; forced colors restores
  the OS outline, and `--sc-focus` remains for find highlights and editing surfaces); avatars
  use the neutral soft SDK surface; filled SDK primary buttons remain monochrome. Typography
  uses the system sans/mono stack: UI 14–16/20–24, home heading 24/28, composer editor 17/24,
  reading prose 16/26 (`--sc-fs-body` + `--sc-leading-prose`), sidebar 14/20. Transcript
  markdown also owns the measured live roles: `--sc-code-surface` (`#f3f3f3` light / `#303030`
  dark), `--sc-code-border` (5% ink/white), `--sc-code-header-ink` (`#5d5d5d` / `#cdcdcd`),
  `--sc-inline-code-bg` (82% `#eeeeee` / 82% `#2a2a2a`), `--sc-quote-bar` (10% ink / 12% white),
  `--sc-table-rule` (5% ink / 6% white), `--sc-message-action-ink` (`#8f8f8f` / `#afafaf`) and
  the mobile header disc shadow `--sc-shadow-chrome-disc` (`0 4px 16px` 5% black).
- Mobile composition (same pass): home shows only the greeting and composer (no
  suggestion chips); the composer is a 96px-minimum two-row shell with a 16px text
  inset, `--sc-radius-composer` (28px) outline, large optical glyphs and a microphone beside
  the monochrome send disc. Once a draft exists, the microphone yields to Send; voice input
  remains available from the empty draft. Mobile chat chrome uses ChatGPT's 61px header
  with 16px inline padding (measured 2026-12-21): a 44px round menu disc on the left
  (filled `#303030` dark / white light, 0.5px 10%/15% hairline edge and
  `--sc-shadow-chrome-disc`, `0 4px 16px` 5% black, with a 24px glyph), the Socrates
  brand wordmark centered on home (20px mark + 18/28 600 in `--sc-text`) or the
  centered conversation title/options control on threads, and 44px trailing actions.
  The home Chat/Tutor segmented control is removed; conversation mode lives in the
  phone navigation drawer (label + 40px two-option segmented pill with 44px touch
  targets; choosing a mode closes the drawer) and in the desktop More menu.
  Desktop/page scrollbars stay thin (`scrollbar-width: thin`, 16% ink/white on
  transparent); phones hide native scrollbars (`scrollbar-width: none`) like the
  mobile reference. The phone tools menu is ChatGPT's compact card — 224px wide, 20px radius, a 94%-alpha
  surface (`#212121` in dark, white in light) with a 1px `--sc-phone-menu-border`
  (10% ink light, 15% white dark) and `--sc-shadow-phone-menu` (`0 8px 32px`), 6px
  panel padding, and one single-column list of 44px rows at `--sc-radius-menu-item`
  (14px) with 4/10/4/4px padding and a 10px gap. Each row shows a 20px monochrome
  glyph inside a 36px circular well and a 16/24px label; hints moved to title
  tooltips, and there are no group labels or dividers, only a bottom scroll fade;
  the phone thinking-level slider card is 248px wide, 22px
  inset from the composer's left edge, above the field, with its value pill
  opening the model list. The phone composer's model entry is a 36px visual pill
  (44px touch target) showing the model name and current level with a chevron.
- Historical occurrences and remaining review items are recorded in
  [the production UI debt ledger](docs/architecture/debt.md#生产前端-ui-设计债务frontend-next).
  Reduce the baseline only after a real implementation change; never simply
  relocate decorative artwork into the global theme to improve the count.

### Components, activity and figures

- Use one borderless status line during execution, with a 16px role icon, short
  action and optional target. When the turn settles, that work remains as one
  quiet inline trace at the top of the answer: a borderless, fill-free line
  with the outcome verb, count and total duration, whose disclosure opens a
  thin inline step list. The trace is part of the reading column, never a card
  or a second surface. Never expose raw arguments, diagnostics or output in it.
  A turn with unfinished steps keeps the visible execution notice instead of a
  clean trace. Keep results at their own prose boundaries and the Outline above
  the answer. Group evidence in a bounded Sources popover in the settled action
  row.
- Keep static illustrations inline. Fit labels to the displayed size, use theme-aware
  ink and typeset math. Omit zoom controls and standalone expand actions.
- Standalone charts, simulations, illustrations and fenced HTML/SVG/plot
  documents share one quiet frame: `--sc-panel` fill without a visible
  hairline, `--sc-radius-figure` (20px) radius and `--sc-figure-gutter`
  padding. The title uses `--sc-fs-md` + `--sc-weight-medium` in `--sc-dimmed`; the
  caption uses `--sc-fs-md` + `--sc-dimmed` below a hairline. Mermaid
  and other flow diagrams are reading content rather than chrome: they draw
  directly on the transcript canvas with tonal data-color nodes and preserve
  legible geometry through horizontal overflow instead of shrinking into a
  card. A widget panel that groups a chart with controls uses the quiet frame;
  a figure already inside a widget drops its own frame instead of nesting
  cards. Plain interactive results still draw on the transcript canvas; apart
  from the figure frame, only a bounded exercise, a code sheet or a selected
  state carries its own fill.
- Panel titles share the figure title rung. A panel head places live badges
  opposite the title; when there is no title or description, badges start at the
  reading edge instead of floating right. Reset controls are quiet text actions;
  the disabled state paints no filled pill.
- Chart axes and gridlines use `--sc-chart-line` / `--sc-chart-grid`; series use
  `--sc-data-1..6`; cartesian charts use horizontal dashed gridlines only, bars
  cap at 44px wide with a 5px top radius, and heatmaps ramp from the panel surface
  to the chart primary. Tooltips use `--sc-radius-row` and `--sc-shadow-float`.
  Chart motion is 200ms on entry and 100ms on update, and is disabled under
  reduced motion or forced colors. Sandboxed HTML/plot documents resolve the
  active palette's surface, ink, chart, link and danger roles.
- Keep simple icon and pill commands visually compact: paint a 28–32px-high
  control with a 16px role icon and use a transparent hit area of at least
  44px on touch. The hit area does not need a second wrapper, fill or border.
  Use a readable label at the same size between related button variants.
- Match conversation command labels to the transcript reading size: `body` on
  desktop, `base` on phones. Use the same row style in the conversation and
  answer menus: 36px keyboard/mouse and 44px touch hit areas, with the visible
  touch-row fill inset to 36px. Use 16px role icons, quiet hover and keyboard
  focus, and separators only between groups of actions.
  A conversation title is supporting text, not a command. Keep light/dark
  menus on the floating surface without an outline; preserve its boundary in
  forced colors. Composer tools and settings keep their own established layouts.
- In the dialogue shell, use the canvas for chat and the panel tone for the
  Workbench and file dock. The Workbench home uses a soft, pill-shaped search
  field (`--sc-radius-composer`) on the panel tone, with "Open" destinations as
  a 2×2 grid of quiet tiles and a header ellipsis menu for directory pages.
  Keep panel dividers and editable field edges, not idle button outlines.
  The desktop chrome uses fixed ChatGPT metrics (measured 2026-12-21) and
  does not scale linearly with the viewport: the rail is 260px (`--sc-rail-width`)
  with a 56px collapsed rail (`--sc-rail-collapsed`), the chat column and home
  composer are 768px (`--sc-chat-width`, 48rem), the home composer is 52px tall
  with `--sc-radius-composer` (28px), 3/6px hit padding around the 44px controls (32px
  visual disc, matching ChatGPT's 7/10 field inset optically) and a 17px/24px editor.
  The top bar is 61px tall with 8/16px padding and 44px action targets; it carries
  only the conversation title/options on conversation pages and the session
  actions on home, never a model picker. The model and thinking-level entry
  sits inside the message box as a quiet pill (model name, current level and
  chevron) after the plus control; clicking it opens the thinking-effort slider
  card — a value pill above a 4-stop slider that opens the model list when
  chosen, selecting a model returns to the slider. The card is 280px wide on
  desktop (248px on phones), aligned to the composer's left edge, above docked
  and phone composers and below the desktop home field; its thumb stays white
  in both schemes (`--sc-slider-thumb`), the active track uses `--sc-action`.
  Both round composer ends hold 44px circular hit targets (32px visual disc via
  an inset ::before) centered on the cap axis with a bare plus glyph at rest
  and a monochrome send disc (white with dark arrow in dark, black with white
  arrow in light). The docked conversation composer keeps the two-row shell: a
  17px/24px editor line over a quieter pill model/level control and 32px visual
  controls (44px touch targets), with the same monochrome send disc. Its measurement
  mirror matches the editor exactly; transcript prose keeps the `body` reading
  scale (16px). Project scope and capability directives sit inline at the start
  of the editor in `--sc-composer-token`, with the draft continuing after them.
  Both themes draw a 1px composer edge (`--sc-composer-border`: 10% ink light,
  15% white dark; dark adds `inset 0 0 1px 20% white`, light the layered
  shadow). Composer tools open ChatGPT's compact card: 260px wide on desktop
  (aligned to the field's left edge, 6px away, capped at 25rem with a thin
  scrollbar and bottom fade) and 224px on phones. The desktop card uses
  `--sc-radius-menu` (16px), 6px padding, 44px single-line rows at
  `--sc-radius-control` (10px; 6/10px padding, 14/20px labels) with 20px
  monochrome glyphs and no inline hints (hints are title tooltips); the upload
  row carries the shortcut pill. Its surface is `#303030` in dark and white in
  light with `--sc-shadow-menu-card` (dark: `0 8px 16px` 32% black, inset 1px
  20% white and 1px 62% black edge; light: `0 8px 12px` 8% black and 1px 62%
  black edge). Selected tools keep a `#383838` dark fill (`--sc-desktop-edge`)
  and a checkmark; hover uses the neutral hover role. The phone card follows
  Mobile composition above (`--sc-radius-menu-item`, `--sc-phone-menu-border`,
  `--sc-shadow-phone-menu`).
- Conversation transcript and message actions (Phase 4, measured live 2026-12-21):
  the reading column is 768px starting 16px below the top bar. Prose is 16/26 in the
  text ink (`#fff` dark / `#0d0d0d` light), H2 is 18/28 at 600 (`--sc-leading-heading`),
  H1 20/28 and H3 16/26, paragraph/list top margins 8px and block/code/table top margins
  16px; lists inset 32px with no inter-item gap and marker ink inherited; inline code is
  0.93em/500 with a 0.25em radius, no border and `--sc-inline-code-bg` on both phone and
  desktop. User messages are 16/24 bubbles with 10/16 padding, 22px radius and a 70% cap
  (including phones and day-divider rows); turns step 44px from a user action row to the
  reply and 60px from a reply action row to the next user turn on desktop, 20px/40px on
  phones. Blockquotes use normal ink, 16px left padding and a 4px bar drawn as a 2px
  border in `--sc-quote-bar`. Numbers and tables stay 16/26 in prose; tables are 14/20
  (`--sc-leading-table`) with 8px cells, outer-edge padding 0, 600 headers and hairline
  row rules (`--sc-table-rule`). Code fences render one 24px-radius card on
  `--sc-code-surface` with a 1px `--sc-code-border`, a 48px header showing only a 12px
  language label and a 44px top-right copy target inset 8px (plus Socrates' expand action),
  and a 16/26 source body with 0/16/16 padding. The assistant action row reserves 32px on
  desktop with 20px glyphs, 4px gaps, a -4px pull from the prose edge, 8px button corners
  (pill for share) and `--sc-message-action-ink`; phones keep 44px touch targets. The user
  action row sits 4px under the bubble, right-aligned, with 10px button corners, hidden
  until hover/focus on desktop.
- The learning center is a learning dashboard, not a second chat: never add a
  prompt composer, input box or docked chat entry. It shows summary metrics, an
  AI-suggested next step with quiet AI action pills, focus-topic cards grouped
  from tutor sessions, a topic-rooted mind map (central topic connected to
  concept branches, with a detail panel for definition, evidence and
  relationships), and AI-generated exercise cards with show/hide reference
  answers and redo/favorite/delete actions. Tutor interactions hand off to the
  main chat with a prepared prompt. Avoid manual topic forms, self-rating
  controls and configuration panels — the AI chooses the next step from
  server-injected learning records. Connected plugins are discovered by the
  server when relevant, while the composer's Connected apps picker and the
  Workbench's "Use in next message" list stay available as optional, quiet
  shortcuts for the next turn.
- Icon-only controls use circular touch targets (`--sc-radius-circle`): the
  shared `IconButton` behind header actions, tab close, the Workbench ellipsis
  and composer ends are all round at rest, hover and active. The desktop
  sidebar rows are 36px (`--sc-side-row`) with 14px/20px labels, 20px glyphs,
  `--sc-radius-control` (10px) row radius and 6/7px gutters, in a 60px header
  with 44px header controls; its account row is 48px with a 24px avatar.
- Directory search is soft-filled on desktop and phone; the settings rail search
  keeps its quieter 5% fill. Compact fields and search use
  `--sc-radius-control` (10px); the composer uses `--sc-radius-composer` (28px),
  and the Workbench home search borrows the composer radius. The desktop
  sidebar is `--sc-rail-width` (260px fixed) with a 56px collapsed rail; the
  Workbench panel is `--sc-workbench-width` (27.5rem, capped at 40%) with the
  shared 44px search field and 2×2 quiet cards.

### Visual baseline reference

| Layer | Role |
| --- | --- |
| Surfaces | `canvas` (page) → `sidebar`/`soft` (quiet groups) → `panel` (content/figure) → `float`/`dialog` (overlays) |
| Text | `text` primary, `dimmed` secondary, `faint` tertiary (AA on canvas and bubble), `text-success`/`text-danger` one-line outcomes |
| Type | `2xs` 11 · `xs` 12 · `sm` 13 · `md` 14 · `ui` 15 · `base`/`body` 16 prose 16/26 · `composer` 17 editor · `lg` 18 (H2 18/28) · `xl` 20 · `2xl` 24 · `3xl` 26; UI stack is the system sans/mono stack |
| Weights | regular 400 default/body, medium 500 labels/controls, bold 600 titles, buttons and headings, strong 700 display values only |
| Icons | 16 single-line actions, 20 desktop rail/tool-menu/workbench glyphs and message-action glyphs (24 for 2000-era artwork roles), 20 two-line rows and source favicons, 24 empty-state glyphs; icon-only buttons use circular touch targets |
| Geometry | controls 32/36 desktop and 44 mobile/coarse (composer controls 44px hit with 32px visual); radii `compact 6` · `row 8` · `control 10` · `panel 12` · `menu 16` · `figure/dialog 20` · `bubble 22` · `code block 24` · `composer 28` · `pill`; inputs and directory search use `control`; both composers and the Workbench home search use `composer` |
| Spacing | rem `--sc-sp-*` rungs for gaps, padding and margin; px only for hairlines and control geometry |
| Motion | tiers micro 100 · fast 150 · base 200 · large 250 · slow 350; hover/press use fast/micro, content and overlays base, drawers/sliders large, docked composer slow; no `transition: all`; reduced motion and forced colors zero every tier |
| Figures | complex documents share one quiet `FigureCard` frame; Mermaid/flow diagrams read directly on canvas; pending row with busy dot, ready content enters with `--sc-motion-standard`, failures tint trailing status only; expanded/parked states preserve title, caption and actions |
| Exceptions | Fixed artwork/media roles (library covers, presenter stage, media viewer, document paper, mark tile, slide thumbnail shadow), engine-native ECharts easing, connector-mark squircle geometry, the 2px inline text-highlight radius, the studio checklist 22px display step between `xl` and `2xl`, and functional startup/reduced-motion timings are documented, not theme drift |

The design guard enforces literal colors, radii, font sizes, font weights, motion
timings, easing curves and page layers in CSS and JSX `style` objects, plus icon
provenance. New reusable components need an isolated Storybook story; figures and
shared controls use the production theme in the catalog.

## Product interaction contract

Every new workflow needs meaningful entry, input/validation, loading, success, empty, error,
retry/cancel and return states where applicable. Use real events; never present a placeholder
action or simulated success as a completed feature. Preserve drafts, scroll position, focus and
keyboard/IME behavior. Long names, many attachments, slow network and interrupted generation
are normal cases. Labels are localized; icon-only controls have accessible names.

Use conversation surfaces intentionally:

| Surface | Use |
| --- | --- |
| Inline row or card | A result, small decision or focused action; avoid redundant prose, internal scrolling and deep navigation |
| Collection | Comparable visual items with concise metadata, not every ordinary list |
| Expanded workspace | Editing, rich report, diagram, simulation or preview; preserve conversation/context and close/return |
| Persistent compact view | An ongoing activity only when it helps working and reading together |

Reuse the existing tool result protocol and renderer, preserve result identity on replay, and test
actions with real state transitions. Do not replace a complete tool workflow with only a prompt chip.

### Keep the conversation readable

- While work runs, show the latest meaningful activity and a reachable stop control. Keep raw inputs
  and diagnostic details out of the transcript; the settled inline trace carries only public verbs,
  counts and timing.
- Once a quick answer arrives, let inline citations and one compact Sources entry carry the links.
  Do not repeat the same source list in a success card. Keep partial results and recovery visible
  when an interruption or error changes what the user can trust.
- A pasted URL stays clickable on its own. Show a small preview only when fetched metadata adds
  something useful, such as a title or excerpt. Omit character counts, retrieval diagnostics and
  empty preview placeholders. This rule does not hide failures of a user-requested tool or upload.

## Definition of done

1. Read [frontend-next/AGENTS.md](frontend-next/AGENTS.md) and the registry; identify an existing
   component and responsible owner before implementation.
2. Run `npm run lint:design`, `npm run lint`, and `npm run typecheck` in `frontend-next`;
   run the focused unit/e2e tests within the root agent verification budget.
3. Verify actual UI on both themes at desktop (1440×900) and phone (390×844); also test narrow width,
   long labels and the specific affected states. Use reduced motion/keyboard where appropriate.
   Screenshot evidence is a CI/PR artifact, not committed generated output.
4. Update or add a Storybook story for new shared components/variants. Run the isolated
   `npm run build-storybook` when changing stories, theming, or shared UI.
5. Run `npm run test:storybook` for shared component changes after building the catalog.
   CI runs the design ratchet and blocks new literal/token and icon-provenance debt; automated
   accessible-name/geometry checks are not a substitute for visual review. Never regenerate a
   baseline to dismiss a failure. Any justified exception needs a narrow documented reason and a separately reviewed change to the guard, not a raised baseline.
6. Fill the current PR template. State what was actually tested, note unavailable verification,
   and do not claim a screenshot, accessibility audit or functional test passed if it did not run.
