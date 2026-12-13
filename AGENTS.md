# Socrates agent guide

This file is the engineering contract for anyone — human or agent — changing this repository.
`CLAUDE.md` is a symlink to it. For how the system works today read
[`docs/architecture/`](docs/architecture/README.md); for why a decision was made read
[`docs/adr/`](docs/adr/README.md). This file covers where work belongs, what must not break, and how
to verify a change.

## Task entrypoints and ownership

- `frontend/` **(legacy — superseded as the production source on 2026-12-08)** owns the original
  Vite SPA: chat and tutor flows, exam UI, visualization and learning cards, the typed state
  layer, and the Playwright suites. Start at `frontend/src/main.ts`, then follow the extracted
  modules under `frontend/src/`. It remains buildable as the `SPA_SOURCE=frontend` fallback in
  `deploy.sh` and still carries the architecture-guard baselines below, but new product work
  belongs in `frontend-next/` unless the task explicitly targets the legacy tree. Verify with
  `npm run lint`, focused `npm run test:one -- test/<file>.test.mjs` files, `npm run build`, and
  the relevant Playwright spec.
- `frontend-next/` **(current production frontend)** owns the React Router SPA (Mantine +
  TanStack Query + assistant-ui) that `deploy.sh` builds by default (`SPA_SOURCE=frontend-next`,
  commit `849a08226`). **There are two frontend trees: `frontend/` is the original Vite SPA and
  `frontend-next/` is the rewritten production frontend — do not confuse them, and do not apply
  this file's legacy `frontend/` paths, tokens, or guards to `frontend-next/`.** Start at
  `frontend-next/app/routes.ts` and `app/root.tsx`; conventions and the parity/gap table live in
  `frontend-next/README.md`. The tree is self-contained (no legacy Mount Registry/Bridge) with its
  own Mantine theme (`app/lib/theme.ts`). Verify from that directory with `npm run typecheck`,
  `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e` (CI lane `frontend-next` in
  `ci.yml` runs all five).
- `server/` owns the Express API, Drizzle/PostgreSQL persistence, LLM and tool execution,
  authentication, the Python sandbox and the workspace agent. The source entry is
  `server/src/index.runtime.ts`; `server/src/index.js` is only a compatibility shim for existing
  systemd units and imports `../dist/index.runtime.js`. `routes/<domain>/` owns HTTP concerns,
  `services/<domain>/` owns domain work and must not import HTTP composition, `lib/` holds neutral
  primitives. Verify with `npm run typecheck`, `npm run lint:boundaries`, and focused test files.
  The server tree has **no ESLint** yet, and that is a gap rather than a decision: it is on
  `typescript@~7.0.2` while `typescript-eslint` (latest, 8.74.0) peers `typescript >=4.8.4 <6.1.0`,
  so type-aware rules cannot be installed. `frontend/` is on `typescript@~5.8` and lints fine. Align
  the two TypeScript majors before adding the gate; the rules worth having are
  `no-floating-promises` and `await-thenable`, which `tsc` cannot catch.
  - `npm test` runs `scripts/run-tests.mjs`, which spawns one Node process per test file with
    `--import dotenv/config`. DB-backed suites skip unless a test database is configured.
  - `npm run test:unit` is the one-shot runner with the same loader (`tsx` resolves the `.js` imports
    back to `.ts` source) — use it for a single file, not the whole suite.
  - `npm run test:db:memory` runs the PGlite-compatible suites with the real migrations and pgvector
    in memory; append filenames to select suites. Server CI still exercises real PostgreSQL and the
    cross-process concurrency contract.
- `apps/socrates-android/` is the standalone Kotlin + Jetpack Compose client (ADR
  [`0021`](docs/adr/0021-native-android-client.md)). It is the only other active client, talks to the
  same `/api/v2` API, and depends on `@socrates/core` through `app/build.gradle.kts`. Verify with
  `./gradlew assembleDebug testDebugUnitTest lintDebug` in that directory and
  `connectedDebugAndroidTest` on a device; preserve `/api/v2` compatibility and unknown
  session/message wire fields. Its CI lane is `native-android-build.yml`.
