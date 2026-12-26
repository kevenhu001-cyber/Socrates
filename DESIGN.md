# Socrates design system — production Web

**Scope:** `frontend-next/`, the production React Router application. Android owns its native implementation; the marketing site owns its editorial design. This document is the current Web visual implementation contract. The cross-product UI language and review doctrine live in [`docs/design/README.md`](docs/design/README.md); dated audits, old reference captures, `docs/plans/**`, and retired frontend documents are historical evidence, not authority.

## Product point of view

Socrates is a learning workspace, not a generic answer vending machine or a dashboard of AI receipts. The interface should make the next good question easy to ask, the answer easy to read, and the learner's accumulated context easy to recover.

The Web product uses a quiet contemporary conversational composition because that grammar is familiar and serves the task. It is not a requirement to reproduce ChatGPT or any other third-party product. External products may inform craft level and familiar affordances, but they never supply sacred measurements, colors, component shapes, or interaction rules.

## Technology decisions

The current implementation remains:

- React Router + React for the application shell and routes.
- HeroUI v3 for controls, form fields, focus-managed overlays, status and feedback.
- HeroUI's official documentation and Storybook define component variants and interaction.
- CSS layout and the persisted appearance preference support the app shell.
- assistant-ui for the conversation runtime.
- CSS Modules beside feature owners, with shared tokens in `app/theme.css`.

This is a deliberate continuation, not inertia. Replacing these foundations with shadcn/Tailwind/Radix or another component stack would be a large architectural migration with no product capability gain. New controls may be hand-built or introduced when an existing owner cannot express the needed behavior, but the choice must be justified in the PR and must not create a parallel design system for the same job.

## Visual principles

1. **Conversation first.** The blank page, transcript, and composer outrank navigation, promotion, decoration, and feature merchandising.
2. **Calm familiarity.** Use standard conversational-product affordances where they help orientation; do not copy a competitor for its own sake.
3. **Learning is the difference.** Socratic mode, memory, recall, mistakes, projects, documents, and interactive explanations are the product identity. Visual novelty should serve those mechanisms.
4. **Restrained material.** Neutral surfaces, clear type, hairline separation, and few fills. Color carries state, focus, links, data, or a real voice/action meaning — not decoration.
5. **Original, not adversarial.** We may resemble the category standard when that is the best answer, but no pixel measurement or third-party interface is frozen into law.

## Appearance and palette

Appearance defaults to **dark**. The first impression is a true-black conversational canvas; light and system-following appearance remain user-selectable reading schemes. A learner reading in daylight can choose a light stage, and a learner working at night is not met by a glaring page.

- Light: near-white canvas and white raised controls. The sidebar remains quiet and separated by a hairline rather than a heavy panel.
- Dark: true-black canvas, with raised charcoal composer/menu surfaces.
- The user bubble carries the brand navy (`#183e76` with `#f4f7fd` ink) in both schemes — one product voice, chosen deliberately, not a dark-mode accident. Assistant prose sits directly on the canvas.
- Primary send remains monochrome. Beyond the bubble, blue is a sparing accent for links, focus, selected/active state, information, and genuine voice communication — not decoration.
- Library template tiles are intentional brand artwork: vivid poster surfaces (the orange `#e66139`, gradients, deep green) with decorative display type. Their accessible names live in the real labels beneath each tile; the artwork itself stays aria-hidden.
- Success, warning, danger, info, and categorical data colors use semantic roles. Never encode state by color alone.

Custom canvas preferences remain user-controlled reading preferences. They must not become a second brand theme system.

## Typography and language

- UI uses OpenAI Sans for Latin text and OpenAI Sans SC (a GB2312-coverage variable subset) for Chinese; the two register as separate families in one chain (`--sc-font-ui`) because a shared family name lets the static Latin faces win CJK weight matching and drops Chinese to the system fallback. Noto Sans SC and platform CJK faces remain deep fallbacks. Mono uses the platform mono stack.
- Inter, JetBrains Mono, and Newsreader are document/artwork faces only, not a competing application UI voice.
- Transcript prose is optimized for sustained reading. Keep line length comfortable, permit wrapping and zoom, and test mixed Chinese/English, punctuation, formulas, tables, and code.
- Hierarchy comes from size, weight, spacing, and placement. Do not use decorative display type for ordinary product controls.

## Layout and composition

- The home surface is intentionally sparse: quiet sidebar, centered mode switch and invitation, one composer, and no default prompt suggestions. The learner's own words are the first action. One exception earns its place: when open review work exists, a single quiet continuation chip above the composer calls the learner back into their own loop — personalized state, never merchandising.
- The composer is the primary object. Attachments, dictation, voice-send, and send/stop live inside or immediately beside it. On phones the composer is intentionally two rows — the input row plus a quiet control row carrying attachment, model/reasoning access and dictation at low weight (confirmed as the product design, 2026-12-25); a non-default model or effort choice must read clearly and be reversible. Persistent controls must reflect real capabilities.
- The transcript shares one readable measure with the composer. User messages are concise bubbles aligned to the end; assistant messages read as prose on the canvas.
- Interactive explanations, charts, simulations, documents, and generated interfaces belong inline where the learner can use them without losing the conversation. Use expanded workspaces only for genuinely large or multi-panel work.
- The conversation workspace panel is a content surface, not a browser: no start-page tiles, no address bar chrome, no window-control mimicry. Its start view is the learner's own material — files, connected apps, and one search field that also accepts URLs. Entries that already live in the sidebar or composer are not repeated inside it.
- Navigation is quiet. Conversation history, learning, library, plugins, projects, tasks, and settings stay available without competing with the current question.
- Layout measurements are implementation values, not religious constants. Preserve relationships, hierarchy, hit targets, and reading comfort before exact pixels.

