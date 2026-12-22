# Frontend design QA

This file is the current lightweight review checklist for `frontend-next/`. Older visual audit logs were retired with the December 2026 design-debt reset; Git history preserves them, but they are not current acceptance criteria.

## Review the product, not a reference clone

For a material UI change, inspect the real running app at the affected sizes. Desktop 1440×900 and phone 390×844 are useful default probes, not sacred breakpoints. Use both light and dark schemes when the change touches color, elevation, images, or controls.

Check in this order:

1. **Purpose:** the first thing visible is the learner's current task, not chrome or promotion.
2. **Density:** the first viewport has one main task and one primary action; secondary controls are visually quiet or progressively disclosed. Phone toolbars should not need more than two rows.
3. **Workflow:** input, submit, loading, result, error, retry, cancel, empty, and return paths work with real state.
4. **Reading:** mixed Chinese/English, long words, formulas, tables, code, and generated content wrap or scroll only in their own containers.
5. **Input access:** keyboard order, visible focus where needed, focus return, labels for icon buttons, and 44px touch targets on coarse pointers.
6. **Preferences:** light/dark, reduced motion, forced colors, text zoom, narrow viewports, safe areas, and soft-keyboard resizing as relevant.
7. **Stability:** drafts, scroll position, attachments, generated-surface state, and navigation context survive the interaction.

## Evidence

Screenshots and recordings belong in PR or CI artifacts, not in Git. A screenshot proves composition only at capture time; pair it with the actual interaction path exercised. Never claim keyboard, screen-reader, device, accessibility, or external-account coverage that was not run.

## What not to assert

Do not write tests or review conclusions whose only purpose is to preserve exact third-party pixels, colors, radii, or spacing. Assert product behavior and relationships: visibility, ordering, hit targets, overlap, clipping, contrast-sensitive semantic roles, state preservation, and recovery.
