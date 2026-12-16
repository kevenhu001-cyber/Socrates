# Architecture guards — catalog

Every active tree's `npm run lint` ends in deterministic `check-*.mjs` guards:
`file:line` failures that keep the prose rules in `AGENTS.md` honest. When a
guard fails, fix the code — the check is the contract. If this table disagrees
with the scripts, the scripts win; update this file in the same change.

Conventions: active migration baselines live beside the scripts as
`<name>.baseline.json` and may only move down through an explicit `--update`.
Completed migrations use fixed zero invariants. Do not add a baseline merely to
tolerate new debt.

## Active production guards

| Guard | Enforces |
|---|---|
| `frontend-next/scripts/check-design.mjs` | Production design contract: literal colors/radii/font sizes/font weights/motion (in CSS declarations and JSX `style` objects) and icon provenance stay within the shrink-only `frontend-next/design/design-debt.baseline.json`; PR mode also rejects newly introduced violations relative to the base ref. Never raise the baseline to absorb new debt |
| `scripts/check-frontend-next-bundle-size.mjs` | Built React Router bundle stays under explicit entry/chunk/CSS ceilings. Runs after `frontend-next` build, not as a source-only lint |
| `scripts/check-empty-catch.mjs` | Empty `catch` sites in `frontend-next/app`, `server/src` and `packages/*/src` are instrumented or carry a reasoned `empty-catch: intentional — …` marker. AST-based; per-tree baselines may only shrink |
| `scripts/check-explicit-any.mjs` | Production TypeScript in the same active trees contains no explicit `any`; baseline 0 unless a documented migration ratchet exists |
| `scripts/check-forwarding-shims.mjs` | Rejects re-export-only forwarding files in production frontend and server source; import canonical modules directly. No mutable baseline |
| `scripts/check-import-cycles.mjs` | No module under `frontend-next/app` or `packages/*/src` may transitively import itself. TypeScript AST edges; the remaining package cycles are recorded in `scripts/import-cycles.baseline.json` and may only shrink |
| `scripts/check-milestone-markers.mjs` | Freezes the forbidden milestone dialect (`P_*`, `main.js`, batch/wave/region notes) in active source; new comments state the invariant or link an ADR |
| `scripts/check-core-declarations.mjs` | Hand-written `packages/core/src/*.d.ts` declarations stay in sync with their `.js` siblings: exported runtime values, parameter counts and names |
| `scripts/check-packages-dom.mjs` | `packages/*` stay DOM-free (`document`, `window`, `localStorage`, `react-dom` and friends); host differences belong in web/native adapters |
| `scripts/check-doc-paths.mjs` | Entry docs (`README.md`, `README.zh.md`, `AGENTS.md`, `CLAUDE.md`) link only to paths that exist. Dated audit snapshots are outside its scope |
| `scripts/check-drizzle-drift.mjs` | Drizzle migrations and metadata snapshots stay in sync so schema generation cannot re-emit applied changes |
| `scripts/gen-csp-hashes.mjs --check` | `ops/nginx/csp-spa.conf` is the generated artifact of the reviewed CSP policy inputs; drift fails instead of being edited by hand |
| `scripts/check-action-pinning.mjs` | Third-party GitHub Actions are pinned to immutable 40-hex commit SHAs rather than mutable tags |
| `scripts/coverage-ratchet.mjs` | Coverage floors for measured suites may not silently regress; the CI lane decides whether a PR reports or blocks |
| `scripts/audit-ratchet.mjs` | npm audit findings are a shrink-only ratchet with dependency-specific exceptions recorded in the baseline |
| `scripts/check-openapi-drift.mjs` | Implemented HTTP routes and `docs/api/openapi.yaml` stay in bidirectional sync; new routes must be documented and retired routes removed |
| `server/scripts/check-service-boundaries.mjs` | Server `routes/`, `services/`, `lib/` and boot composition keep the one-way HTTP/domain/primitive dependency direction; services do not import HTTP composition or UI source |
| `frontend-next/scripts/generate-openui-prompt.mjs --check` | `server/src/services/openUiPrompt.generated.ts` matches the dependency-neutral OpenUI catalog owned by `frontend-next`; run `npm --prefix frontend-next run generate:openui` after a deliberate catalog change |

`frontend-next/npm run lint` currently means eslint, the design and OpenUI
artifact checks, and the inherited cross-tree guards for explicit `any`, empty
catches, import cycles, CSP drift, package DOM boundaries, entry-document links
and forwarding shims. Root `npm run lint` adds server boundaries, Drizzle, marker,
formatting, core-declaration and action-pinning guards. Root package scripts
are the exact wiring; this table is explanatory, not a second lint entry.

## Other quality gates

- **Formatting** is Prettier (`.prettierrc.json`, `.prettierignore`) through
  `npm run lint:format`. Generated artifacts and byte-sensitive files stay in
  `.prettierignore` when formatting could invalidate a generator or hash.
- **`server/`** lint is typecheck plus service-boundary scanning. The server
  tree still has no ESLint gate; that is a known tooling gap, not a design
  decision.
- **`allowScripts` is an allow-list, not a switch.** Package manifests declare
  reviewed entries by name — never `"*"`. If a new dependency needs an install
  script, name it and justify it in the commit.
- **OpenAPI generation** (`scripts/generate-site-openapi.mjs`) and its tests
  protect the public API artifact. They are separate from implementation drift
  detection because one checks the published artifact and the other compares
  code with the specification.

## Retired legacy guards

The deleted Vite `frontend/` tree formerly had a much larger catalog covering
its static shell, legacy/React dual stack, CSS cascade owners, i18n call sites,
surface ladders, icon generation and deep browser tiers. Those guards retired
with the tree and are not runnable repo contracts. Do not recreate them under
the same names unless a production `frontend-next` need exists; write the new
guard against the React Router architecture instead. Historical details live in
dated audits and the legacy sections of `debt.md`.