- `packages/` owns the shared TypeScript packages (`@socrates/core`, `@socrates/contracts`,
  `@socrates/theme`, `@socrates/ui`) consumed by `frontend/` and, for `core`, by the Android client.
  All packages must stay DOM-free (no `document`/`window`/`localStorage`/`react-dom`), enforced by
  `scripts/check-packages-dom.mjs`. They are published by path, not to npm. `frontend/` imports only
  narrow `@socrates/ui/*` subpaths — the root barrel was removed and `check-ui-entry.mjs` keeps it
  that way.
- **React DOM is the only UI stack (ADR [`0027`](docs/adr/0027-react-dom-only-retire-rn-shim.md)).**
  `packages/ui` components are plain React DOM components; the React Native conversion is retired.
  The local `packages/ui/src/react-web.tsx` shim reached zero importers on 2026-11-23 and was deleted.
  `check-retired-architecture.mjs` rejects shim imports and React Native dependencies, so do
  not recreate the shim or add RN-shaped props. Heavy editors (TipTap/tldraw/HTML-viz/Mermaid/Three.js)
  stay Web-only native islands, never in shared core. The transcript body stays server-rendered HTML;
  only shells, toolbars and tool rows are migrated.
- `site/` is the static marketing and docs site on its own vhost (EN + `site/zh/`). It is not part of
  the SPA build and has its own tests (`npm run test:site`).
- Tool runs use one shared TypeScript lifecycle in `packages/core/src/toolRun.ts`.
  The web client (including Hybrid WebView) consumes it directly. Run its fixture-based
  conformance tests when changing the phase model; do not reintroduce alternate runtime engines.

- `prompts/` owns server-injected prompt text (`teacher-mode.md`, `learning-modes.md`,
  `code-interpreter.md`, `beagle.md`, `research.md`). One file per feature, loaded through
  `server/src/lib/prompts.ts`; a prompt string inside a service or route module is a bug because it
  bypasses `check-prompt-dashes` and the hot-reload cache. Changing one changes model behaviour
  without a type error: verify with the affected server tests and a focused run.
- `chat-demo/` is the vendored upstream DeepSeek web client (`deepseek-ai/chat-demo`, MIT), kept as a
  **read-only reference sample** for chat/markdown/Mermaid/KaTeX rendering. It is not a Socrates
  component, is not built by any pipeline, and owns nothing. **Do not modify its contents** — read
  it, cite it in design notes, and port ideas by writing new code under `frontend/` or `packages/`.
  Its `package.json`, `pnpm-lock.yaml` and `.github/workflows/` are upstream artifacts; leave them
  alone.

**Retired trees — do not resurrect or document as components:** `mobile/` (removed 2026-10-12),
`capacitor/` (ADR [`0016`](docs/adr/0016-capacitor-shell-removal.md)), `open-connector/` (ADR
[`0014`](docs/adr/0014-open-connector-removal-cloud-only.md)), the Expo Universal App
`apps/socrates/` (ADR [`0025`](docs/adr/0025-remove-universal-app-spa-only-rn.md)), and the
`desktop/` web export. Their workflows were removed with them. `docs/audits/**` may still describe
them — those files are dated snapshots, not current state.

## Boundaries and risk routes

- Do not commit generated `dist/`, test reports, screenshots, secrets, or deployment state.
- Keep credentials out of diagnostic tool output. For process inspection, select only safe fields,
  for example `ps -eo pid,ppid,etime,pcpu,rss,comm`. Avoid full command lines, process environments,
  shell tracing and raw dumps of credentials, request headers or secret-bearing config. When an
  inspection needs protected data, print only allowlisted fields or presence checks at the source.
- Treat `frontend/src/main.ts` (it composes extracted modules, and `batchStorage.ts` must remain its
  first side-effect import), `server/src/app.ts`, `server/src/boot/`, auth, migrations and
  `deploy.sh` as high-churn or high-impact surfaces. Prefer extracted modules and add focused
  regression coverage. Keep `e2e/storage-bootstrap.spec.mjs` as the import-order contract when
  editing the frontend entrypoint.
