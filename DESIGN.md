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

These public materials are design references, not ChatGPT's internal specification. Use their
principles with Socrates' identity, learning workflows, and existing design decisions. Do not
reproduce proprietary assets or an indistinguishable product interface. The actual pinned package,
theme source and accepted Socrates tests are authoritative for implementation; do not turn a
measurement or generic prompt into an undocumented global token.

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
- Use the existing UI/CJK/monospace font variables; align prose, formulas and code, and don't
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
- OpenAI/ChatGPT reference alignment (2026-12-20): the standard palette follows the
  measured OpenAI surfaces and controls. The dark canvas is `#0d0d0d`, the desktop
  composer is the elevated, borderless `#323232` fill, the wide desktop tools menu is a
  borderless `#2a2a2a` surface, and the selected/hover row is `#383838`; phone menus
  keep `#212121`, and phone chrome uses the `#1b1b1b` segment track with a
  `#212121` thumb, `#cdcdcd` muted labels and `#afafaf` placeholders. The docked
  and phone composer send discs use the saturated reference blue `#4d81ef`; the
  desktop home composer follows the reference's neutral disc (`#d9d9d9` with a
  `#303030` arrow in dark, ink disc in light); other filled action accents
  keep the deeper `#3e66bf` (white text clears AA at 5.4:1). The switch keeps OpenAI
  `blue-400`; controls show no focus
  box/ring in normal appearance (hover/active fills and the caret carry feedback;
  forced colors restores the OS outline, and `--sc-focus` remains for find highlights
  and editing surfaces); avatars use the neutral soft SDK surface; the dark phone
  user bubble is `#0d2736`. Filled SDK primary buttons remain monochrome.
- Mobile composition (same pass): home shows only the greeting and composer (no
  suggestion chips); the composer is a 96px-minimum two-row shell with a 16px text
  inset, 22px-radius outline, large optical glyphs and a microphone beside the blue
  send disc. Once a draft exists, the microphone yields to Send; voice input remains
  available from the empty draft. Conversation chrome is a
  filled round menu trigger on the left and a matching trailing control pill; the
  phone tools menu is one flat single-column list of 44px pill rows
  (16px title/hint, 14px gap, 8px panel padding) with inline hints and no group
  labels or dividers; the phone model picker is 260px wide, 22px inset from the
  composer's left edge, with 16px rows and the elevated surface; the phone mode
  segment is 40px tall with a 44px touch target.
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
  The desktop chrome tracks the 2000px reference through `--sc-ref-w`
  (`max(1440px, min(100vw, 2000px))`) and scales linearly between 1440 and
  2000: the rail is 369px at 2000 (266px at 1440), the chat column and home
  composer are 920px (662px), and the composer is 63px tall (45px) with a
  21px editor (15px at 1440) and a pill radius. Its model/effort trigger sits
  at the start of the top bar. Both round ends hold 42px circular action
  targets (`30px` at 1440) centered on the cap axis with a bare plus glyph at
  rest and a neutral send disc (the reference's `#d9d9d9` dark disc with a
  dark arrow; an ink disc in light). The docked conversation composer keeps
  the two-row shell: a `base` (16px) editor line over a quieter `ui` (15px)
  model/effort text control and 32px visual controls (44px touch targets),
  keeping the blue `--sc-composer-send` disc. Its measurement mirror matches
  the editor exactly; transcript prose keeps the larger `body` reading scale.
  Project scope and capability directives sit inline at the start of the
  editor in `--sc-composer-token`, with the draft continuing after them. The
  composer is borderless in both themes: its fill and resting shadow carry the
  edge. The desktop composer tools menu mirrors the reference: exactly as wide
  as the composer, capped at `calc(--sc-ref-w * 458 / 2000)` (330px at 1440,
  458px at 2000) with a thin scrollbar and bottom fade, 22px radius, 10/11px
  panel padding and 40px rows on a 2.5px gap (11px radius). Each flat row
  carries a 24px role glyph, a 19px title, a 17.5px inline hint in a dimmed
  ink and the upload shortcut pill; selected tools keep a `#383838` fill and
  a checkmark.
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
  sidebar rows are 43px at 2000 (31px at 1440) with 21.7px labels, 24px
  glyphs and a 15px row radius, and its account row scales the same way.
- Directory search is soft-filled on desktop and phone; the settings rail search
  keeps its quieter 5% fill. Compact fields and search use
  `--sc-radius-control` (10px); the composer uses `--sc-radius-composer` (22px),
  the desktop home pill uses `--sc-radius-pill`, and the Workbench home search
  borrows the composer radius. The desktop sidebar is `--sc-rail-width`
  (266px at 1440 to 369px at 2000) with a 52px collapsed rail; the Workbench
  panel scales from 440px to 611px with a 70px search pill and 123px 2×2
  cards at 2000.

### Visual baseline reference

| Layer | Role |
| --- | --- |
| Surfaces | `canvas` (page) → `sidebar`/`soft` (quiet groups) → `panel` (content/figure) → `float`/`dialog` (overlays) |
| Text | `text` primary, `dimmed` secondary, `faint` tertiary (AA on canvas and bubble), `text-success`/`text-danger` one-line outcomes |
| Type | `2xs` 11 · `xs` 12 · `sm` 13 · `md` 14 · `ui` 15 · `base` 16 · `body` 17 prose · `lg` 18 · `xl` 20 · `2xl` 24 · `3xl` 26 |
| Weights | regular 400 default/body, medium 500 labels/controls, bold 600 titles and headings, strong 700 display values only |
| Icons | 16 single-line actions, 24 desktop rail/tool-menu/workbench glyphs (17px at 1440), 20 two-line rows and source favicons, 24 empty-state glyphs; icon-only buttons use circular touch targets |
| Geometry | controls 32/36 desktop and 44 mobile/coarse; radii `compact 6` · `row 8` · `control 10` · `panel 12` · `menu 16` · `figure/dialog/bubble 20` · `composer 22` · `pill`; inputs and directory search use `control`; the docked composer uses `composer`, the desktop home composer uses `pill`, and the Workbench home search borrows `composer` |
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
