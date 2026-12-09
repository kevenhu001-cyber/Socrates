# Socrates Web SPA migration

Run this application from `frontend-next/` with Node 22.12 or newer and an existing Socrates API
on port 3037. Set `API_PORT` when that API uses a different local port.

```sh
npm ci --ignore-scripts
npm run dev
```

The development application listens on port 5180. `npm run build` produces a static document
and assets in `build/client`. The server must proxy `/api/v2` to the Socrates API and serve the
generated document for client routes. Production deployment still builds `frontend/`.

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

## Feature comparison

| Area | Integrated in this directory | Remaining before a production replacement |
| --- | --- | --- |
| Web shell and chat | Sign-in screen, nested workspace, recent sessions, chat and tutor prompts, SSE send and stop, reasoning, generic tool activity, Markdown, math, file selection and upload, history paging and virtual rows | Verify legacy account/OAuth/Clerk handoffs and mobile web session compatibility. Complete workspace navigation actions, per-message feedback, dictation and voice, context tools, and full vendor acceptance. |
| Branches and sharing | Edit and regenerate through a new server session linked to its origin, conversation share links, shared chat and exam readers | Verify branch metadata and older history preservation against live storage. Match artifact sharing and all public aliases. |
| Learning | Exam generation and saved answers through existing services, shared grading from core, tutor learning-mode selection | Tutor onboarding, diagnostic flow, knowledge map and classroom workflow parity. |
| Reading and workspaces | Projects, scheduled tasks, plugin connectors, library uploads and document/media previews | Complete directory history pagination, custom plugin flows, all artifact viewers, Assistants, Sites and image tools. |
| Tool output | SSE events and generic tool records survive streaming and history reads | Port dedicated visualization, code execution, approval and interactive learning card renderers, including restored states. |
| Settings | Account, models, personalization, memory, notifications, data and permissions | Compare all legacy panels and verify writes/permissions with a live test account. |

The new shell has no Mount Registry, manually attached React root or Legacy Bridge import.
The legacy debt report still applies to the production source tree. On the migration branch the
report measured `0 / 0 / 0 / 1 / 0` across its five metrics, including the existing lookup in
`SettingsPageChrome.tsx`. Run `node frontend/scripts/check-dual-stack.mjs --report` from the
repository root to reproduce the count.

```sh
npm run typecheck
npm run lint
npm test -- app/features/chat/transport.test.ts
npm run build
npm run test:e2e -- e2e/workspace.spec.ts
```

The Playwright spec serves the compiled SPA and intercepts API calls inside the test browser.
The application uses only the configured API at runtime. Live provider and authenticated
production acceptance are separate from those tests.
