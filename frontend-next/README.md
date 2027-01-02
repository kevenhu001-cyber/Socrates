# Socrates Web SPA

> **Status: production frontend.** `deploy.sh` builds this React Router application.
> The current visual contract is [DESIGN.md](../DESIGN.md). HeroUI v3 supplies
> the production component library and theme.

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
| Controls and overlays | HeroUI v3 and React Aria, loaded through `app/heroui.css` |
| Layout and appearance | CSS layout, HeroUI theme roles, and persisted appearance in `app/lib/display.ts` |
| Icons | Shared glyph names in `app/ui/icons.tsx` |
| Server reads, invalidation and account cache | TanStack Query, `app/lib/api.ts` and the originating feature |
| Browser UI preferences | Zustand with persisted values |
| Messages in the open conversation | `useConversation.ts`, exposed through assistant-ui ExternalStoreRuntime |
| Chat event decoding and recovery | `features/chat/transport.ts`, with the shared core SSE splitter |
| Provider and site marks | Existing vendor assets and site favicons; separate from action icons |

The SPA root is pre-rendered at build time. Access browser storage inside effects and client event
handlers. Keep the account, CSRF and session wire contracts in the API client. Route features use
the existing session, file and artifact IDs. Never attach an old root or import the legacy boot
entry inside a migrated route.

Use HeroUI for controls, drawers and dialogs. Feature styles belong beside their route or components. The
desktop composers put the model and thinking-level entry inside the message box, while Chat/Tutor lives in navigation. On phones the composer is intentionally two rows: the input row plus a quiet control row that keeps attachment, the model entry and dictation visible at low weight. On phones the attachment
menu carries capture, project, plugin and template entries.
Incognito is available in the upper-right corner. Search lives in the navigation drawer.
The interface uses HeroUI's semantic palette and control states. The favicon, logo and wordmark use the existing Socrates assets.

## UI conventions

The authoritative production contract is [DESIGN.md](../DESIGN.md) and [AGENTS.md](AGENTS.md).
Use the [component registry](design/COMPONENTS.md) and the isolated Storybook catalog
(`npm run storybook`) when developing reusable UI.