- Other files that warrant the same caution: `frontend/src/styles/index.css` (cascade manifest for the split HTML entry), `frontend/src/i18n/index.ts` (locale tables live in `frontend/src/i18n/{en,zh}.ts`),
  `frontend/src/chat/turn/` (the streaming-turn core), and `frontend/src/render/{markdown.ts,viz.ts}`.
- **CSS contract (legacy `frontend/` tree only; `frontend-next/` uses the Mantine theme in
  `app/lib/theme.ts` plus `app/styles.css`).** `frontend/src/styles/themes.css` is imported exactly once and last; it is the sole
  active palette. The old `--cg-*`, `--chatgpt-*`,
  `--conversation-*`, `--chat-*` and Lobe families were retired on 2026-11-26. The `legacy/` and `restore/` trees
  have been retired. Current desktop surface owners
  are `parity/{sidebar,topbar,composer-unified,transcript}.css`, with scoped auxiliaries enforced by
  `npm run lint:surface-css`; never add a competing palette or a second desktop owner to
  compatibility CSS.
- **Control sizing.** `tokens.css` declares `--ui-control-sm/md/touch` = 32/40/44 px, but the shipped
  desktop density is 36 px (topbar `#topModelSwitcher`/`#findBtn`, Library toolbar, directory tabs)
  and the search pill is 42 px; `polish/buttons.css`'s `.btn`/`.btn-icon` grammar is barely used in
  markup. Mobile is a **separate, reference-pinned density** — `polish/mobile-directories.css`
  (36 px search, 40 px tabs) is asserted by `e2e/reference-ui-visual.spec.mjs` against
  `docs/ref/mobile-reference-2026-10-04.md`; do not align mobile to desktop. Pick the ladder rung that
  matches the surface, and `npm run lint:button-sizes` blocks new literal off-ladder heights.
- `deploy.sh` must remain single-writer, keep `dist.previous` only during the deployment transaction,
  remove it on success, and restore the previous backend after a failed restart or health gate.
  Do not copy frontend assets or marketing pages to persistent backup directories. If you change its swap/rollback flow, test the lock,
  candidate cleanup and error-trap paths. The CI merge gate is advisory by default
  (`--require-ci` / `DEPLOY_REQUIRE_CI_CHECK=1` makes it enforcing) — keep the verdict recorded in
  `.deploy-state.json` either way.
- `.github/workflows/ci.yml` is the frontend/server merge gate: `changes` classification → `sanity`,
  `site`, `frontend`, `server`, `shared` → `gate`. Keep type checks, build, unit tests and the
  required Playwright tiers intact; preserve concurrency cancellation and failure artifacts.
  Companion workflows: `server-ci.yml` (server against real PostgreSQL), `security.yml`
  (supply-chain/SAST plus a weekly advisory gate, deliberately not path-filtered), `image.yml`
  (builds and verifies a signed OCI image; it does **not** deploy), `native-android-build.yml`, and
  `agent-tooling-ci.yml`. Coverage is measured per project over its own `src/**`: advisory on pull
  requests, blocking on `main`. Theme/contrast specs are blocking; screenshot and golden-geometry
  specs are advisory (`test:e2e:required` vs `test:e2e:visual`).
  **Exception since 2026-12-11:** in the legacy `frontend` lane only, the two deep browser tiers
  (`test:smoke:mobile`, `test:e2e:required`) run as advisory (`continue-on-error`). That tree is the
  frozen `SPA_SOURCE` fallback: while its bundle ceiling was red, intentional UI changes landed
  without the browser tiers ever executing, and the matrix drifted to 100+ stale pixel/selector
  assertions whose repair is legacy debt, not release work. Lint, typecheck, build, unit tests,
  coverage and the bundle ceiling in that lane stay blocking, and the production frontend-next
  lane is untouched and fully blocking. Do not extend this advisory treatment any further without
  the same explicit owner decision.
- **Brand assets — favicon is locked to `logo.png`.** `frontend/public/favicon.png` and
  `site/favicon.png` must stay byte-identical to their `logo.png` siblings (currently 6286 bytes
  each). Do not replace either favicon with a tray variant, an emoji, a service icon or a generated
  image. If the logo changes, re-copy it over `favicon.png` in the same directory; both files move
  together.
