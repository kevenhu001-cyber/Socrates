# Legacy frontend (`frontend/`) — agent contract

This tree is the **original Vite SPA, superseded as the production source on
2026-12-08**. `deploy.sh` builds `frontend-next/` by default; this tree survives
only as the `SPA_SOURCE=frontend` fallback. New product work belongs in
`frontend-next/` — do not apply this file's paths, tokens, or guards there, and
do not apply `frontend-next/` conventions here.

The [root AGENTS.md](../AGENTS.md) holds the repo map and global rules.
[`docs/architecture/design-system.md`](../docs/architecture/design-system.md)
and [`DESIGN.legacy.md`](../DESIGN.legacy.md) describe the design language.
[`docs/architecture/guards.md`](../docs/architecture/guards.md) catalogs every
`lint:*` guard — most of them scan this tree.

## Layout and entry

- Start at `src/main.ts`: it composes extracted modules, and
  `batchStorage.ts` must remain its first side-effect import.
  `e2e/storage-bootstrap.spec.mjs` is the import-order contract — keep it
  passing when editing the entrypoint.
- High-churn / high-impact files: `src/styles/index.css` (cascade manifest for
  the split HTML entry), `src/i18n/index.ts` (locale tables live in
  `i18n/{en,zh}.ts`), `src/chat/turn/` (the streaming-turn core), and
  `src/render/{markdown.ts,viz.ts}`.
- Prefer extracted modules over growing these files; add focused regression
  coverage for risky changes.

## CSS contract

- `src/styles/themes.css` is imported exactly once and last; it is the sole
  active palette. The old `--cg-*`, `--chatgpt-*`, `--conversation-*`,
  `--chat-*` and Lobe families are retired — do not reintroduce them. The
  `legacy/` and `restore/` style trees are retired.
- Desktop surface owners are `parity/{sidebar,topbar,composer-unified,transcript}.css`;
  `npm run lint:surface-css` enforces scoped auxiliaries. Never add a competing
  palette or a second desktop owner to compatibility CSS.
- Control sizing: `tokens.css` declares `--ui-control-sm/md/touch` =
  32/40/44 px, but shipped desktop density is 36 px (topbar
  `#topModelSwitcher`/`#findBtn`, Library toolbar, directory tabs) and the
  search pill is 42 px; `polish/buttons.css`' `.btn`/`.btn-icon` grammar is
  barely used. Mobile is a **separate, reference-pinned density** —
  `polish/mobile-directories.css` (36 px search, 40 px tabs) is asserted by
  `e2e/reference-ui-visual.spec.mjs` against
  `../docs/ref/mobile-reference-2026-10-04.md`; do not align mobile to desktop.
  Pick the ladder rung matching the surface; `npm run lint:button-sizes`
  blocks new literal off-ladder heights.

## Verification (this tree)

- Default gate: `npm run typecheck`. Then the focused checks below — never the
  whole suite on your own initiative.
- Unit tests: `npm run test:one -- test/<file>.test.mjs` runs one file through
  the tsx loader. `npm run test:unit` is the full suite (a CI tier).
- Playwright: `npx playwright test --config=playwright.config.mjs e2e/<spec>.spec.mjs --workers=1`.
  Pick the one spec that matches the change:

  | Changed | The one spec worth running |
  |---|---|
  | `src/styles/parity/**`, tokens, themes | `e2e/theme-system` |
  | sidebar chrome / nav | `e2e/sidebar-nav` |
  | composer (`react/composer-input`, `#chatInputWrap`) | `e2e/chat-send` |
  | `src/chat/*`, streaming | `e2e/streaming-render` |
  | share / read-only transcript | `e2e/share-view` |
  | boot / mount registry / storage order | `e2e/boot` or `e2e/storage-bootstrap` |
  | new module with no matching spec | the smallest relevant `test:one` file; do not add a suite to prove it |

- `npm run test:fast` and `node scripts/run-affected-tests.mjs --dry-run` map
  changes to tests — lookup tools, not a default step.
- Bare `node --test` cannot resolve the `@socrates/*` and `@/*` path imports —
  per-file runs must go through the tsx loader that `test:one` uses.
- Changed a guard, baseline, or npm script → run that guard alone:
  `npm run lint:<name>`.
- Visual changes: inspect screenshots at desktop and phone widths, in both
  color modes and the affected interaction states — not just "the suite is
  green".
- If a spec or test fails, root-cause and fix it (stale assertion, broken
  guarantee, harness bug). A "pre-existing" label is a comment in the change
  description, never a reason to stop.

## CI lane note

Since 2026-12-11 the two deep browser tiers (`test:smoke:mobile`,
`test:e2e:required`) run advisory (`continue-on-error`) in this lane by owner
decision — the tree's pixel/selector matrix carries known legacy debt. Lint,
typecheck, build, unit tests, coverage and the bundle ceiling stay blocking,
and `frontend-next`'s lane is fully blocking. Do not extend the advisory
treatment without the same explicit owner decision.

## Guards

`npm run lint` here is `tsc` + eslint + ~38 `check-*` scripts; the root
`npm run lint` adds the shared guards. Baselines are shrink-only — a shrinking
ratchet is an explicit `--update` act. When you add a guard, wire it into
`lint` and add a `lint:<name>` script.
