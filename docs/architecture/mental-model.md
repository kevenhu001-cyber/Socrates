# Mental model (start here)

This page is the shortest accurate map of the running system. It replaces
historical milestone notes in code comments; when a comment and this page
disagree, fix the comment. The retired Vite SPA is history, not a fallback.

## 1. Composition roots

The production web client is `frontend-next/`, a React Router framework SPA:

```text
frontend-next/app/root.tsx
  ├─ app/routes.ts                    route ownership
  ├─ app/lib/api.ts                   credentialed API client + CSRF handling
  ├─ app/lib/theme.ts                 Mantine/Socrates theme bridge
  ├─ features/chat/useConversation.ts open conversation state
  │   └─ features/chat/transport.ts   SSE transport + durable-turn recovery
  └─ feature route modules            workspace, library, learning, settings, admin
```

React Router owns the document, hydration, route splitting and navigation.
Mantine owns overlay/layout primitives; Apps SDK UI supplies migrated controls
and glyphs; feature CSS modules own feature layout. TanStack Query owns server
read caching and invalidation. Browser preferences use Zustand persistence.
`packages/contracts` and `packages/core` carry shared wire and lifecycle rules;
do not fork those rules into a client feature.

The native Android client is a separate Kotlin/Compose composition root on the
same `/api/v2` contract. Its tool/visualization WebView bundle is built from
`apps/socrates-android/renderer/`; it is not the web SPA and does not use the
retired hybrid workspace.

## 2. One chat turn

```text
composer / tutor action
  └─ frontend-next/app/features/chat/transport.ts
      ├─ POST /api/v2/chat/stream
      │   ├─ consumes named SSE events and OpenAI-compatible delta frames
      │   ├─ routes inline thinking, tool activity, surfaces and citations
      │   └─ retries only transient pre-output failures
      ├─ GET /api/v2/chat-turns/:id        durable snapshot after disconnect
      ├─ GET /api/v2/chat-turns/:id/events replay after the last cursor
      └─ POST /api/v2/chat-turns/:id/interrupt explicit Stop

server
  routes/chat/index.ts           sync /api/chat
  routes/chat/stream.ts          POST /api/chat/stream
  routes/chat/prepare/request.ts prepareChatRequest
  routes/chat/pipeline/          SSE lifecycle, tools, finalisation
  routes/chat/chatTurns.ts       durable turn replay
  routes/workspace/researchJobs.ts durable research jobs (separate contract)
```

`Turn` is the durable server unit; `TurnEvent` is the persisted/streamed
record; `ChatStreamFrame` is the live wire frame. Client-local status must be
derived through the shared reducers instead of a parallel state machine.

## 3. State boundaries

- Server-owned durable state lives in PostgreSQL and is exposed through the
  OpenAPI contract. Do not reconstruct it from local browser storage.
- The open conversation is client runtime state; route features may cache
  server reads through TanStack Query but must invalidate or refresh after
  mutations.
- Browser preferences are local. They must not change wire semantics or hide
  a server failure.
- Android preserves unknown session/message fields when reading and writing;
  the web client should apply the same forward-compatibility rule to wire
  objects it round-trips.
- `packages/core/src/toolRun.ts` is the single tool-run lifecycle. Feature UI
  may project it, but may not define a second lifecycle.

## 4. Styling and UI ownership

Production design rules live in `DESIGN.md`, `frontend-next/AGENTS.md`, and
`frontend-next/design/COMPONENTS.md`. Socrates semantic tokens live in
`frontend-next/app/theme.css`; feature geometry belongs in the owning CSS
module. Do not use retired legacy token files as current sources. Historical
legacy design documents may explain why a decision was made, but they are not
the active contract.

## 5. Deployment shape

`deploy.sh` builds `frontend-next/` and publishes `build/client` to the web
root. The API process does not need the SPA artifact to serve API traffic.
The server also has a development fallback that can serve
`frontend-next/build/client` when that directory exists. There is no legacy
SPA fallback source in the repository.
