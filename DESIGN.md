# Socrates Web design

The production Web app lives in `frontend-next/`. HeroUI v3 supplies the component
anatomy, interaction states, light and dark palettes, and visual tokens. The app
uses React Router for navigation and assistant-ui for the conversation runtime.

## Styling

Use official HeroUI components and their semantic variants. Consult the docs
matching the installed version. Use the [component registry](frontend-next/design/COMPONENTS.md)
for recurring compositions and workflows.

Use HeroUI's background, surface, overlay, field and status roles directly. Use
its spacing and radii for feature layout, and system type for controls, with the
bundled Chinese fallback where needed. Document templates, syntax highlighting,
chart series and media previews have their own content requirements. Keep those
values with their owner.

`frontend-next/app/theme.css` owns reading dimensions, appearance preferences,
and shared product roles. It sets the primary accent to a darker blue so the
default foreground meets text contrast requirements. The initial appearance
defaults to dark, and users can choose light, dark or system. Their custom
reading canvas and text-size options continue to apply.

Feature CSS owns layout and intrinsic content dimensions. Keep responsive rules,
focus treatment and state variations with the selector they affect. Shared
component CSS belongs to HeroUI unless a workflow has a specific requirement.

## Composition

- **Chat.** Share one reading measure across the transcript and composer. Align
  user messages to the end using the soft accent surface, and set assistant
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
