# Socrates Web design

The production Web app lives in `frontend-next/`. HeroUI v3 supplies the component
anatomy, interaction states, light and dark palettes, and visual tokens. The app
uses React Router for navigation and assistant-ui for the conversation runtime.

## Styling

Use official HeroUI components and their semantic variants. Consult the docs
matching the installed version. Use the [component registry](frontend-next/design/COMPONENTS.md)
for recurring compositions and workflows.

Consume HeroUI's background, surface, overlay, field, default, accent and status
roles directly — feature CSS reads `var(--surface)`, `var(--accent)` and their
kin, not a re-aliased copy of them. The same goes for HeroUI's spacing scale,
radius scale, motion and elevation. Do not introduce a parallel token that only
renames a HeroUI role, and do not re-skin a control HeroUI already styles:
a primary action is a primary `Button`, selection in lists and navigation is
neutral, and segmented choices use the native toggle group. Use system type for
controls, with the bundled Chinese fallback where needed. Document templates,
syntax highlighting, chart series and media previews have their own content
requirements. Keep those values with their owner.

`frontend-next/app/heroui.css` loads the official component styles and appends
the bundled Chinese fallback to the system font stack. `app/theme.css` owns
reading dimensions, viewport geometry, stacking, and the colors needed by
authored documents, media, syntax highlighting, and charts. HeroUI's blue
marks committed actions and focus. Navigation selection uses neutral fills.
Dark is the initial appearance. Light, system, custom reading canvas, and text
size are available in settings.

The chat module assembles the thread, composer, transcript, docking, results,
and workbench styles in cascade order. Document preview styles live with the
library viewer. Use the owning stylesheet when changing a surface.

Feature CSS owns layout and intrinsic content dimensions. Keep responsive rules,
focus treatment and state variations with the selector they affect. Shared
component CSS belongs to HeroUI unless a workflow has a specific requirement.

## Composition

- **Chat.** Share one reading measure across the transcript and composer. Align
  user messages to the end on the neutral default surface, and set assistant
  prose directly on the canvas. Keep inline figures, sources, documents and
  interactive results in their reading position.
- **Composer.** Keep attachment, model, dictation and send controls available as
  their state permits. Stack the editor above its controls on phones and for
  multiline drafts. Give the editor a visible focus boundary and reserve space
  for its controls as it expands.
- **Navigation.** Make the current destination and primary action easy to
  identify. Keep secondary row actions available to keyboard and touch users.
  Give the mobile drawer its own scrollable history area.
- **Settings and workspaces.** Use a stable heading and content measure. Follow
  the shared directory frame for search, filters and empty states. Preserve
  drafts, focus and scroll context when a workflow changes views.

## Accessibility and verification

Preserve labels, keyboard navigation, visible focus, focus return, touch targets,
contrast, safe areas, reduced motion, forced colors, zoom, and English and
Chinese wrapping. Use HeroUI motion for its own controls. Keep product motion
for an actual change of state, such as docking the composer.

Use Storybook to check reusable components and Playwright to check workflows in
the app. Check light and dark appearance and desktop and phone widths. Prefer
assertions for role colors, visible controls, overflow, hit areas, focus and
state preservation. Keep screenshot evidence out of Git.

The [architecture index](docs/architecture/README.md) identifies archived design
material. The [frontend QA checklist](frontend-next/design-qa.md) records the
current review criteria.
