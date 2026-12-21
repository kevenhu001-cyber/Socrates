# Production frontend design contract

Read the repository [AGENTS.md](../AGENTS.md), [DESIGN.md](../DESIGN.md), and
[component registry](design/COMPONENTS.md) before any frontend task.

- Work in `frontend-next/app/` (not the legacy Vite SPA). Read the owning component and CSS module
  first. Follow the existing Socrates design identity and OpenAI's linked public UI guidance.
- Use existing SDK UI primitives, Mantine layout/overlays, and the shared icon vocabulary by role.
  Do not invent parallel controls, a second palette, a second component library, or an alternative
  renderer for the same feature. Add a reusable component only when a real shared need exists.
- Structural colors, radius, type, control size, spacing and motion use the canonical theme roles.
  Data artwork and brand assets are not standard controls. A design exception must be narrow,
  documented, reviewed and must not weaken keyboard, contrast, focus, or motion behavior.
- Treat a feature as a full workflow: real input and actions, relevant validation/loading/empty/
  result/failure/retry states, editable drafts and appropriate return/close behavior. Inline
  outcomes should stay focused; expand only for complex work.
- Verify responsive layout, text wrapping, CJK/English, keyboard, focus return, safe areas,
  reduced motion, forced colors, and dark/light themes as relevant. By product-owner decision
  (2026-12-21), reproducing a third-party reference interface (including a close 1:1 ChatGPT
  match of layout, tokens and interaction) is allowed; keep Socrates' own brand name and
  product-specific pages, and do not present third-party brand marks or assets as Socrates
  branding.
- Run `npm run lint:design`, `npm run lint`, `npm run typecheck` and relevant focused tests
  under the root verification budget. New shared UI needs an isolated Storybook story. Inspect
  actual screenshots in both desktop and mobile views for changed UI; keep evidence in PR/CI
  artifacts, not generated files in Git. If blocked, report it explicitly.
- Never increase the grandfathered design-debt baseline, bypass the CI gate, or label untested
  states as passing. For a necessary exception, document its exact declaration and reason in a separately reviewed guard change, not a raised baseline.

The design contract is part of the implementation, not an optional aesthetic suggestion.
