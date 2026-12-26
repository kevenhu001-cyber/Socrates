# Production frontend contract

Read the repository [AGENTS.md](../AGENTS.md), [DESIGN.md](../DESIGN.md), and the
[component registry](design/COMPONENTS.md) before frontend work.

- Work in `frontend-next/app/`. Read the owning component and CSS module first.
- Use HeroUI v3 for shared controls and overlays. Read the corresponding official component
  documentation and example before implementation. Keep its default styling and interaction
  unless the workflow has a specific accessibility or layout need.
- Reuse the existing owner for a control or workflow when one exists. Do not create a parallel
  palette, icon set, component library, preference store, renderer, or composer. A departure is
  allowed when it is product-motivated, accessible, narrow, and explained in the PR.
- Structural color, type, spacing, radius, motion, and layering belong in shared theme roles when
  they are reused. Feature-specific values may stay local when they are genuinely specific; do not
  invent tokens to satisfy a mechanical checker.
- Treat every feature as a workflow: real input and actions, validation/loading/empty/result/
  failure/retry states, editable drafts, and appropriate close/return behavior.
- Verify responsive layout, CJK/English text, keyboard access, focus return, safe areas,
  reduced motion, forced colors, and light/dark schemes as relevant. Appearance defaults to dark;
  light and system-following appearance remain user-selectable.
- Run `npm run lint:design`, `npm run lint`, `npm run typecheck`, and focused tests for the
  touched behavior. Inspect real screenshots at affected desktop/mobile sizes; evidence belongs in
  PR/CI artifacts, not generated files in Git.
- Do not weaken or delete valid functional/accessibility tests to make a redesign convenient.
  Update visual assertions when they freeze superseded third-party measurements rather than
  product behavior.

The design contract guides judgment; it is not a pixel ratchet.
