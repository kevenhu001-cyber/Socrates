# Socrates Web SPA

> **Status: production frontend.** `deploy.sh` builds this React Router application.
> The legacy Vite SPA has been retired; its design tokens, CSS owners, and architecture
> guards do not apply here.

Run this application from `frontend-next/` with Node 22.12 or newer and an existing Socrates API
on port 3037. Set `API_PORT` when that API uses a different local port.

```sh
npm ci --ignore-scripts
npm run dev
```

When no API is listening on `API_PORT`, the dev server answers `/api/v2/*`
itself from `dev-stub/localApiStub.mjs` (canned account, sessions and a
streaming chat reply, in-memory only) so the shell is previewable without
`server/`. Set `LOCAL_AUTH_BYPASS=0` to always proxy to a real backend, or
`FORCE_LOCAL_AUTH_BYPASS=1` to stub even while one is running. The stub is
dev-server-only (`configureServer`); previews and production builds are
unaffected.

The development application listens on port 5180. `npm run build` produces a static document
and assets in `build/client`. The server must proxy `/api/v2` to the Socrates API and serve the
generated document for client routes.

## Architecture

| Area | Owner |
| --- | --- |
| Document, hydration, route splitting and navigation | React Router Framework, `app/root.tsx` and `app/routes.ts` |
| Controls and icons | OpenAI Apps SDK UI primitives where migrated; `app/ui/icons.tsx` for shared glyph names |
| Layout, dialog/drawer behavior and resolved color scheme | Mantine, `app/lib/theme.ts`, Socrates tokens in `app/theme.css` |
| Server reads, invalidation and account cache | TanStack Query, `app/lib/api.ts` and the originating feature |
| Browser UI preferences | Zustand with persisted values |
| Messages in the open conversation | `useConversation.ts`, exposed through assistant-ui ExternalStoreRuntime |
| Chat event decoding and recovery | `features/chat/transport.ts`, with the shared core SSE splitter |
| Provider and site marks | Existing vendor assets and site favicons; separate from action icons |

The SPA root is pre-rendered at build time. Access browser storage inside effects and client event
handlers. Keep the account, CSRF and session wire contracts in the API client. Route features use
the existing session, file and artifact IDs. Never attach an old root or import the legacy boot
entry inside a migrated route.

Use Apps SDK UI for migrated controls; keep layouts, drawers and dialogs on Mantine. Feature styles belong beside their route or components. The
desktop and phone composers put the model and thinking-level entry inside the message box (a quiet pill after the plus control, opening the 4-stop effort slider card; its value pill opens the model list), while Chat/Tutor lives in the sidebar More menu. On phones the attachment
menu carries capture, project, plugin and template entries.
Incognito is available in the upper-right corner. The top bar is 61px tall with 44px actions and carries no model picker. The three-section
dock opens chat, learning and a menu of directories. Search lives in the navigation drawer.
The palette, wordmark and visual controls belong to Socrates.
The favicon and logo use the existing repository assets.

## UI conventions

The authoritative production contract is [DESIGN.md](../DESIGN.md) and [AGENTS.md](AGENTS.md).
Use the [component registry](design/COMPONENTS.md), `npm run lint:design`, and the isolated
Storybook catalog (`npm run storybook`) when developing reusable UI. Font sizes, weights and
line heights use the `--sc-fs-*`/`--sc-weight-*`/`--sc-leading-*` roles and spacing uses
the rem `--sc-sp-*` rungs — px literals only for hairlines and control geometry.