The interface is a dark-first learning workspace using HeroUI's default component variants,
neutral surfaces and semantic color roles. Use the [HeroUI React docs](https://heroui.com/docs/react)
and [official Storybook](https://storybook-v3.heroui.com/) for component anatomy and examples.

Use HeroUI components directly when a feature needs no shared composition. Shared form and
overlay owners in `app/ui/` wire up recurring workflow behavior. Feature CSS handles layout,
reading measure and specialized AI surfaces. The existing color-scheme preference drives
HeroUI's document-level theme. Provider and connector marks remain brand assets.

Search fields in Library, Projects, Plugins, Learning, and Scheduled tasks share `DirectorySearch`.
`DirectorySegments` provides segmented filtering with keyboard behavior and touch targets.
Settings uses the existing rail on desktop and grouped navigation on phones, preserving route and
return focus.

The conversation and composer share a comfortable reading measure. Tool activity stays concise,
sources remain available after generation, figures and interactive results preserve their paragraph
position, and rich surfaces use the existing state-preserving expansion behavior. Streaming should
not steal scroll position from a reader who has moved into history.

### Streaming prose and math

[Claude’s Messages API](https://platform.claude.com/docs/en/build-with-claude/streaming)
exposes text as SSE `text_delta` events inside content blocks. A delta is not a complete
Markdown or LaTeX token. Anthropic’s [open-source assistant-ui quickstart](https://github.com/anthropics/anthropic-quickstarts/blob/main/managed-agents/assistant-ui/components/assistant-ui/markdown-text.tsx)
uses `MarkdownTextPrimitive` with `defer` and `remark-gfm`, with no math plugin in that example.
That is sample code, not the Claude web app; Anthropic’s [help article on equations](https://support.claude.com/en/articles/10366421-how-does-claude-handle-mathematical-equations-and-calculations)
does not identify the app’s typesetting engine or buffering strategy.

Socrates keeps the existing frame-paced prose stream. Each new block settles in once as it
opens (`@starting-style`, so a block never restarts while it fills) and then streams at full
opacity; a live turn rises in once and loaded history never animates.
Incomplete display equations reserve a centered line from the opening fence. Inline
math keeps a small placeholder once the text can be distinguished from a price. Completed
formulas use the existing memoized KaTeX renderer. Short display equations stay centered,
while equations wider than the reading column scroll from their start. These display-only
choices do not change the stored text or transport. Composer docking and user-triggered
controls retain their own motion.

Use the theme's spacing, type, motion, and semantic color roles where they are reused. Honor
reduced motion, forced colors, keyboard access, focus return, safe areas, text wrapping, zoom, and
both English and Chinese copy. Visual tests should check behavior and relationships rather than
freeze third-party pixel measurements.

## Feature migration coverage

| Area | Integrated in `frontend-next/` | Known gaps |
| --- | --- | --- |
| Shell and account | Nested workspace, recent sessions (time or project groups), move between projects, section/message search, pin/rename/delete, email and GitHub/Google sign-in, email codes, passkeys, TOTP MFA, verification and password recovery, `/admin` operator console | Legacy `/profile` redirects to `/settings/account`. The creation surfaces (`/assistants`, `/sites`, `/images`) are intentionally not ported. Verify browser-login handoffs and mobile web session compatibility. |
| Chat | SSE send/stop, reasoning and model selection, tutor mode, Markdown/GFM/math, attachment drop and library-file context, source links, history paging/virtual rows, in-conversation find, dictation, read-aloud, message feedback, copy, regenerate and edit into a new branch; keyboard prompt templates, previous-prompt recall, and optional connected-app context for the next message (connected plugins are also discovered server-side when relevant) | Remaining extension workflows and rich Canvas editing are not equivalent to the legacy implementation. Verify branch metadata and preservation of older history against live storage. |
| Sharing | Conversation links, shared chat and exam readers, and published artifact links (`/a/:token`) with HTML/SVG/Mermaid/Markdown rendering and a source fallback; the Library artifact menu publishes or revokes a read-only link | Artifact links are unlisted only; there is no public artifact directory or private-link reader. |
| Learning | Learning dashboard (no second chat composer): summary metrics, AI-suggested next step and AI action shortcuts (review, Feynman, blind spots, recall, new exercises); focus topics grouped from tutor sessions; topic-rooted mind map with concept detail, definition, evidence and relationships; AI-generated exercise cards with show/hide answers, redo with AI, favorites and deletion; AI-maintained concept definitions and relationships; automatic persistence of incorrect tutor quiz answers; cross-session review/resolution; knowledge-boundary confidence and notes; exam generation/saved answers and shared grading | Tutor actions hand off to the main chat with a prepared prompt, and the tutor opens with the learner's unresolved mistake book and knowledge map injected by the server. Local progress snapshots exist; cross-device snapshot history and the classroom workflow remain gaps. |
| Workspaces and files | Projects, scheduled tasks with direct form creation, plugin connectors, library uploads, image/video/audio/text previews and a lazy PDF.js viewer with page and zoom controls, local DOCX/PPTX/XLSX rendering engines (legacy `.doc`/`.ppt`/`.xls` still fall back to server-extracted text) | Custom plugin flows and directory-history compatibility needs review. |
| Tool output | Dedicated visualization and interactive-surface renderers, learning cards, citations/source chips, code and generic tool activity; committed surfaces restore from saved turns; execution files support preview and download through the shared library viewer (generated markup renders static and script-free) | Approval UI is not ported. |
| Settings | Account, models, personalization, memory, notifications, data and permissions | Restore settings-search shortcuts to preset providers and review permissions with a live test account. |

### Visualization compatibility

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
web-search results, not private runtime or connector data. Clicking, tapping or
activating a verified citation by keyboard opens an excerpt preview; external
navigation is a separate action. The reply’s Sources panel puts cited pages
before other retrieved pages and shows excerpts only where a verified citation
supplied one. Execution results are shown before the code; output can be copied
without including code or diagnostics.

The reply action row keeps Copy, a source count when available, and More.
Feedback, sharing, reading aloud and regeneration live in More; stopping active
speech stays directly reachable. Sent prompts keep Edit and More, with copy and
share inside the menu. Icons are compact without enlarging the 44px touch targets.

The transcript labels activity from the actual call state. Single actions can show a
short public caption; groups name the batch and report failures, stopped calls, or
missing results separately. Commands and execution output stay behind the step’s
disclosure. Caption text is optional metadata, not an executable argument or a
replacement for the result. The answer explains the result and any limitations,
without repeating the activity log.

Recovery offers one action per reply. Empty searches suggest changing keywords;
explicit non-retryable tool failures do not get a one-click retry. A recovered read
with the same arguments clears the reply-level warning, not the trace of the
failed attempt. If a failed or interrupted reply may have changed external state,
neither the recovery row nor
Regenerate replays it. A retry of an interrupted reply with visible prose starts
another version, leaving the partial reply and its sources accessible.

Live tool rows show reported stages and group counts, not estimated percentages
or uncommitted console output. Stop closes the local stream immediately and waits
briefly for the durable interruption acknowledgement. If unconfirmed, the UI
says so. Completed work remains visible and queued follow-ups stay paused until
the reader explicitly resumes them. Active page reads also receive the turn’s
abort signal.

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
uses an intercepted API; it verifies product behavior, not live provider behavior or any third-party product layout.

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
