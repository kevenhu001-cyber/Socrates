# Socrates agent guide

Engineering contract for anyone — human or agent — changing this repository.
`CLAUDE.md` points here. For how the system works today read
[`docs/architecture/`](docs/architecture/README.md); for why a decision was
made read [`docs/adr/`](docs/adr/README.md). Subtrees with their own contract:
[`frontend-next/AGENTS.md`](frontend-next/AGENTS.md) (production frontend) and
[`frontend/AGENTS.md`](frontend/AGENTS.md) (legacy fallback).

## Repo map — where work belongs

| Path | What it is | Verify with |
|---|---|---|
| `frontend-next/` | **Current production frontend** — React Router SPA (Mantine + TanStack Query + assistant-ui). `deploy.sh` builds it by default (`SPA_SOURCE=frontend-next`). "The frontend" means this tree. | `cd frontend-next && npm run typecheck && npm run lint && npm test` |
| `frontend/` | Legacy Vite SPA, kept only as the `SPA_SOURCE=frontend` deploy fallback. New product work belongs in `frontend-next/` unless the task targets legacy. | `frontend/AGENTS.md` |
| `server/` | Express API, Drizzle/PostgreSQL, LLM + tool execution, Python sandbox. Entry `src/index.runtime.ts` (`index.js` is a systemd shim). `routes/` = HTTP, `services/` = domain (must not import HTTP composition), `lib/` = neutral primitives. Single test file: `node --import tsx --import ./scripts/test-env.mjs --test test/<file>`; `npm run test:db:memory` runs PGlite suites. | `npm run typecheck`, `npm run lint:boundaries` |
| `packages/` | Shared TS packages (`@socrates/core`, `contracts`, `theme`, `ui`), published by path, DOM-free. `packages/core/src/toolRun.ts` is the single tool-run lifecycle — do not add alternate engines. | root `npm run lint` guards |
| `apps/socrates-android/` | Kotlin + Compose client on the same `/api/v2`; preserve wire compatibility including unknown session/message fields. | `./gradlew assembleDebug testDebugUnitTest lintDebug` |
| `site/` | Static marketing/docs site (EN + `site/zh/`) on its own vhost. CSS/JS are served `immutable` — every referenced asset carries a `?cb=` version; bump it (via `scripts/sync-site-chrome.mjs` / `npm run site:sync`, or by hand for unlisted sheets) when changing them. | `npm run test:site` |
| `prompts/` | Server-injected prompt text, one file per feature, loaded via `server/src/lib/prompts.ts`. A prompt string inside a service or route is a bug. | affected server tests |
| `chat-demo/` | Vendored upstream DeepSeek web client — **read-only reference**. Never modify its contents; port ideas as new code. | — |

Retired — do not resurrect or document as current components: `mobile/`,
`capacitor/`, `open-connector/`, `apps/socrates/` (Expo), the `desktop/` web
export. `docs/audits/**` and `docs/plans/**` are dated snapshots, not current
state.

## Never

- Commit `dist/`, test reports, screenshots, secrets, or deployment state.
- Put credentials in diagnostic output; inspect only allowlisted fields
  (`ps -eo pid,ppid,etime,pcpu,rss,comm`-style), never full command lines,
  environments, or secret-bearing config.
- Recreate the React Native shim or add RN-shaped props — React DOM is the
  only UI stack (`check-retired-architecture.mjs` enforces this).
- Put `"*"` in `allowScripts` — entries are named per package and justified in
  the commit. CI installs with `--ignore-scripts` where possible.
- Replace `favicon.png` with anything but a byte-copy of its `logo.png`
  sibling in the same directory (`frontend/public/`, `site/`).
- Report migration/cleanup work as done without the machine-checked count
  from [`docs/architecture/debt.md`](docs/architecture/debt.md).

## Read before you touch

| Working on | Read / know first |
|---|---|
| Any change | [`docs/architecture/README.md`](docs/architecture/README.md) — what is current vs. history |
| `frontend/` legacy tree | [`frontend/AGENTS.md`](frontend/AGENTS.md), [`docs/architecture/design-system.md`](docs/architecture/design-system.md), [`DESIGN.legacy.md`](DESIGN.legacy.md) |
| `frontend-next/` | [`frontend-next/AGENTS.md`](frontend-next/AGENTS.md) + [`README.md`](frontend-next/README.md), [`DESIGN.md`](DESIGN.md), [`design/COMPONENTS.md`](frontend-next/design/COMPONENTS.md) |
| Server or schema | migration and rollback implications; [`docs/api/openapi.yaml`](docs/api/openapi.yaml) for API changes — check Android and `packages/contracts` compatibility |
| `deploy.sh`, `server/src/app.ts`, `server/src/boot/`, auth, migrations | the code itself — deploy stays single-writer with `dist.previous` rollback; the CI merge gate is advisory unless `DEPLOY_REQUIRE_CI_CHECK=1`, verdict recorded in `.deploy-state.json` |
| `.github/workflows/` | the workflow files — the legacy `frontend` lane's two deep browser tiers are advisory by owner decision; do not extend that without the same explicit decision |
| Model capabilities / provider contracts | [`docs/plans/2026-10-23-stability-hardening-handoff.md`](docs/plans/2026-10-23-stability-hardening-handoff.md) |
| UI design | production: [`DESIGN.md`](DESIGN.md); legacy fallback only: `docs/architecture/design-system.md` |

## Guards and verification

Each tree's `npm run lint` is `tsc`/eslint plus a chain of `check-*.mjs`
architecture guards (CSS/DOM boundaries, import cycles, i18n keys, icon
provenance, action pinning, bundle ceilings, …). The full catalog with what
each enforces: [`docs/architecture/guards.md`](docs/architecture/guards.md).
A failing guard prints `file:line`; shrink-only baselines move down only via
explicit `--update`.

Default verification for any change: the tree's `typecheck`. Then:

- The touched module has a directly matching focused test → run just that
  file (commands per tree in its `AGENTS.md`/README).
- UI/CSS change on a sensitive surface → one focused Playwright spec and
  inspect a screenshot.
- Changed a guard, baseline, or npm script → run that guard alone.
- Batch all planned edits first, then verify once against the final diff.
- Never run full unit/e2e suites locally on your own initiative — they are CI
  tiers.

A failing check is a defect to fix at the root cause. Do not stop at a
"pre-existing" label or re-verify against stashed HEAD.
