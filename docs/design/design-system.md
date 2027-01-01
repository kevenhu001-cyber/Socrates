# Socrates design system — 2027-01-01

This document records the implementation specification for the visual upgrade; [root DESIGN.md](../../DESIGN.md) remains the primary contract. Use the [component registry](../../frontend-next/design/COMPONENTS.md). Do not add a competing token system or duplicate components. See [design research](design-research.md) for actual observed references.

## Principles
Quiet, neutral, precise. One owner per surface. The answer is the content, not a card. A compact, truthful activity row is a navigation aid, not a log dump. Keep the Socrates glass material and recognizable composer silhouette; use reflection only on localized glass, not heavy outline or decoration. Real status colors and service brands are the exception to grayscale. Avoid dashboard cards, effects without interactions, and gratuitous labels.

## Roles and component spec
- HeroUI theme (`app/heroui.css`): semantic background, surface, overlay, default, muted, accent, border, focus and real status roles; maintain dark-first true-black canvas and light paper neutral to preserve existing identity, with neutral stepped layers and legible ink. Gradients belong only to material. User-selected colors/status and provider marks remain intact.
- Type: existing Inter / Noto Sans SC/system fallback, UI 14px, supporting 13px, prose and editor 16px, page heads 24–26px; weight 400 body/500 labels/600 heads, prose line-height ~1.65. Preserve LaTeX, fixed-width code and explicit user reading preference.
- Spacing: prefer HeroUI spacing multiples 4, 6, 8, 12, 16, 20, 24, 32 and 48; 768px conversation measure, align composer/thread on equal gutters. Preserve existing 36px visual command rhythm and 44px touch target; icons normally 18–20px. Existing small pill commands and 26–28px composer shape are intrinsic; list row radius 8–12, menu 14–18, modal 20–24. Prefer low contrast tonal hover/selected over borders. Focus-visible remains visible; forced colors never rely on tone alone.
- Motion: existing fast/base/slow tokens 150/220/300ms, composer morph 320ms, standard decelerating curve via `--ease-out-fluid`. For press 100–120ms; do not alter control geometry or restart repeated streaming/loaded rows. Honor reduced motion, forced colors, reduced transparency and unsupported backdrop-filter.
- Glass: contrast-preserving fallback to solid composer, overlay or surface. Supported localized 22px blur and a gentle neutral sheen; softer depth and quiet single edge reflection. No whole-page blur or animated decoration.

## Map
| Owner | Workflow |
| --- | --- |
| ChatPage.tsx, chat-composer.css, composerMenus.module.css, models.tsx | persistent composer/docking, real apps/context/tools, model/effort, dictation/send/stop and attachments |
| Transcript.tsx, ToolRunTrace.tsx, turnActivity.module.css, Sources.tsx, Markdown.tsx, EvidenceCitation.tsx | readable prose, real source ids/domains, current activity and compressed history, accessible disclosure |
| workspace.tsx / workspace.module.css | stable desktop rail and mobile drawer with existing history and grouping |
| SettingsPage.tsx / settings.module.css | same neutral selection, navigation, accessible fields/dialogs, actual account states |
| Native SocratesApp.kt / SocratesControls.kt | Compose equivalent; stable keyboard insets, single trailing control and localized tonal glass gradient without false blur claims |

Keep production API, data persistence, permissions, tool protocol, model configuration and existing semantic controls. No new dependency or duplicate visual system. Validate actual application across desktop/tablet/phone, both schemes, Chinese wrapping, keyboard, focus and reduced motion; screenshot evidence outside Git. Inspect before/after and refine at least three times. Distinguish browser fixture, native build, physical device, CI, and production.

## Concrete semantic roles in this implementation

These are the roles consumed from the existing HeroUI theme, not a new parallel palette. Values below are source theme declarations; user reading preferences and actual compositing determine rendered pixels.

| Role | Light | Dark |
| --- | --- | --- |
| Canvas (`--background`) | #FCFCFC | #000000 |
| Surface / secondary surface | #FFFFFF / #F3F3F3 | #000000 / #2F2F2F |
| Overlay | #FFFFFF | #2F2F2F |
| Main ink / muted | #0D0D0D / #5D5D5D | #EDEDED / #CDCDCD |
| Informative tertiary ink | #737373 | #AFAFAF |
| Selected neutral base | #F3F3F3 | #414141 |
| Hover | black 5% | white 10% |
| Border (fields / essential boundaries) | black 10% | white 15% |
| Primary action | #212121 / white | #F5F5F5 / #212121 |
| Composer solid fallback | #FFFFFF | #1E1E20 |
| Composer glass tint | white 88% | #1E1E20 at 84% |
| Popup glass tint | overlay 94% | overlay 94% |

