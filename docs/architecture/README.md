# Architecture docs — index

This directory holds the **current** description of how Socrates is built.
If a statement here disagrees with the code, the code wins and this page is
the bug — file the fix the same way you would a code bug.

Everything else under `docs/` is **history**, not specification:

| Directory | What it is | Trust it for |
|---|---|---|
| `docs/architecture/` | Current architecture description (this directory) | How the system works today |
| `docs/adr/` | Architecture Decision Records | **Why** a decision was made (and what was rejected) |
| `docs/audits/` | Dated, immutable review snapshots | History and rationale only — see `docs/audits/README.md` |
| `docs/plans/` | Dated plans and handoff notes | History and intent only |
| `docs/reviews/`, `docs/ref/` | Point-in-time UI reviews and reference captures | The specific measurement they record, at its date |
| `docs/design/` | Design audits, reference captures and superseded specs | Dated snapshots plus legacy-tree documents — banners mark which is which. The current contract is the root [`DESIGN.md`](../../DESIGN.md) and `frontend-next/` |

**Rule:** for current behaviour read this directory and the root `AGENTS.md`.
For the reasoning behind a decision read `docs/adr/`. For "what did we used to
do, and why did we change it" read `docs/audits/` and `docs/plans/` — and
always check the date in the filename, because several of those documents
describe structures that no longer exist.

## Which frontend is current (read first)

`frontend-next/` is the **only production frontend tree** (React Router + Mantine).
Its architecture, conventions, and remaining parity gaps are documented in
[`frontend-next/README.md`](../../frontend-next/README.md); its design contract is
[`frontend-next/AGENTS.md`](../../frontend-next/AGENTS.md) and the root
[`DESIGN.md`](../../DESIGN.md).

The legacy Vite `frontend/` tree has been deleted. Several documents in this
directory were written while that tree was current and still contain detailed
legacy UI paths and guard names. Treat those passages as historical migration
context unless they also describe server, package, or protocol behaviour that
still exists. Do not resurrect legacy paths from them.

## Files in this directory

- [`mental-model.md`](./mental-model.md) — the shortest accurate map of the
  running system: composition roots, one chat turn, the state model, and the
  client boundaries. **Start here** if you are new to the codebase.
- [`debt.md`](./debt.md) — the single debt ledger. Machine-checked counts for
  the static-shell/React dual stack and CSS, plus the definition of "cleanup
  complete". **Read this before reporting any migration as done.**
- [`naming.md`](./naming.md) — the naming and file-layout rules: what
  `.store.ts` / `.service.ts` / `.bridge.ts` / `.impl.ts` mean, the canonical
  message and turn shapes, and the dialects that are forbidden in new code.
- [`guards.md`](./guards.md) — the catalog of `check-*.mjs` architecture
  guards that run inside each tree's `npm run lint`, what each enforces, and
  the baseline/`--update` conventions.
- [`design-system.md`](./design-system.md) — historical legacy-SPA design
  language and migration context (Chinese). It is not the production contract;
  use the root `DESIGN.md` and `frontend-next/AGENTS.md` for current work.
- [`ui-structure.md`](./ui-structure.md) — historical legacy-SPA UI
  architecture and migration context (Chinese). Current frontend ownership is
  documented in `frontend-next/README.md` and `frontend-next/AGENTS.md`.

## Related entry points

- [`../../AGENTS.md`](../../AGENTS.md) — repository ownership, global rules,
  and the verification budget. The production frontend contract lives in
  [`../../frontend-next/AGENTS.md`](../../frontend-next/AGENTS.md).
- [`../../README.md`](../../README.md) / [`../../README.zh.md`](../../README.zh.md)
  — product overview, repository layout, and quick start.
- [`../adr/README.md`](../adr/README.md) — how to write and read an ADR.
- [`../audits/README.md`](../audits/README.md) — the banner that explains why
  an audit file is a snapshot and not a specification.
- [`../STRUCTURE.md`](../STRUCTURE.md) — directory-by-directory map of the
  repository tree.
- [`../api/openapi.yaml`](../api/openapi.yaml) — the HTTP contract shared by
  the SPA, the server, and the native Android client.
- [`../ops/runbook.md`](../ops/runbook.md) — operational runbook.

## A note on language

`mental-model.md` and `naming.md` are written in English and are current.
`ui-structure.md` and `design-system.md` are written in Chinese and retained
as clearly marked legacy context.

## Keeping this directory truthful

- If you retire a module, a global, or a directory, update the affected
  paragraph here in the same change that removes it. Stale "still live"
  claims are the failure mode this index exists to prevent.
- Do not add dated snapshots to this directory. A file with a date in its
  name belongs in `docs/audits/` or `docs/plans/`.
- The guard `npm run lint:docs` checks that links in the root entry documents
  point at paths that actually exist.
