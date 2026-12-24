# Production UI component registry

See [DESIGN.md](../../DESIGN.md) for the visual and interaction contract. This registry records
real owners; it does not require reimplementing an upstream control.

| Need | Existing owner / preferred API |
| --- | --- |
| Text command, download link | Apps SDK UI Button / ButtonLink |
| Icon command | `app/ui/IconButton.tsx` + `app/ui/icons.tsx` (named role) |
| Action hint | `app/ui/ActionHint.tsx` (SDK Tooltip); keep an accessible name on the trigger |
| Loading / busy indicator | `app/ui/Spinner.tsx` — pass a localized `label`; omit it only beside visible status text |
| Avatar, check, select, switches, alerts | SDK equivalent when suitable; existing Mantine form/overlay owner otherwise |
| Action menus | Mantine `Menu` + `app/ui/action-menu.css`: shared row height, padding, labels, dividers and touch density. Menus scroll within the available space on short screens. Custom placement middleware should retain `actionMenuSize` from the theme. |
| Dialog, drawer, popover, focus return | Mantine + `app/lib/theme.ts`; use existing modal where it implements the workflow |
| Empty state | `app/ui/EmptyState.tsx` — `size="page"` for a directory index, `size="panel"` for a side panel or dialog body |
| Directory search, segments and skeleton | `app/features/workspace/DirectoryFrame.tsx` (`DirectoryEmpty` delegates to `EmptyState`) |
| Composer and tool menu | `app/features/chat/ChatPage.tsx`, `composerTools.tsx`, assistant-ui runtime |
| Draft files | `ComposerAttachmentList.tsx`, `ComposerAttachmentCard.tsx` in chat |
| Sent files and previews | `ConversationFileDock.tsx`, `SentImageLightbox.tsx`, library `FilePreviewModal.tsx`; document and PDF previews use one solid full-screen reading surface with focus containment rather than floating cards or translucent modal overlays |
| Messages and actions | `Transcript.tsx`, `Markdown.tsx` in chat |
| Message outline | `AnswerOutline.tsx` + `.outline` in `turnActivity.module.css`; block-level navigation row, never inline with tool rows |
| Tool activity and sources | `Transcript.tsx` (`LiveActivity`, `SourceList`), `turnActivity.module.css`, `app/ui/ai/Trace.tsx`; one transient current-action line during execution, title-first bounded Sources popover |
| Research / writing / site results | `ResearchExperience.tsx`, `WritingCard.tsx`, `SiteResult.tsx`; `Outcome.tsx` supplies shared headings and Markdown download |
| Interactive result tabs | [Arc UI Tabs](https://uiarc.dev/components/tabs) adapted in `app/features/chat/surface/arc/ArcTabs.tsx` for surface tabs and OpenUI ViewSwitcher. Keep visited views in `TabView` to retain drafts. |
| Visualization & learning | chat `viz/` (`FigureCard.tsx`, `Visualization.tsx`, `options.ts`, `LiveFigure.tsx`), `VizCard.tsx`, `surface/` and `ExecutionArtifacts.tsx`; complex standalone documents share the `FigureCard` quiet frame, renderer failures share its `FigureFailure` row, Mermaid/flow diagrams read directly on the transcript canvas, and chart-widget panels suppress nested figure frames. Interactive surfaces are part of the answer, not tool artifacts (ADR 0031): they draw directly on the transcript canvas with no card frame, and their object chrome — provenance caption, view-definition escape hatch, expand control — is one quiet row revealed on hover/focus with precise pointers and always present on coarse ones. Rich interactive results use `surface/ExpandableSurface.tsx` for state-preserving inline expansion without leaving the transcript flow; ongoing live sessions use `surface/LiveSessionPin.tsx` for state-preserving picture-in-picture while the transcript scrolls |
| Errors, notices | Conversation workflow surfaces: SDK Alert; renderer failures use the quiet `FigureFailure` row. Page-level sections and dialogs: the existing Mantine Alert with `role="alert"`. Transient confirmations: `app/ui/toast.tsx`. One-line outcome ink is `scTextSuccess`/`scTextDanger`, not `c="teal|red"` |
| Brand and provider assets | `app/ui/BrandMark.tsx`, `ProviderMark.tsx`; no new standard icon source |

Storybook displays the actual shared components with production theme roles; it is a dev-only
catalog, not a new app runtime. Use `npm run storybook` to inspect and `npm run build-storybook`
to verify it. Add real stories when introducing new reusable UI or materially changing variants.
For feature-specific surfaces that depend on authenticated/session services, use the existing
Playwright mocked workspace fixture rather than fake production components in Storybook.
