# Socrates Web SPA migration

> **Status: current production frontend.** `deploy.sh` has built this app by default
> (`SPA_SOURCE=frontend-next`) since 2026-12-08 (commit `849a08226`). `../frontend/` is the
> legacy Vite SPA, kept only as the `SPA_SOURCE=frontend` fallback. New feature work belongs
> here; the legacy tree's design tokens, CSS owners, and architecture guards do not apply to
> this app. (This distinction is also recorded in the root `AGENTS.md` and
> `docs/architecture/README.md` so tooling agents do not target the wrong tree.)

Run this application from `frontend-next/` with Node 22.12 or newer and an existing Socrates API
on port 3037. Set `API_PORT` when that API uses a different local port.

```sh
npm ci --ignore-scripts
npm run dev
```

The development application listens on port 5180. `npm run build` produces a static document
and assets in `build/client`. The server must proxy `/api/v2` to the Socrates API and serve the
generated document for client routes. `deploy.sh` currently defaults to this app through
`SPA_SOURCE=frontend-next`; set `SPA_SOURCE=frontend` to build the legacy Vite app instead.

## Architecture

| Area | Owner |
| --- | --- |
| Document, hydration, route splitting and navigation | React Router Framework, `app/root.tsx` and `app/routes.ts` |
| Controls, overlays, color scheme and design tokens | Mantine, `app/lib/theme.ts` |
| Server reads, invalidation and account cache | TanStack Query, `app/lib/api.ts` and the originating feature |
| Browser UI preferences | Zustand with persisted values |
| Messages in the open conversation | `useConversation.ts`, exposed through assistant-ui ExternalStoreRuntime |
| Chat event decoding and recovery | `features/chat/transport.ts`, with the shared core SSE splitter |
| Icons | Lucide for actions, existing local Lobe Icons and official vendor marks for provider brands |

The SPA root is pre-rendered at build time. Access browser storage inside effects and client event
handlers. Keep the account, CSRF and session wire contracts in the API client. Route features use
the existing session, file and artifact IDs. Never attach an old root or import the legacy boot
entry inside a migrated route.

Use Mantine directly for controls. Feature styles belong beside their route or components. The
phone layout places mode selection in the header and the composer at the bottom. The model and
attachment menus open beside that composer. The palette, wordmark and visual controls belong to
Socrates. The favicon and logo use the existing repository assets.

## UI conventions

Use the public [ChatGPT web interface](https://chatgpt.com/) as a composition reference and
[OpenAI's public UI guidelines](https://developers.openai.com/plugins/concepts/ui-guidelines)
for hierarchy and control states. Those guidelines cover plugin surfaces; they are not the ChatGPT
application's internal design system. Keep Socrates branding and use the existing Mantine controls
rather than adding Apps SDK UI or ChatKit as a second renderer.

The conversation and composer share a 48rem reading measure. Keep the mobile composer above the
keyboard and leave the message body as the main reading surface: tools and reasoning expand inline.
Tool activity is a borderless muted disclosure row whose result sits flush in the column — source
chips on a hairline, code in one soft sheet, output as plain mono text, never a raw JSON dump.
Visualizations and interactive surfaces draw directly on the transcript canvas: spacing and
hairlines separate regions instead of nested cards or tinted washes, titles and captions stay on
the secondary text rung, and chart axes, legends and gridlines sit one step quieter than the data.
Only a bounded exercise (a quiz or flashcard), a code sheet, or a selected state carries a fill.
Use the theme's view gutters, neutral focus color, and grouped overlay surfaces. A control responds
with the 140ms motion token; layout and panels use the 220ms token. Honor reduced motion and retain
keyboard focus and native disclosure behavior. Use the existing Noto Sans SC subset for Chinese
with system fallback for characters beyond the subset.

## Feature comparison with `frontend/`

| Area | Integrated in `frontend-next/` | Remaining parity gaps |
| --- | --- | --- |
| Shell and account | Nested workspace, recent sessions, section/message search, pin/rename/delete, email and GitHub sign-in, email codes, verification and password recovery, `/admin` operator console | Legacy `/profile` redirects to `/settings/account`. The creation surfaces (`/assistants`, `/sites`, `/images`) are intentionally not ported. Verify Clerk/browser-login handoffs and mobile web session compatibility. |
| Chat | SSE send/stop, reasoning and model selection, tutor mode, Markdown/GFM/math, attachments and library-file context, source links, history paging/virtual rows, in-conversation find, dictation, read-aloud, message feedback, copy, regenerate and edit into a new branch | Port legacy composer context/extension actions. Verify branch metadata and preservation of older history against live storage. |
| Sharing | Conversation links, shared chat and exam readers | Artifact sharing and every legacy public alias are not covered. |
| Learning | Exam generation/saved answers, shared grading, tutor learning-mode selection, conversational evidence-based diagnosis, AI-maintained concept definitions and relationships, interactive knowledge-network map with node-level practice, quiz/flashcard/practice/example/proof/derivation cards, automatic persistence of incorrect tutor quiz answers, selectable exercise center with redo/favorites/deletion, cross-session review/resolution, knowledge-boundary confidence and notes | Knowledge snapshots/history and classroom workflow remain gaps. |
| Workspaces and files | Projects, scheduled tasks with direct form creation, plugin connectors, library uploads, image/video/audio/PDF/text previews, local DOCX/PPTX/XLSX rendering engines (legacy `.doc`/`.ppt`/`.xls` still fall back to server-extracted text) | Custom plugin flows and directory-history parity need review. |
| Tool output | Dedicated visualization and interactive-surface renderers, learning cards, citations/source chips, code and generic tool activity; committed surfaces restore from saved turns | Approval UI and the full set of artifact viewers are not ported. Code execution output is still a plain text sheet. |
| Settings | Account, models, personalization, memory, notifications, data and permissions | Compare remaining legacy panels and verify writes and permission flows with a live test account. |

`frontend-next/` does not import the legacy Mount Registry or Legacy Bridge. The legacy debt report
measures only the `frontend/` tree; it is not a production-source status report after the
`SPA_SOURCE` switch. Reproduce that legacy-tree count with
`node frontend/scripts/check-dual-stack.mjs --report` from the repository root.

The two trees also use separate component systems: `frontend-next/` uses Mantine and Lucide,
while `frontend/` uses its local React UI primitives, Base UI overlays and centralized icon
pipeline. When porting a surface, compare focus behavior, control sizing, menu/dialog lifecycle,
theme states and mobile interaction explicitly; similar component names do not imply parity.

## Migration gate gaps

`deploy.sh` defaults to `frontend-next/`, and `.github/workflows/ci.yml` carries a dedicated
`frontend-next` lane (install, typecheck, lint, unit tests, build, Playwright) in the merge gate.
Automated coverage is the chat transport and library preview-kind unit tests plus the workspace
and library office-preview Playwright specs; the route and feature parity above is not yet
exercised broadly.

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

The Playwright spec serves the compiled SPA and intercepts API calls inside the test browser.
The application uses only the configured API at runtime. Live provider and authenticated
production acceptance are separate from those tests.