The scoped composer sheen is a restrained 160° neutral gradient with 22px blur and 115% saturation where supported. Normal send/voice action circles use pure tonal contrast without an outer shadow halo; actual keyboard focus remains outlined. The action's 36px appearance is inside a 44px touch target. The single glass editor has no backing context rail. Connected apps and templates are accessible from More tools. The tools popover anchors to the editor edge with two compact columns on wide screens and six single-column primary rows on phones, disclosing lower-frequency tools on demand, with bounded scrolling only when viewport height is insufficient; model picker is 280px with 16px radius and 6px gap. Long lists scroll independently of the drawer's title, search, and Done action. Data-driven model names and real provider assets are used; unknown providers receive an existing neutral fallback.

Type roles: `--text-xs` 13px, `--text-sm` 14px, `--text-base` 16px, lg 18px, xl 20px, 2xl 24px, 3xl 26px, 4xl 32px. Body leading 1.7; editor 26px line height at default 16px size; headings use 1.25–1.5. User text scale settings still apply where specified. A short formula stays together where it fits; wide display equations retain horizontal scrolling and accessibility.

Motion: textarea's measured height settles with the existing 150ms fast token, model pages 220ms with deceleration, popover content anchored to the real trigger, composer explicit morph 320ms. Stable 44px hit regions never animate independently; transient glyphs settle over 120–220ms. Existing view transitions preserve the input DOM across home/dock and expand/collapse. Live activity uses one subtle state pulse rather than competing pulse + title shimmer. Settled trace history does not replay decorative entrance animations. Only real backend-provided public summaries or explicitly labeled server summaries/outlines are rendered. Raw provider reasoning is not shown in the Web transcript, and public shares omit its projection. This does **not** change private authenticated transport/storage compatibility.

Native Compose uses the existing theme/action semantics, localized neutral gradient over opaque material, bottom-anchored size animation, and a stable 48dp touch lane with 36dp visual action; no claim of real Android background blur. SDK/emulator availability determines required CI/device verification.

Empty states on directory pages and workbench panels use the existing shared EmptyState: one monochrome functional glyph over a neutral surface (56px page, 40px compact panel, 48px mobile directory). No decorative orbit, dashed outline or status-colored dot without meaning. The task starter icon retains its intentional standalone treatment. Settings uses its compact existing inline empty row with the same semantic colors, not another ornamental illustration.

## Structural revision — composer and conversation

Connected-app marks originate from the existing authenticated connector response, and the More entry opens the existing connected-app flow. The editor displays only explicitly selected apps, never a permanent context rail. The shared editor retains the same draft, file dropzone, IME and submit ownership. A single menu remains responsible for pointer and keyboard choices; placement is measured against the editor. On short viewports the menu is bounded rather than clipping off-screen. The attachments group comes first. Common creation and learning choices use compact rows; lower-frequency site, exam and related tools appear on demand through More tools. The workbench is reachable from its desktop header control and the phone’s More menu. Apps remain reachable in More in all composer layouts. Prompt templates remain available under More tools, away from the primary writing surface. Command labels replace redundant subtitles. A small semantic palette tints only the core image, research, writing, study and canvas glyphs, with separately tuned light/dark values and a forced-colors fallback. Menu open/close follows the same physical seam with an aligned reveal and collapse; the named editor and controls move in the existing route transition.

In answers, cited-first source previews expose real title/domain/mark directly below their claim-bearing prose; the single full-source entry keeps all uncited pages and existing link previews. Individual tool details remain expandable in a compact status timeline, with an actual state, target, and duration (where supplied). A repeated caption/target is not repeated visually. Copy, rating, regenerate, share and overflow use the same direct strip on desktop/mobile, and secondary controls stay in overflow. No speculative source/step generation.

Navigation has an independent project disclosure with its nested history, existing project route, and stable new-chat/search controls. On phones the new-chat/search controls remain reachable in a bottom dock, separate from the account entry; settings use the existing accessible segmented control with a measured selected indicator.

## Owner-approved compact command layout (2027-01-02)

The owner selected the B paired-row desktop direction and the A classic phone direction with less initial content. The popup is detached from the editor by 6px, with 440px/296px maximum widths, equal desktop columns and conventional horizontal icon-label rows. Mobile presents six common commands and leaves camera, library, writing, canvas, workspace, site, exam, templates and connected apps under More. Stable collection identities prevent stale commands across the two pages. The composer stays put; popup entry and dismissal use a restrained short opacity/scale transition rather than a full-width structural wipe. Templates remain lower frequency. Preserve accessibility, keyboard return, and upload functionality.

Settings must describe real behavior: the reading preview uses the actual grid preference, and the active model provider remains directly editable/deletable through the existing confirmation flow. Selected provider is not a claim of healthy connectivity.

### Owner revision — single composer surface

Keep the glass editor as the only writing surface. The backing context tray and its permanent apps entry are removed; Connected apps is always accessible via More, while explicitly selected app chips remain inside the editor. The empty home shows only the invitation and composer, with no prefilled starter or mode-example buttons. Menus anchor directly to the editor, preserving six phone primary rows, two desktop columns, and a compact secondary page. Existing attachment and send controls and named editor transitions remain.
