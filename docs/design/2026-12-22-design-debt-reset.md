# 2026-12-22 design-debt reset audit

This is the audit and disposition record for the product-owner reauthorization of Socrates' Web visual design. It is evidence and rationale, not a second design contract. The current contract is [`DESIGN.md`](../../DESIGN.md).

## Scope audited

- Root and frontend agent instructions, `DESIGN.md`, `PRODUCT.md`, frontend README/component registry, design QA notes, and `.impeccable` direction state.
- Theme tokens in `frontend-next/` and `packages/theme`, feature CSS, icon/component ownership, native visual-reference notes, and legacy frontend architecture/design documents.
- `check-design.mjs`, its tests/baseline, visual assertions in `workspace.spec.ts`, and the CI step that compared pull requests against the design-debt ratchet.
- `design/`, `docs/design/`, `docs/ref/`, and git history for decisions still shaping the current implementation.

## Findings

1. **Contradictory authority.** Newer instructions demanded close or 1:1 ChatGPT reproduction while earlier decisions rejected copied voice chrome, saturated bubbles, exact reference widths, and some mobile geometry. `frontend-next/design-qa.md` explicitly recorded unresolved conflicts instead of one coherent contract.
2. **Measurements had become law.** Root `DESIGN.md`, frontend README, comments, and tests repeated dated probe values: exact colors, 52/61px chrome, 768px fields, 22px bubble radii, row heights, icon extents, and capture-specific phone geometry. Some values were useful implementation choices; their authority was not.
3. **The guard froze taste.** `check-design.mjs` treated literal colors, radii, font sizes, font weights, easing, and motion as debt regardless of context, then enforced exact occurrence counts through a shrink-only baseline. This discouraged local experimentation and encouraged token indirection merely to satisfy the scanner.
4. **Tests ossified superseded defects.** Browser specs asserted the former navy user bubble and pure-black canvas directly, sometimes in the name of a live ChatGPT reference. They tested the reference more than the product.
5. **Appearance contradicted the product.** The application forced a dark default even when the learner's operating system was in light mode. The dark stage was nearly pure black, while the light design was already the calmer reading surface.
6. **Third-party voice chrome returned after a prior correction.** Commit history shows the duplicate voice entry was removed in `a54626973`; a later parity pass reintroduced a blue waveform shortcut in the empty composer. Socrates does not provide a realtime voice-mode conversation there, so the control misrepresented the capability and duplicated an action already available inside the active voice bar.
7. **Obsolete documents still shaped implementation.** `DESIGN.legacy.md`, legacy-tree architecture design documents, measured ChatGPT captures, dembrandt probe dumps, mobile reference contracts, and pixel-baseline process documents survived as current-tree files even after their owning frontend tree or design process was retired.
8. **Structural CSS debt remains.** `chat.module.css` is still a very large feature stylesheet with repeated composer/header blocks accumulated through override layers. This is real maintainability debt, but it is not a reason for a rushed visual rewrite or an unrelated component-library migration.
9. **Shared-token provenance still instructed taste.** `packages/theme` comments repeatedly presented measured third-party font stacks, motion curves, surface ladders and type sizes as authorities. The native mobile reference note also read like a current contract even though it records one completed pass.
10. **Aesthetic focus suppression was global.** `styles.css` removed the normal keyboard focus outline and described that as reference fidelity. Component-local coverage partially masked the problem, but the baseline itself conflicted with the product's accessibility requirements.

## Disposition in this reset