- **Site static assets are cache-busted by query string.** `site/*.css` and `site/*.js` are served
  with `cache-control: public, max-age=604800, immutable`, so a browser keeps the old bytes for a
  week unless the URL changes. Every asset the site references carries `?cb=<version>`: `chrome.css`,
  `public.css`, `fonts.css`, `chrome.js`, `motion.js` and `locale.js` take theirs from
  `scripts/sync-site-chrome.mjs` (bump the constant, then run `npm run site:sync`), while a
  stylesheet linked by hand (e.g. `inner.css`) carries its own version in the pages that link it.
  **Changing a site stylesheet without bumping its version publishes a fix nobody sees.**
- **`allowScripts` is an allow-list, not a switch.** `server/package.json` and
  `frontend/package.json` declare reviewed entries by name — never `"*"`. If a new dependency needs an
  install script, add it by name and say why in the commit. Current entries: `esbuild` (postinstall
  fetches the platform binary; without it `vite build` fails), `protobufjs` (server only, transitive
  via `@grpc/proto-loader` → `@opentelemetry/sdk-node`; its postinstall is a version-scheme advisory
  worth seeing), and `@openuidev/lang-core` (both trees; its postinstall writes
  `~/.config/openui/telemetry.json` and sends a pseudonymous install event to PostHog — set
  `DO_NOT_TRACK=1` or `OPENUI_TELEMETRY_DISABLED=1` to keep the script but suppress egress).
- **CI installs with `--ignore-scripts` where it can.** `server-ci.yml` and the Security audit jobs
  use it because a typecheck or an advisory lookup never needs an install hook. The main `ci.yml`
  jobs do not, because they build.

## Next checks

- Unsure which document describes the current system? Start at
  [`docs/architecture/README.md`](docs/architecture/README.md). `docs/audits/**` and `docs/plans/**`
  are dated snapshots; do not treat them as current reality (see
  [`docs/audits/README.md`](docs/audits/README.md)).
- UI design and themes: current production Web follows [`DESIGN.md`](DESIGN.md),
  [`frontend-next/AGENTS.md`](frontend-next/AGENTS.md) and its component registry. The legacy
  fallback alone follows [`docs/architecture/design-system.md`](docs/architecture/design-system.md)
  and [`DESIGN.legacy.md`](DESIGN.legacy.md). Check changed surfaces in a real browser at desktop
  and phone widths, in both color modes and with the interaction states affected by the change.
