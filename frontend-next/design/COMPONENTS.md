# Production UI component registry

See [DESIGN.md](../../DESIGN.md) for the visual and interaction contract. This registry records
real owners; it does not require reimplementing an upstream control.

| Need | Existing owner / preferred API |
| --- | --- |
| Text command, download link | Apps SDK UI Button / ButtonLink |
| Icon command | `app/ui/IconButton.tsx` + `app/ui/icons.tsx` (named role) |
| Action hint | `app/ui/ActionHint.tsx` (SDK Tooltip); keep an accessible name on the trigger |
| Avatar, check, select, switches, alerts | SDK equivalent when suitable; existing Mantine form/overlay owner otherwise |
| Dialog, drawer, popover, focus return | Mantine + `app/lib/theme.ts`; use existing modal where it implements the workflow |
| Directory search, segments, empty and skeleton | `app/features/workspace/DirectoryFrame.tsx` |
| Composer and tool menu | `app/features/chat/ChatPage.tsx`, `composerTools.tsx`, assistant-ui runtime |
| Draft files | `ComposerAttachmentList.tsx`, `ComposerAttachmentCard.tsx` in chat |
| Sent files and previews | `ConversationFileDock.tsx`, `SentImageLightbox.tsx`, library `FilePreviewModal.tsx` |
| Messages and actions | `Transcript.tsx`, `Markdown.tsx` in chat |
| Research / writing / site results | `ResearchExperience.tsx`, `WritingCard.tsx`, `SiteResult.tsx`; `Outcome.tsx` supplies shared headings and Markdown download |
| Visualization & learning | chat `viz/`, `surface/` and `ExecutionArtifacts.tsx` |
| Errors, notices | SDK Alert, existing Mantine alerts and `app/ui/toast.tsx` |
| Brand and provider assets | `app/ui/BrandMark.tsx`, `ProviderMark.tsx`; no new standard icon source |

Storybook displays the actual shared components with production theme roles; it is a dev-only
catalog, not a new app runtime. Use `npm run storybook` to inspect and `npm run build-storybook`
to verify it. Add real stories when introducing new reusable UI or materially changing variants.
For feature-specific surfaces that depend on authenticated/session services, use the existing
Playwright mocked workspace fixture rather than fake production components in Storybook.