- Replaced root `DESIGN.md` with a concise single contract and rewrote `frontend-next/AGENTS.md`, frontend README UI guidance, design QA expectations, and stale `PRODUCT.md` evidence/brand references.
- Removed the shrink-only design-debt baseline and rewrote the guard as a small mechanical hazard check: `transition-all`, hard-coded page layers, and parallel icon systems. CI now runs that check directly instead of comparing exact occurrence counts with the base branch.
- Deleted current-tree legacy design/reference material that no longer has authority. Git history preserves the evidence; no history was rewritten.
- Moved the remaining dated tool-loop note out of `docs/design/` into `docs/plans/` where implementation handoff notes belong.
- Appearance now defaults to the operating system. Light and dark are first-class; dark uses softened graphite rather than pure black.
- User bubbles are neutral in both schemes. Blue is no longer the identity of a user message, the mobile new-chat button, or a fake realtime voice affordance. Message action buttons intentionally use the existing circular icon-control shape instead of a hidden contradictory radius override.
- Home suggestions are compact, centered, quiet pills rather than full-width reference rows. The default invitation and prompts now name understanding, explanation, and self-testing so the first screen expresses Socrates' learning purpose instead of generic assistant copy.
- The duplicate empty-state waveform shortcut was removed. Dictation remains available once; after recording starts, the voice bar still offers transcription and transcription-plus-send, preserving the actual capability without a misleading second entry.
- Visual assertions were changed away from named third-party references and fixed legacy colors. Key color assertions now verify that components use semantic theme roles and that user-bubble ink meets AA contrast.
- The bundled CJK face is now first in the UI font stack while its unicode range keeps Latin text on the system stack. This fixes missing-glyph boxes for arbitrary Chinese conversation titles and user messages on systems whose Latin fonts incorrectly claim CJK coverage.
- Desktop navigation is a quieter 280px rail rather than the inherited capture-specific 309px band. Dark composer surfaces are raised to warm graphite so input is legible against the softened canvas without introducing a bordered box aesthetic.
- The desktop tools menu is once again a compact command surface rather than a composer-width sheet; the phone tools sheet remains composer-width and uses the intended opaque phone-menu token. This also exposed and fixed a real cascade defect in which the generic floating surface won over the phone menu surface.
- `packages/theme` comments now describe product-owned choices rather than third-party measurements. `apps/socrates-android/docs/mobile-reference.md` is explicitly marked historical evidence, not current authority.
- Keyboard focus again has a global visible outline baseline. Component-local focus treatments may refine it, but aesthetic parity is no longer a reason to remove keyboard wayfinding.
- The redundant direct new-chat icon was removed from the mobile conversation header; new chat remains in the conversation menu and navigation drawer. Header icon buttons now keep 44px touch targets instead of only matching a measured 36px visual silhouette.
- The desktop workbench entry remains directly visible in the chat header because hiding a core Socrates surface behind a generic tools menu made the feature hard to discover and broke focus return; this is product function, not decorative chrome.

## Deliberately retained

- React Router, Mantine, Apps SDK UI primitives where suitable, assistant-ui, CSS Modules, and the current API contracts. A shadcn/Tailwind/Radix migration would be architectural churn without a product capability gain.
- Exact measurements where they are useful implementation contracts for accessibility or composition, such as touch-target dimensions and a shared readable measure. They are now product choices, not third-party reproduction requirements.
- Functional/accessibility coverage for menus, drafts, dictation state, focus return, forced colors, reduced motion, streaming, generated surfaces, files, learning flows, and share behavior.
- The large chat stylesheet for now. Consolidating it is valuable follow-up work, but it must be done incrementally with behavior-preserving tests rather than as part of an aesthetic sweep.

## Remaining design debt to watch

- `chat.module.css` and parts of `workspace.module.css` still carry override-era ordering. Future work should split or consolidate them by owner instead of adding another final override block.
- Some browser specs still contain precise geometry/color assertions. They should be revisited only when the underlying behavior changes; do not mass-delete useful coverage merely because it is strict.
- Chinese fallback depends on the bundled subset plus platform fonts. Any font change must be tested with arbitrary learner/model CJK text, not only static copy.
- `packages/ui` appears to have no production-shell consumer even though shared guards still treat it as an active package. Retiring or reintegrating it is an architecture decision outside this visual reset; it should not be silently deleted here.
