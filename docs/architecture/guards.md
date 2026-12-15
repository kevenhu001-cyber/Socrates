# Architecture guards — catalog

Every tree's `npm run lint` ends in a chain of `check-*.mjs` guards: deterministic
`file:line` failures that keep the prose rules in `AGENTS.md` honest. When a
guard fails, fix the code — the check is the contract. If this table disagrees
with `npm run lint`, the scripts win; update this file in the same change.

Conventions: a failing check prints the offending `file:line` and exits 1; for
active migrations a baseline lives next to the script as `<name>.baseline.json`
and can only move down; `--update` regenerates it and prints what it dropped,
so a shrinking ratchet is an explicit act. When you add a guard, add it to
`lint` and a `lint:<name>` script. Use a shrink-only baseline only for active
migrations; completed migrations use fixed invariants without an update mode.

## Guard catalog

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
| `check-dual-stack.mjs` | The legacy/React dual stack is closed: `src/legacy/` was deleted on 2026-12-01, and its three baseline counts are fixed at zero (any file there or import of it fails). The remaining DOM metrics outside it (`getElementById`, `innerHTML`, `insertAdjacentHTML`) stay at or below their shrink-only frozen counts; both are now zero. A `getElementById` line may carry `// dom-lookup: host-owner — why this is the one resolver` and is then counted as a documented boundary instead of debt — only `ui/shellHosts.ts` should need it. `--update` refuses to raise; `--report` prints the ledger table (also `lint:dual-stack`). An `innerHTML` write that is not debt may carry `// dom-html: <kind> — why` on the write line or the line above, with `kind` one of `vendor` (third-party renderer output: KaTeX, Mermaid, mammoth, sandbox `postMessage`, an extension's SVG), `parse` (value only parsed into a detached `<template>`), `renderer` (an imperative drawing engine emits a document string: semantic/structure SVG, a table whose cells already hold KaTeX), or `contenteditable` (React cannot own a `contentEditable` subtree). Marked sites are counted separately and stay out of the baseline; a marker without a reason, or one on a line with no write, fails the guard. The numbers live in [`debt.md`](debt.md) |
| `check-external-hosts.mjs` | The SPA keeps every runtime byte on our own origin. Scans `index.html` + `src/**` (comments stripped, `vendor-files/**` skipped) and fails on any absolute `http(s)` host that is not allowlisted — our domains, provider base URLs shown as placeholder text, `www.w3.org` namespaces, and GeoGebra's CDN (the one remaining third-party host, lazily loaded for `math_construction` cards). Baseline empty, shrink-only (also `lint:external-hosts`) |
| `check-ui-entry.mjs` | `frontend/src` may only import narrow `@socrates/ui/*` subpaths; any import from the removed root barrel `@socrates/ui` fails with `file:line` (also `lint:ui-entry`) |
| `check-icon-provenance.mjs` | One glyph source: every UI icon is an OpenAI Apps SDK UI glyph vendored by `scripts/sync-apps-sdk-icons.mjs` and rendered through `frontend/src/ui/icons`. Rejects a second icon library (`lucide-react`, heroicons, react-icons, …), any inline `<svg>` outside the artwork producers (brand marks, charts, imperative renderers), reads of the generated glyph tables outside `src/ui/icons`, and any change to the single brand-mark exception (`wechat`). Fixed zero invariant (also `lint:icons`) |
| `../scripts/check-packages-dom.mjs` | `packages/*` stay DOM-free (no `document`/`window`/`localStorage`/`react-dom`); platform diffs live in host adapters such as `frontend/src/react/rn/` (also `lint:packages-dom`) |
| `../scripts/check-explicit-any.mjs` | Production TypeScript under `frontend/src`, `server/src` and `packages/*/src` contains no explicit `any`; baseline 0, shrink-only (also `lint:explicit-any`) |
| `../scripts/check-core-declarations.mjs` | Every hand-written `packages/core/src/*.d.ts` still describes its `.js` sibling: same exported runtime values, same parameter count and names (type-only exports are not compared). `packages/core` ships `.js` with `allowJs` off, so a drifted declaration would be believed and never checked. Shrink-only (also `lint:core-declarations`) |
| `../scripts/check-forwarding-shims.mjs` | Rejects re-export-only forwarding files in frontend and server source (barrels excluded). Import canonical modules directly; no mutable baseline (also `lint:shims`) |
| `../scripts/check-milestone-markers.mjs` | Freezes the `P_*` / `main.js` / `B6 batch` / `region N` / `Wave N` dialect that [`naming.md`](naming.md) forbids. New code states the invariant and links an ADR; baseline 0, shrink-only (also `lint:markers`) |
| `../scripts/check-doc-paths.mjs` | Entry docs (`README.md`, `README.zh.md`, `AGENTS.md`, `CLAUDE.md`) only link to paths that exist. `docs/audits/**` are dated snapshots and are not scanned (also `lint:docs`) |
| `../scripts/check-drizzle-drift.mjs` | Migrations and `server/drizzle/meta/*_snapshot.json` stay in sync, so `db:generate` cannot re-emit an already-applied change in non-idempotent form (also `lint:drizzle`) |
| `../scripts/gen-csp-hashes.mjs` | CSP drift gate: regenerates `ops/nginx/csp-spa.conf` and the `script-src` hashes for the inline `index.html` scripts; lint fails when the committed artifacts drift (also `lint:csp-hashes`) |
| `../scripts/check-action-pinning.mjs` | Every third-party GitHub Action in `.github/workflows/` is pinned to a 40-hex commit SHA, never a tag — a tag is a mutable pointer an upstream owner can repoint at code that then runs with this repo's token and secrets. `scripts/pin-actions.mjs` re-pins via `git ls-remote`; baseline 0, shrink-only (also `lint:action-pinning`) |
| `../scripts/check-bundle-size.mjs` | The built SPA bundle stays under an explicit ceiling: entry JS (raw + gzip), total JS, largest single chunk, total CSS. It measures the BUILD artifact, so it runs in CI after `npm run build` rather than inside `npm run lint`; `--update` is the explicit act that raises a ceiling (also `lint:bundle`) |

## Other quality gates

- **Formatting** is Prettier (`.prettierrc.json`, `.prettierignore`) and is part
  of `npm run lint` via `lint:format`; `npm run format` writes it. Generated
  artifacts (`*.generated.*`, `tokens.generated.css`, `fonts-cjk.css`,
  `server/src/generated`), HTML/CSP-bearing files, and non-code surfaces
  (`site/`, `docs/`, `apps/`, Markdown) are excluded so a format pass cannot
  invalidate a byte-identical generator or a CSP hash.
- **`frontend-next/`** has its own smaller set: `npm run lint` (eslint +
  `lint:design`), `lint:bundle` (`check-frontend-next-bundle-size.mjs`), and
  the design-debt ratchet `scripts/check-design.mjs` against
  `frontend-next/design/design-debt.baseline.json` — see `docs/architecture/debt.md`.
- **`server/`** lint is `typecheck` + `lint:boundaries`
  (`scripts/check-service-boundaries.mjs`). The server tree has no ESLint yet
  (typescript-eslint peers `<6.1.0`, server is on `typescript@~7`) — a known gap,
  not a decision; align the TypeScript majors before adding the gate.
- **`allowScripts` is an allow-list, not a switch.** `server/package.json` and
  `frontend/package.json` declare reviewed entries by name — never `"*"`. If a
  new dependency needs an install script, add it by name and say why in the
  commit. Current entries: `esbuild` (postinstall fetches the platform binary;
  without it `vite build` fails), `protobufjs` (server only, transitive via
  `@grpc/proto-loader` → `@opentelemetry/sdk-node`; its postinstall is a
  version-scheme advisory worth seeing), and `@openuidev/lang-core` (both trees;
  its postinstall writes `~/.config/openui/telemetry.json` and sends a
  pseudonymous install event to PostHog — set `DO_NOT_TRACK=1` or
  `OPENUI_TELEMETRY_DISABLED=1` to keep the script but suppress egress).
