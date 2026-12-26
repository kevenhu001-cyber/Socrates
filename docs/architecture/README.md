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
| `docs/reviews/` | Point-in-time UI reviews | The specific observation they record, at its date |
| `docs/ref/` | External references and operations manuals | Durable reference material; never a current visual specification |
| `docs/design/` | Dated design-review records | History and rationale only. The current contract is the root [`DESIGN.md`](../../DESIGN.md) and `frontend-next/` |

**Rule:** for current behaviour read this directory and the root `AGENTS.md`.
For the reasoning behind a decision read `docs/adr/`. For "what did we used to
do, and why did we change it" read `docs/audits/` and `docs/plans/` — and
always check the date in the filename, because several of those documents
describe structures that no longer exist.

## Which frontend is current (read first)

`frontend-next/` is the **only production frontend tree** (React Router and HeroUI v3).
Its architecture, conventions, and known feature gaps are documented in
[`frontend-next/README.md`](../../frontend-next/README.md); its design contract is
[`frontend-next/AGENTS.md`](../../frontend-next/AGENTS.md) and the root
[`DESIGN.md`](../../DESIGN.md).

The legacy Vite `frontend/` tree is not part of the repository — it is kept
locally (git-ignored) as the reference baseline for `frontend-next/`, never
built or deployed. Several documents in this directory were written while
that tree was current and still contain detailed legacy UI paths and guard
names. Treat those passages as historical migration context unless they
also describe server, package, or protocol behaviour that still exists. Do
not port legacy paths from them without checking `frontend-next/` first.

## Files in this directory

- [`mental-model.md`](./mental-model.md) — the shortest accurate map of the
  running system: composition roots, one chat turn, the state model, and the
  client boundaries. **Start here** if you are new to the codebase.
- [`intelligent-ui.md`](./intelligent-ui.md) — interactive answer syntax, streaming and local state.
- [`debt.md`](./debt.md) — the single debt ledger. Machine-checked counts for
  the static-shell/React dual stack and CSS, plus the definition of "cleanup
  complete". **Read this before reporting any migration as done.**
- [`naming.md`](./naming.md) — the naming and file-layout rules: what
  `.store.ts` / `.service.ts` / `.bridge.ts` / `.impl.ts` mean, the canonical
  message and turn shapes, and the dialects that are forbidden in new code.
- [`guards.md`](./guards.md) — the catalog of `check-*.mjs` architecture
  guards that run inside each tree's `npm run lint`, what each enforces, and
  the baseline/`--update` conventions.
Legacy-SPA design and UI-structure documents were removed from the current
tree in the December 2026 design-debt reset. Git history retains them for
archaeology; they are not migration guidance for `frontend-next/`.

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

## Keeping this directory truthful

- If you retire a module, a global, or a directory, update the affected
  paragraph here in the same change that removes it. Stale "still live"
  claims are the failure mode this index exists to prevent.
- Do not add dated snapshots to this directory. A file with a date in its
  name belongs in `docs/audits/` or `docs/plans/`.
- The guard `npm run lint:docs` checks that links in the root entry documents
  point at paths that actually exist.