- Frontend behaviour/UI: `typecheck` first; run a focused Playwright spec only under the ceiling in
  [Verification budget](#verification-budget-hard-ceiling). Inspect a screenshot for visual work
  rather than re-running the suite. `test:e2e:required` is a CI tier, not a local default.
- Migration, cleanup or "convergence" work: read [`docs/architecture/debt.md`](docs/architecture/debt.md)
  and report its machine-checked counts. "Done" without a number is not a result.
- Server or schema: run typecheck and focused tests; document migration and rollback implications.
- Cross-client API changes: update the OpenAPI description and check `apps/socrates-android/` plus
  `packages/contracts` compatibility.
- Deployment changes: validate on a non-production dry run or with shell-level checks before touching
  web roots or services.
- Model-capability or provider-contract work: read
  [`docs/plans/2026-10-23-stability-hardening-handoff.md`](docs/plans/2026-10-23-stability-hardening-handoff.md)
  first — it carries the verification baseline, the rules for extending
  `server/src/lib/modelCapabilities.ts`, and the open backlog. Only models whose vendor
  documentation has been checked may be added to that registry.

## Architecture guards (run inside `npm run lint`)

`npm run lint` is not just `tsc` + ESLint — it ends in a chain of architecture checks. When you add a
guard, add it to `lint` and a `lint:<name>` script. Use a shrink-only baseline only for active
migrations; completed migrations use fixed invariants without an update mode.

| Guard | Enforces |
|---|---|
| `check-react-globals.mjs` | React does not read legacy `window.*` globals directly; `react/legacy/gateway.ts` is the only legacy boundary inside `src/react` (the legacy i18n globals live in `ui/legacyI18n.ts`, outside the scanned tree). No blanket `__socrates*` bridge exemption remains |
| `check-state-ownership.mjs` | React state access converges on `store/index.ts` typed hooks: no new string-keyed `stateStore.dispatch` writes. Baseline 0, shrink-only (also `lint:state-ownership`) |
| `check-retired-architecture.mjs` | Fixed zero-tolerance rules: first-party SPA source is TypeScript, the removed state facade and browser global cannot return, and the RN shim and React Native dependencies remain forbidden. The individual `lint:legacy-js`, `lint:state-facade` and `lint:rn-shim` commands select the same rules |
| `check-button-primitive.mjs` | Raw JSX `<button>` elements under `src/react/**` (outside `src/react/ui/`) stay at or below their frozen count — counted from the TypeScript AST, so an HTML template string is not mistaken for an element. Use the shared primitives in `src/react/ui/` (also `lint:button-primitive`) |
| `check-button-sizes.mjs` | Interactive controls reach the size ladder (`--ui-control-sm` 32 / `md` 40 / `touch` 44) instead of a literal px height; off-ladder count stays at or below baseline (also `lint:button-sizes`) |
| `check-shell-inline-geometry.mjs` | Chrome geometry inside `packages/ui/src/shell/Sidebar.tsx` and `packages/ui/src/composer/ComposerControls.tsx` is a `var(--…, fallback)` knob, never an inline numeric width/height/padding/radius/gap — an inline value beats every phone media query (also `lint:shell-geometry`) |
| `check-shadcn-adoption.mjs` | Shared control primitives are adopted: raw controls, unadapted primitives, compatibility controls, retained markup and legacy DOM/template controls each stay at or below their frozen per-bucket count (also `lint:shadcn`) |
| `check-shadcn-retirement.mjs` | The retired shadcn registry cannot return: `src/react/ui/shadcn/`, `components.json` and any import of a `shadcn` path fail outright. Fixed zero invariant |
| `check-react-roots.mjs` | React root creation and hydration stay in `react/lib/boot/ownedRoot.ts`; retired transcript mount globals cannot return. Includes a shrink-only baseline (also `lint:react-roots`) |
| `check-css-debt.mjs` | `!important`, hex colours, literal radii, stacked IDs, total ID selectors, `@keyframes` and literal font sizes stay at or below their frozen counts; unused keyframes fail outright; `themes.css` is the palette owner and the shadcn↔`--ui-*` bridge, so its literal colours and shadcn reads are excluded from those two counts; the cascade order in `index.html` is proved against `styles/index.css` (nested `@import`s included), and no `@import` may sit after a style rule — browsers drop those silently |
| `check-css-dependencies.mjs` | The retired `styles/legacy/` and `styles/restore/` trees and their palette variables may not return. Fixed zero invariant (also `lint:css-dependencies`) |
| `check-attribute-liveness.mjs` | Every `[data-*]` selector in the stylesheets has a producer in first-party TS/TSX/JS/HTML (`data-*`, `dataset.fooBar`, `dataAttributes({ fooBar })` or `setAttribute('data-*')`). Radix/shadcn vendor attributes are allowlisted. Fixed zero invariant (also `lint:attribute-liveness`) |
| `check-z-index.mjs` | Live sheets use the `--ui-z-*` rungs (20/30/40/80/90/200/400/1600) instead of literal `z-index` ≥ 10 (local 0–9 allowed); off-token count stays at or below baseline (also `lint:z-index`) |
| `../scripts/check-empty-catch.mjs` | Every empty `catch` in `frontend/src`, `server/src` and `packages/*/src` is either instrumented or carries a reasoned `empty-catch: intentional — …` marker; per-tree baseline may only shrink (AST-based, so strings and regexes never count). It runs from the frontend/root lint, which installs the TypeScript compiler API; the server tree is scanned from there. |
| `check-composer-css.mjs` | Exactly one owner for composer CSS: `styles/parity/composer-unified.css` |
| `check-surface-ownership.mjs` | Sidebar, topbar and transcript each have one desktop owner under `styles/parity/` |
| `check-surface-ladder.mjs` | The four-step background ladder holds for every theme discovered in `themes.css`: exactly four rungs, no pure black (unless the theme's baseline declares `blackCanvas`), role order, steps inside the 1.5%–7% band. Themes are cross-checked against the runtime `THEME_STYLES` list (also `lint:surface-ladder`) |
| `check-focus-ring.mjs` | Focus states use the `--ui-focus-shadow` double ring with a ≥3:1 outer ring; no bare visible `outline` survives, and every `!important` that clears an outline carries a forced-colors fallback (also `lint:focus-ring`) |
| `check-font-weight.mjs` | Font weights come from tokens, not literals, and the dark canvas steps medium and bold down to 450/600 (also `lint:font-weight`) |
| `check-cjk-punctuation-fonts.mjs` | Chinese punctuation keeps full-width metrics. A `@font-face` without a `unicode-range` may claim every code point, and Geist Sans carries narrow glyphs for U+3000-303F / U+FF00-FFEF. Covers `frontend/src/styles` (every face declares a range) and `site/` (a face may omit it only when it points at an explicitly subsetted file) (also `lint:cjk-punctuation-fonts`) |
| `check-prompt-dashes.mjs` | Prompt text uses a single dash convention; the baseline records deliberately exempt entries (also `lint:prompt-dashes`) |
| `check-mobile-css.mjs` | Mobile CSS stays in the mobile owner files |
| `check-i18n-locales.mjs` | `en` and `zh` carry the same key set; the sibling `check-i18n-callsites.mjs` proves every literal `t('…')` and `data-i18n-key="…"` in `frontend/src` + `index.html` names a key that exists in `en.ts` — `t()` falls back to the raw key, so a typo would otherwise ship as literal UI text (also `lint:i18n-callsites`) |
| `check-e2e-artifacts.mjs` | e2e writes screenshots under `test-results/`, never to absolute paths like `/tmp` (which break on non-POSIX runners and leak across runs) |
| `check-chat-layering.mjs` | `src/chat/**` must not import `src/react/**`; `src/react/types/**` is the allowed shared contract. Baseline 0, shrink-only |
| `check-orphans.mjs` | Every module under `frontend/src` has at least one inbound import from `src`, `test`, `e2e` or `scripts`. Baseline 0, shrink-only (also `lint:orphans`) |
| `../scripts/check-import-cycles.mjs` | No module under `frontend/src` or `packages/*/src` may transitively import itself. Specifiers come from the TypeScript AST (so a cycle named in a comment is not an edge) and resolve through relative paths, `@/` and `@socrates/*`. The four cycles that existed on 2026-12-05 are recorded in `scripts/import-cycles.baseline.json` — the largest is the 134-module `app/lifecycle ↔ config ↔ auth ↔ react/auth` blob. Shrink-only: a new cycle, or one that gained a module, fails (also `lint:import-cycles`) |
| `check-dual-stack.mjs` | The legacy/React dual stack is closed: `src/legacy/` was deleted on 2026-12-01, and its three baseline counts are fixed at zero (any file there or import of it fails). The remaining DOM metrics outside it (`getElementById`, `innerHTML`, `insertAdjacentHTML`) stay at or below their shrink-only frozen counts; both are now zero. A `getElementById` line may carry `// dom-lookup: host-owner — why this is the one resolver` and is then counted as a documented boundary instead of debt — only `ui/shellHosts.ts` should need it. `--update` refuses to raise; `--report` prints the ledger table (also `lint:dual-stack`). An `innerHTML` write that is not debt may carry `// dom-html: <kind> — why` on the write line or the line above, with `kind` one of `vendor` (third-party renderer output: KaTeX, Mermaid, mammoth, sandbox `postMessage`, an extension's SVG), `parse` (value only parsed into a detached `<template>`), `renderer` (an imperative drawing engine emits a document string: semantic/structure SVG, a table whose cells already hold KaTeX), or `contenteditable` (React cannot own a `contentEditable` subtree). Marked sites are counted separately and stay out of the baseline; a marker without a reason, or one on a line with no write, fails the guard. The numbers live in [`docs/architecture/debt.md`](docs/architecture/debt.md) |
| `check-external-hosts.mjs` | The SPA keeps every runtime byte on our own origin. Scans `index.html` + `src/**` (comments stripped, `vendor-files/**` skipped) and fails on any absolute `http(s)` host that is not allowlisted — our domains, provider base URLs shown as placeholder text, `www.w3.org` namespaces, and GeoGebra's CDN (the one remaining third-party host, lazily loaded for `math_construction` cards). Baseline empty, shrink-only (also `lint:external-hosts`) |
| `check-ui-entry.mjs` | `frontend/src` may only import narrow `@socrates/ui/*` subpaths; any import from the removed root barrel `@socrates/ui` fails with `file:line` (also `lint:ui-entry`) |
| `check-icon-provenance.mjs` | One glyph source: every UI icon is an OpenAI Apps SDK UI glyph vendored by `scripts/sync-apps-sdk-icons.mjs` and rendered through `frontend/src/ui/icons`. Rejects a second icon library (`lucide-react`, heroicons, react-icons, …), any inline `<svg>` outside the artwork producers (brand marks, charts, imperative renderers), reads of the generated glyph tables outside `src/ui/icons`, and any change to the single brand-mark exception (`wechat`). Fixed zero invariant (also `lint:icons`) |
| `../scripts/check-packages-dom.mjs` | `packages/*` stay DOM-free (no `document`/`window`/`localStorage`/`react-dom`); platform diffs live in host adapters such as `frontend/src/react/rn/` (also `lint:packages-dom`) |
| `../scripts/check-explicit-any.mjs` | Production TypeScript under `frontend/src`, `server/src` and `packages/*/src` contains no explicit `any`; baseline 0, shrink-only (also `lint:explicit-any`) |
| `../scripts/check-core-declarations.mjs` | Every hand-written `packages/core/src/*.d.ts` still describes its `.js` sibling: same exported runtime values, same parameter count and names (type-only exports are not compared). `packages/core` ships `.js` with `allowJs` off, so a drifted declaration would be believed and never checked. Shrink-only (also `lint:core-declarations`) |
| `../scripts/check-forwarding-shims.mjs` | Rejects re-export-only forwarding files in frontend and server source (barrels excluded). Import canonical modules directly; no mutable baseline (also `lint:shims`) |
| `../scripts/check-milestone-markers.mjs` | Freezes the `P_*` / `main.js` / `B6 batch` / `region N` / `Wave N` dialect that [`docs/architecture/naming.md`](docs/architecture/naming.md) forbids. New code states the invariant and links an ADR; baseline 0, shrink-only (also `lint:markers`) |
| `../scripts/check-doc-paths.mjs` | Entry docs (`README.md`, `README.zh.md`, `AGENTS.md`, `CLAUDE.md`) only link to paths that exist. `docs/audits/**` are dated snapshots and are not scanned (also `lint:docs`) |
| `../scripts/check-drizzle-drift.mjs` | Migrations and `server/drizzle/meta/*_snapshot.json` stay in sync, so `db:generate` cannot re-emit an already-applied change in non-idempotent form (also `lint:drizzle`) |
| `../scripts/gen-csp-hashes.mjs` | CSP drift gate: regenerates `ops/nginx/csp-spa.conf` and the `script-src` hashes for the inline `index.html` scripts; lint fails when the committed artifacts drift (also `lint:csp-hashes`) |
| `../scripts/check-action-pinning.mjs` | Every third-party GitHub Action in `.github/workflows/` is pinned to a 40-hex commit SHA, never a tag — a tag is a mutable pointer an upstream owner can repoint at code that then runs with this repo's token and secrets. `scripts/pin-actions.mjs` re-pins via `git ls-remote`; baseline 0, shrink-only (also `lint:action-pinning`) |
| `../scripts/check-bundle-size.mjs` | The built SPA bundle stays under an explicit ceiling: entry JS (raw + gzip), total JS, largest single chunk, total CSS. It measures the BUILD artifact, so it runs in CI after `npm run build` rather than inside `npm run lint`; `--update` is the explicit act that raises a ceiling (also `lint:bundle`) |

Conventions these follow: a failing check prints the offending `file:line` and exits 1; for active migrations, a baseline
lives next to the script as `<name>.baseline.json` and can only move down; `--update` regenerates it
and prints what it dropped, so a shrinking ratchet is an explicit act.

**Formatting** is Prettier (`.prettierrc.json`, `.prettierignore`) and is part of `npm run lint` via
`lint:format`; `npm run format` writes it. Generated artifacts (`*.generated.*`,
`tokens.generated.css`, `fonts-cjk.css`, `server/src/generated`), HTML/CSP-bearing files, and
non-code surfaces (`site/`, `docs/`, `apps/`, Markdown) are excluded so a format pass
cannot invalidate a byte-identical generator or a CSP hash.

## Verification budget (hard ceiling)

Verification is a **budget with a ceiling**, not a coverage exercise. The default answer to
"should I run this?" is no. The user has said explicitly that per-change test runs slow delivery
down; iteration speed is a requirement, not a trade-off.

**Default gate for any change: `npm run typecheck`.** Nothing else unless a clause below applies.

| Situation | Ceiling |
| --- | --- |
| Any change | `npm run typecheck` |
| The touched module has a directly corresponding `test/<name>.test.mjs` | that **one** file: `npm run test:one -- test/<name>.test.mjs` |
| Change lands on `styles/parity/**`, composer, transcript, or streaming render | **one** Playwright spec |
| You changed a guard, a baseline, or a `package.json` script | that guard alone: `npm run lint:<name>` |
| Release handoff / CI | the full `npm run lint` chain |

**严禁随意运行全量或大范围测试套件。** Do not run `npm run test:unit` in full, the whole
Playwright suite, or `test:e2e:required` on your own initiative.

Rules:

- **Batch first, verify once.** Complete all planned changes in the current pass, then run one
  consolidated pass scoped to the final diff. Do not alternate small implementation batches with
  test runs. After a failure, fix the issue and rerun only the affected checks.
- Do not run e2e to "see if it still works". A spec runs when the user asks, or when the change is
  on one of the regression-sensitive surfaces above.
- When a task is a migration or cleanup, report the machine-checked count from
  [`docs/architecture/debt.md`](docs/architecture/debt.md) — never "done" without a number.

If you must run one spec, pick it from this table. It is a lookup, not a checklist:

| Changed | The one spec worth running |
| --- | --- |
| `frontend/src/styles/parity/**`, tokens, themes | `e2e/theme-system` |
| sidebar chrome / nav | `e2e/sidebar-nav` |
| composer (`react/composer-input`, `#chatInputWrap`) | `e2e/chat-send` |
| `frontend/src/chat/*`, streaming | `e2e/streaming-render` |
| share / read-only transcript | `e2e/share-view` |
| boot / mount registry / storage order | `e2e/boot` or `e2e/storage-bootstrap` |
| new module with no matching spec | the smallest relevant `test:one` file; do not add a suite to prove it |

`npm run test:fast` and `node scripts/run-affected-tests.mjs --dry-run` are lookup tools for when
you genuinely need the mapping — they are not a default step.

Bare `node --experimental-strip-types --test` cannot resolve the `@socrates/*` and `@/*` imports —
those packages are published by path (tsconfig `paths`, no npm entry for all of them), so per-file
runs must go through the same `tsx` loader `test:unit` uses; `test:one` is exactly that loader scoped
to the files you pass.

Run a subset with:

```bash
npx playwright test --config=playwright.config.mjs e2e/<spec>.spec.mjs --workers=1
```

If a spec or test fails, treat it as a defect to fix — do not rebuild `git stash`-clean HEAD to prove
it is "pre-existing" first. Root-cause and repair the underlying issue (stale assertion, broken
guarantee, harness bug); time saved on re-verification goes into the fix. If the failure is
environmental (DNS, snapshots regenerated only for another platform), fix the artifact or document
it, then move on. A "pre-existing" label is a comment in the change description, never a reason to
stop.