### Page headers

Library, Learning, Projects, Plugins, Exams, Scheduled tasks and More share one frame: `--sc-directory-width`, centred, with a 24px medium title and an optional one-line description directly below it. Titles land at the same position on every page, so moving between them changes the content and not the frame. Use `DirectoryHeader`; do not restate its measurements in a page module.

Only the current destination in the sidebar has a fill. Section icons are monochrome.

### Inline results

Apply the [OpenAI plugin UI guidelines](https://developers.openai.com/plugins/concepts/ui-guidelines) to conversational results, using Socrates typography, colors and controls:

- Tool result cards share one shape: a hairline border on the canvas, a 20px corner, a header row, and bands separated by hairlines. Never put a rounded well inside a card. For code execution the output leads and the source is one click away.
- Give a card one job. Put the title and essential information before one primary action and, if needed, one secondary action. Do not repeat the composer or restate the card in prose.
- Preview long lists and tables with a count and an explicit way to reveal the rest. Sort the complete data, not just the preview. Let the transcript handle vertical scrolling; keep wide data keyboard-accessible.
- Give related images equal visual weight, legible captions and reachable sources. Keep full credits available when preview text is shortened. Expanded views should use the extra space and preserve the reader’s inline state on return.

## Controls and components

Use the owner in `frontend-next/design/COMPONENTS.md` when one exists. Do not create a second button, menu, dialog, icon set, search field, empty state, or renderer for the same need. A new shared component requires a real repeated need and a Storybook story.

Every interactive control must account for default, hover, focus, active, disabled, loading, error, and empty states where applicable. Menus and dialogs return focus correctly. Touch/coarse-pointer targets remain at least 44px in the interaction dimension.

Icons come from the shared semantic vocabulary in `app/ui/icons.tsx`. Provider and connector marks are brand assets, not action icons. Busy states use the shared `Spinner`: a fixed track with a constant-speed arc that stays visible without motion. Never turn the brand mark into a loading icon.

## Motion

Motion explains state or orientation. One moment is authored; everything else is quiet.

**The authored moment is the thought thread.** Tool work reads as one line in the answer's column. While work runs, finished work and the current step hang on the same hairline. Opening a settled run draws that hairline downward and each step arrives as the line reaches it. No other surface competes with it: no staggered page sections, no hover lifts, no bounce.

**Product motion tiers** (`app/theme.css` and timers in `app/lib/theme.ts`):

| Tier | Duration | Use |
|---|---|---|
| micro | 100ms | press-in, exits |
| fast | 150ms | hover and colour, chevrons, menus entering |
| base | 200ms | content entering, dialogs, press release |
| large | 300ms | route stage, drawers, panels that travel |
| slow | 420ms | the docked composer |

Arrivals use `--sc-ease-out` and leave faster than they came. Loop cadences such as shimmer are periods, not tiers. State the role; do not write literal durations or curves in a module.

**Page changes.** Every link that changes the main stage uses the View Transitions API. The old stage clears first, then the new one fades in and rises 8px; the sidebar never moves. Settings brings its own rail, so it only fades.

**Press.** The content of a control dips; its frame does not. Hit areas, neighbours and anchored popovers stay where they were. A completed copy draws its check mark once.

**Overlays.** Menus and popovers grow from the edge nearest their trigger. Dialogs settle from slightly below. The search palette is instant.

Do not replay history, animate every token, or add decorative page-load choreography. Reduced motion and forced colors are product requirements: spatial movement is removed and colour feedback stays. Motion must be interruptible and never required before a control becomes usable.

## Accessibility and resilience

Preserve keyboard access, visible focus where needed, focus return, readable contrast, text wrapping and zoom, safe areas, reduced motion, forced colors, and both English and CJK copy. Loading uses skeletons or stable status rather than blank jumps. Errors name the failure and preserve drafts/input whenever recovery is possible.

Do not weaken these requirements for a visual concept. A design exception must be narrow, explained, and still accessible.

## Verification philosophy

Functional and accessibility tests are assets. Visual tests should assert product behavior and relationships — visibility, order, hit targets, contrast-sensitive semantic roles, no overlap, no clipping, draft preservation, focus return, responsive adaptation — not exact third-party measurements.

A screenshot is design evidence, not a substitute for operating the workflow. Changed UI should be inspected at desktop and phone sizes in both color schemes when relevant. Do not add golden tests whose purpose is to freeze an old aesthetic defect.

`npm run lint:design` is a small mechanical hazard check, not a taste police system and not a ratchet that freezes incidental CSS values. Design judgment belongs in review against this document.

## Historical material

The previous design corpus contained useful craft but also contradictory mandates: exact ChatGPT parity, saturated third-party voice cues, exact pixel assertions, and legacy documents for deleted trees. Those decisions were reauthorized and removed as current constraints in December 2026. Git history retains the evidence; current implementation follows this document only.