Use the public [ChatGPT web interface](https://chatgpt.com/) as the composition and token
reference and [OpenAI's public UI guidelines](https://developers.openai.com/plugins/concepts/ui-guidelines)
for hierarchy and control states. By product-owner decision (2026-12-21), closely reproducing the
third-party reference interface 1:1 (layout, tokens, interaction) is allowed; keep Socrates'
brand name, product-specific pages and provider marks.
[Apps SDK UI](https://github.com/openai/apps-sdk-ui/tree/v0.2.2)
provides controls and glyphs, not a second chat renderer. Its theme attribute follows the same
resolved Mantine color scheme; do not add another preference store or a dual control for the same
action. The default light/dark surface, text, border and action tokens alias the SDK's official
semantic palette, with the ChatGPT-measured overrides in [app/theme.css](app/theme.css). The UI
uses ChatGPT's system sans/mono stack; Inter/JetBrains Mono/Newsreader stay as document artwork
faces only.

Use the [2026-12-21 gap audit](../docs/design/chatgpt-ui-gap-audit-2026-12-21.md), the
[desktop reference measurements](../docs/ref/chatgpt-parity.md) and the
[December mobile web captures](../docs/ref/chatgpt-parity-mobile-web-2026-12-06.md) as separate
baselines. Desktop chrome uses fixed ChatGPT metrics (no viewport linear scaling): the sidebar is
260px with a 56px collapsed rail, the chat column and single-row home composer are 768px with a
52px composer height and `--sc-radius-composer` (28px), a bare plus trigger, a monochrome send
disc (white in dark, black in light), and the model/thinking-level pill inside the message box
opening the slider card (value pill -> model list); the 61px top bar holds 44px actions only.
The tools menu is ChatGPT's compact card: 260px wide on desktop (16px radius, 6px padding, 44px
single-line rows at 10px radius with 14/20px labels and 20px monochrome glyphs, hints only as
title tooltips, shortcut pill on the upload row) and 224px on phones (20px radius, 44px rows at
14px radius with 16/24px labels and 36px circular 20px icon wells), capped at 25rem/27rem with a
thin scrollbar and bottom fade. The transcript uses the measured conversation styles: 768px column
with 16px top padding, 16/26 prose, 18/28/600 H2, 22px-radius user bubbles (10/16px padding, 16/24px
text, 70% cap, `#edf3fe`/`#2451da` light and `#020562`/`#f6f9ff` dark), 44px/60px desktop and
20px/40px phone turn rhythm, 4px blockquote bars in normal ink, 14/20 tables with 8px cells and
hairline row rules, a unified 24px-radius code card (48px header, 12px language label, 44px copy
target, 0/16/16px padding and 16/26 body), borderless 0.93em/500 inline-code pills, and 32px
message-action targets with 20px glyphs (44px touch) in the measured action ink; the Workbench panel is a fixed 27.5rem (capped at 40%). When the first
message is sent, the same editor docks under the transcript as a two-row shell without remounting
during generation. Mobile chat uses ChatGPT's 61px top bar with 16px gutters: a 44px filled round
menu disc on the left (24px glyph, 0.5px 10%/15% hairline edge and soft 4px shadow), the Socrates
wordmark centered on home (conversation keeps its centered title/options control), and 44px
trailing actions; the home Chat/Tutor segmented control is removed and mode now lives in the
navigation drawer (label + 40px segmented pill with 44px touch targets, closing the drawer on
choice) and the desktop More menu. Desktop page and transcript scrollbars stay thin (16% ink/white
on transparent); phones hide native scrollbars (`scrollbar-width: none`). Mobile keeps the editor
above a control row (96px empty at 390px, growing with
wrapped lines), with 16px composer gutters, 16px transcript gutters, and 44px targets
for attachment, dictation and send; the empty draft keeps the microphone as its single dictation control beside a disabled monochrome send arrow. Motion is for orientation (the first-send dock, opening menus, and changing rail width),
not for replaying history or animating each streaming token. Newly streamed prose blocks fade in
without replaying for appended text; the tail indicator fades away after the reveal. Frosted
chrome is limited to surfaces overlapping the transcript, with opaque fallbacks. Reduce motion
through the shared motion tokens for CSS, Mantine's theme for overlays, and the media query for
the dock.

The [ChatGPT web release notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes)
describe making room for reading during generation and keeping controls close to the composer.
Here the tools card opens 6px from the field edge, aligned to its left side; checked tools retain both a
highlight and a checkmark. Before content arrives, a single dot and an accessible status occupy
one line. Reserve the reply action row until generation settles so revealing controls does not
move the reader. Do not take over scrolling when the reader has moved into history; only the
explicit jump to the latest message uses smooth scrolling. Follow
[W3C C39](https://www.w3.org/WAI/WCAG22/Techniques/css/C39.html) to keep these transitions and the
scroll jump immediate with reduced motion. These are Socrates behaviors and timings, not
measurements of ChatGPT's internal implementation.

Interface glyphs come from `app/ui/icons.tsx`: prefer Apps SDK UI paths and share them
between the shell, composer, settings and directories. The SVG is decorative; put the
localized name on the control. Use 16px for single-line menu items, 20px for sidebar rows,
composer tool-menu rows, rich menu rows and message-action glyphs, 24px for Workbench
card/search icons, and 24px for empty-state glyphs. `IconButton` uses circular 50% touch targets at
32/36px on desktop and 44px on mobile or coarse pointers, independent of the
glyph. Keep provider and connector
brand marks and data SVGs separate from the UI glyphs. For generated geometry, use the same
scale on both axes and scope SVG references such as arrow markers to the figure.

Search fields in Library, Projects, Plugins, Learning and Scheduled tasks share `DirectorySearch`
with the same soft fill on desktop and phone. The settings rail search stays a quieter 5% fill
because it belongs to the navigation rail rather than a directory page.
`DirectorySegments` uses the SDK's keyboard and selection behavior with 44px touch targets
and reduced padding on narrow screens.
Mobile settings use grouped rows with a visible disclosure indicator; the desktop rail
retains its compact navigation. Preserve the route and return keyboard focus to the row
when coming back from a settings detail page.

The conversation and composer share the fixed desktop measure (768px, 48rem) at every desktop viewport. Keep the mobile composer above the
keyboard and leave the message body as the main reading surface. One live status line
tracks the current action and clears when it finishes. The outline stays above the answer.
Figures and other results retain their original paragraph positions. Successful search and
page-read links share the bounded Sources popover in the settled action row. Static SVGs
fit the reading column without expand or zoom controls. The drawing frame measures
labels at their displayed size and typesets mathematical labels with KaTeX.
Standalone charts, simulations, illustrations and fenced HTML/SVG/plot documents share one quiet
frame (`--sc-panel`, no visible hairline, `--sc-radius-figure`, `--sc-figure-gutter`), with a
muted medium title and its caption on the dimmed rung below a hairline. Mermaid and other flow
diagrams read directly on the transcript canvas with tonal data-color nodes; wide diagrams keep
legible geometry and overflow horizontally rather than shrinking into a card. A widget panel that
groups a chart with controls uses the quiet frame; a figure already inside a widget drops its own
frame instead of nesting cards. Plain interactive results still draw on the canvas; apart from the
figure frame, only a bounded exercise, a code sheet or a selected state carries its own fill.
Chart axes and gridlines use `--sc-chart-line` / `--sc-chart-grid`; series use the shared data
palette; tooltips use the menu radius and float shadow; and chart motion follows the 200ms/100ms
motion tiers (disabled under reduced motion). Sandboxed HTML/plot frames inherit the resolved
theme surface, ink, chart and link roles.
Use the theme's view gutters, neutral focus color, and grouped overlay surfaces. Controls use the fast motion token; layout and panels use the standard token. Honor reduced motion and retain
keyboard focus and native disclosure behavior. Use platform CJK fonts first for Chinese, with the GB2312-coverage Noto Sans SC dynamic
subset (`scripts/build-frontend-cjk-subset.py`) as the self-hosted fallback for platforms they do not cover.

## Feature coverage

| Area | Integrated in `frontend-next/` | Remaining parity gaps |
| --- | --- | --- |
| Shell and account | Nested workspace, recent sessions (time or project groups), move between projects, section/message search, pin/rename/delete, email and GitHub/Google sign-in, email codes, passkeys, TOTP MFA, verification and password recovery, `/admin` operator console | Legacy `/profile` redirects to `/settings/account`. The creation surfaces (`/assistants`, `/sites`, `/images`) are intentionally not ported. Verify browser-login handoffs and mobile web session compatibility. |
| Chat | SSE send/stop, reasoning and model selection, tutor mode, Markdown/GFM/math, attachment drop and library-file context, source links, history paging/virtual rows, in-conversation find, dictation, read-aloud, message feedback, copy, regenerate and edit into a new branch; keyboard prompt templates, previous-prompt recall, and optional connected-app context for the next message (connected plugins are also discovered server-side when relevant) | Remaining extension workflows and rich Canvas editing are not equivalent to the legacy implementation. Verify branch metadata and preservation of older history against live storage. |
| Sharing | Conversation links, shared chat and exam readers, and published artifact links (`/a/:token`) with HTML/SVG/Mermaid/Markdown rendering and a source fallback; the Library artifact menu publishes or revokes a read-only link | Artifact links are unlisted only; there is no public artifact directory or private-link reader. |
| Learning | Learning dashboard (no second chat composer): summary metrics, AI-suggested next step and AI action shortcuts (review, Feynman, blind spots, recall, new exercises); focus topics grouped from tutor sessions; topic-rooted mind map with concept detail, definition, evidence and relationships; AI-generated exercise cards with show/hide answers, redo with AI, favorites and deletion; AI-maintained concept definitions and relationships; automatic persistence of incorrect tutor quiz answers; cross-session review/resolution; knowledge-boundary confidence and notes; exam generation/saved answers and shared grading | Tutor actions hand off to the main chat with a prepared prompt, and the tutor opens with the learner's unresolved mistake book and knowledge map injected by the server. Local progress snapshots exist; cross-device snapshot history and the classroom workflow remain gaps. |
| Workspaces and files | Projects, scheduled tasks with direct form creation, plugin connectors, library uploads, image/video/audio/text previews and a lazy PDF.js viewer with page and zoom controls, local DOCX/PPTX/XLSX rendering engines (legacy `.doc`/`.ppt`/`.xls` still fall back to server-extracted text) | Custom plugin flows and directory-history parity need review. |
| Tool output | Dedicated visualization and interactive-surface renderers, learning cards, citations/source chips, code and generic tool activity; committed surfaces restore from saved turns; execution files support preview and download through the shared library viewer (generated markup renders static and script-free) | Approval UI is not ported. |
| Settings | Account, models, personalization, memory, notifications, data and permissions | Restore settings-search shortcuts to preset providers and review permissions with a live test account. |

### Visualization parity

Markdown `plot`, `html`, `viz`, `svg` and `mermaid` fences share preview, source,
copy and expand controls. Completed `socrates-ui` and `sui` fences use the same
renderer as committed tool results. Older messages and public shares can also
restore a validated surface from its completed tool records and accepted edits.
Shares keep local controls available and hide actions that send prompts.
Sandboxed `svg_illustration` and `interactive_simulation` figures post TeX
labels to the parent for KaTeX typesetting, and a failed chart or sandboxed
figure offers Retry and Fix with AI. A failed `plot`/`html`/`viz`/`svg` fence
keeps its source one click away with the same repair action, and a Mermaid
syntax error shows the source plus Fix with AI. Fenced Mermaid diagrams share
the same math pass and the native chart font/theme. Timeline, process,
comparison and number-line cards draw the legacy bespoke SVG layouts; the
drawing is laid out at the card's own width, so a phone gets the narrow
timeline and fewer comparison columns instead of shrunken text. A rendered
sandboxed frame that stays 320px below the viewport for 45s is parked: its
`srcDoc` is dropped, releasing the document and any canvas/WebGL contexts,
and restored when it scrolls back (never while the tab is hidden or the frame
is fullscreen).

The OpenUI reader uses the same 53-component catalog and 59 custom functions
advertised by the server. It renders calculators, sortable tables, step players,
charts, form controls, SVG diagrams and simulation adapters. Remote photos and maps
use the existing same-origin media endpoints and their authentication. MapLibre
loads when a map is rendered and preserves the place list when tiles are unavailable.

Structured chart and diagram templates use ECharts, Plotly, Mermaid, Three.js,
native SVG or a sandboxed HTML frame. ECharts registers the chart families the app
ships. Native figure controls include keyboard point inspection on ECharts,
data tables and CSV for supported payloads, and image export where the stage
supports capture. Ordinary wheel scrolling remains available, with Shift+wheel
chart zoom. Bound function figures update the series on the mounted stage.

Planar fields, contours, vector fields, slices and rotatable spatial views use
the shared demonstration sampler on a worker. The worker transfers raster
buffers to the canvas without copying them. Local geometry supports dragging
free points and editing their coordinates, which recomputes dependent objects.
The native whiteboard supports editing and moving notes and drawing strokes in
the current view. It uses its own local editor. Full GeoGebra command and applet
compatibility and persistent whiteboard edits remain outside the current
implementation. Code-execution markup previews are static.

### Tool rows, sources and approval

Tool results use the turn's text offsets. They land between Markdown blocks, never inside a
code fence, table or equation. Older tools without offsets remain before the answer. Source chips
belong to paragraphs with server-verified quote ranges; a model's numeric markers never invent a
link. The public reader receives those associations only for URLs already present in its shared
web-search results, not private runtime or connector data.

Public search tools are available to the model automatically when relevant.
Connected apps with chat actions are discovered by the server's connector
catalog (`search_connectors` / `get_connector_spec`) whenever they are relevant.
The composer's Connected apps picker and the Workbench's "Use in next message"
list remain as optional shortcuts that ask the model to use chosen apps for the
next message; they do not change permissions or restrict the account's tool
registry, and the selection is not replayed from saved history on regeneration.
Plugin sign-in in `/plugins` is what grants access. Do not add approval UI
without a live server contract.

Check keyboard focus, phone hit areas, dark and light themes, and changes to the original flow
when migrating controls. Do not treat app screenshots as verification of live authentication,
storage, or deployment.

## Migration gate gaps

`deploy.sh` defaults to `frontend-next/`, and `.github/workflows/ci.yml` carries a dedicated
`frontend-next` lane (install, typecheck, lint, unit tests, build, bundle-size gate, Playwright) in the merge gate.
The bundle gate (`npm run lint:bundle`, `scripts/check-frontend-next-bundle-size.mjs`) measures the gzip entry a
first-time visitor downloads plus the raw build inventory against explicit ceilings in
`scripts/frontend-next-bundle-size.baseline.json`; raise a ceiling only in the commit that intentionally grows it.
The workspace Playwright spec covers the desktop composer dock during a held stream, the
outgoing search and connected-app context, keyboard navigation and draft recovery, 320/390px
mobile layouts, and light/dark and reduced-motion states. Narrow and short Chromium viewports
are not a substitute for testing the soft keyboard on a physical phone. The Playwright spec
uses an intercepted API; it does not verify a signed-in ChatGPT layout or live provider behavior.

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run lint:bundle
npm run test:e2e
```

The Playwright spec serves the compiled SPA and intercepts API calls inside the test browser.
The application uses only the configured API at runtime. Live provider and authenticated
production acceptance are separate from those tests.
