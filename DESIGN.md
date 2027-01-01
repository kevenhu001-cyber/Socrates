# Socrates Web design

The production Web app lives in `frontend-next/`. HeroUI v3 supplies the component
anatomy, interaction states, light and dark palettes, motion, elevation and visual
tokens. The app uses React Router for navigation and assistant-ui for the
conversation runtime. ADR 0033 is the decision record for this direction.

## Styling authority

Use official HeroUI components and their semantic variants. Consult the docs
matching the installed version and the [component registry](frontend-next/design/COMPONENTS.md)
for recurring compositions. Do not build a parallel palette, icon set, control
system or visual token layer.

Consume HeroUI's background, surface, overlay, field, default, accent and status
roles directly — feature CSS reads `var(--surface)`, `var(--accent)` and their
kin, not a re-aliased copy of them. The same goes for HeroUI's radius, spacing,
motion and elevation. Do not re-skin a state HeroUI already styles: a primary
action is a primary `Button`, fields use HeroUI field treatment, selection in
lists and navigation is neutral, and segmented choices use the native toggle
group.

`frontend-next/app/heroui.css` is the only global HeroUI theme customization.
It keeps HeroUI's semantic model while recalibrating the neutral ramp for the
product's true-black dark canvas and quiet paper-like light canvas, and appends
the bundled Chinese fallback to the system font stack. The product accent is neutral and inverts with the canvas; status colors retain
their semantic hue and links retain a distinct readable link color. Any further
global customization belongs in that file, uses HeroUI tokens or exposed
component custom properties, and must work in both schemes.

`app/theme.css` owns only product concerns HeroUI does not provide: reading
measure, viewport geometry, page stacking, touch floors, chart/data palettes,
syntax colors, file-kind colors, and fixed document/media/presenter colors.
Feature CSS owns layout, reading measure and genuinely feature-specific shapes.
Shared control appearance belongs to HeroUI.

## Visual language

The interface is a quiet learning workspace close in spirit to ChatGPT's dark
conversational surface, not a dashboard of feature cards.

- Dark begins as true black; light is a calm paper white. Regions separate
  primarily through small neutral value steps, spacing and hairlines where
  HeroUI or the workflow calls for them.
- The accent is monochrome, as in ChatGPT: a committed action inverts the
  canvas (black on light, white on dark). Links and active indicators use ink,
  and only explicit information/status semantics (success, warning, danger)
  carry a hue. Passive model/project/context pills, ordinary selection,
  navigation and decorative chrome are neutral.
- Chrome icons use the shared monochrome stroke set. Color in icons is not a
  launcher language; color belongs to content, data, learning state or a real
  brand/provider mark.
- Cards are for actual objects or grouped controls. Assistant prose, ordinary
  directory rows and settings rows should not become nested decorative boxes.
- Learning, chart, document and media content may be rich. Their containers
  remain quiet so the content carries the visual weight.

## Typography and control proportions

Use the shared HeroUI type ladder: 16px body and input text, 14px ordinary
navigation and command labels, 13px supporting metadata, 24–26px directory/detail
headings, and 26px for the welcome heading. Use regular-weight supporting
copy and medium-weight command or section labels. The bundled Noto Sans SC is
preferred for Chinese UI text; keep document-specified fonts intact.

Desktop command buttons use a 36px rhythm with 18px monochrome glyphs. Use
32px compact buttons for secondary actions in dense rows and 40px buttons
for prominent standalone actions. Text commands, icon commands and detached
segments share a full pill radius. Preserve 44px minimum touch targets on
mobile and coarse pointers without enlarging the glyphs. Selection
uses complete neutral pills (HeroUI detached toggle groups), not adjacent
square fills or accent-colored borders. The composer is one self-contained glass writing surface, with no exposed backing tray or idle prompt presets. Connected apps remain under More. The owner-approved tools surface is a separate,
compact menu positioned 6px outside the field: up to 440px on desktop with
two equal columns of horizontal command rows; up to 296px on phones with a
short single-column list. Desktop labels use 38px rows; mobile rows preserve
44px minimum targets. Icon/label pairs align left with consistent spacing.
Phones show six primary actions (photos, files, image creation, research,
study outline, more); less-used camera, library, writing, canvas and other
commands live on a secondary page with Back. Desktop uses the same established
command identity and keeps its denser common actions directly accessible.
Projects retain their own product entry points. The desktop workspace uses
its header control; on phones the workspace remains accessible under More. Templates never occupy primary chrome. A small
number of functional glyphs carry restrained semantic tints; labels, focus,
and selection remain neutral. No decorative icon tiles; do not use the
withdrawn centered grid as a visual reference.

## Composition

- **Chat.** Share one reading measure across the transcript and composer. The
  empty first run centers the greeting and composer; enabled study shortcuts
  may appear as quiet secondary text commands without recommendation cards. Align user messages to the end on the neutral
  HeroUI default surface, and set assistant
  prose directly on the canvas. Keep inline figures,
  sources, documents and interactive results in their reading position.
  Tool actions use readable 14px text with subordinate 12px timing metadata.
  Generated file rows use a compact 52px baseline: keep the filename, file-kind
  glyph and download/preview controls; do not repeat its extension as metadata.
  Code uses 14px text with 22px line height, with the toolbar on the same surface.
- **Composer.** Treat the composer as one field with one visual owner. Keep
  attachment, model, dictation and send controls available as their state
  permits. The editor rests on its own row above the control row at every
  width; the card grows as the draft wraps rather than morphing between
  layouts. This is a workflow layout, not a second component. The composer itself owns a subtle neutral frosted material,
  with a solid fallback, one edge reflection and localized blur only when supported.
  Real selected context and attachments appear in compact rows above the editor,
  leaving the action rail stable at all widths. Pointer focus
  adds no separate ring or border — the caret carries it — while keyboard focus keeps
  a neutral outline; reserve space for controls as it expands.
- **Navigation.** Use one neutral rail/drawer tone. Make the current destination
  and primary action easy to identify. Keep secondary row actions available to
  keyboard and touch users. Give the mobile drawer its own scrollable history
  area.
- **Settings and workspaces.** Use stable headings, quiet row directories,
  hairline grouping and a readable content measure. Directory titles live in
  the page content (24px/28px) rather than moving into the shared phone chrome.
  Search and creation controls sit in or immediately below the page header.
  The top application bar is reserved for navigation and chat controls.
  Use a tonal fill for selection at rest; keyboard focus and forced colors
  keep a visible outline. Follow the shared directory
  frame for search, filters and empty states. Preserve drafts, focus and scroll
  context when a workflow changes views.
- **Menus and overlays.** Prefer direct HeroUI Dropdown, Popover, Modal, Drawer,
  Tabs, Slider and field anatomy. Shared adapters exist only where they encode
  recurring product behavior; they must not reimplement behavior React Aria or
  HeroUI already owns.


## Motion

Use HeroUI's built-in selection indicators and Disclosure height transitions.
Keep decorative indicators pointer-transparent and include detail spacing inside
the measured disclosure rather than animating separate margins. Route changes
preserve the surrounding shell, keep readable content visible throughout, and
settle in 200–240ms; side workbench transitions use the same easing family.
Product-owned motion uses the shared cadence (`--sc-motion-fast`, `--sc-motion-base`,
`--sc-motion-slow`) with HeroUI's decelerating curves. A live turn — one sent, retried or
branched after the conversation opened — rises in once; loaded history and formulas appear
at full opacity without entry or exit fades, and a virtualized row never replays its
entrance. Streaming text arrives at display cadence with a steady caret, and each new block
settles once as it opens without restarting while it fills. Figures, charts, sources and
interactive results settle once when ready, and a shape reserved for a result still arriving
carries the same slow sweep as the figure placeholder. Running tool activity stays visibly
alive: its glyph pulses and its title carries a sheen until the step settles, while the
trace itself stays collapsed; only backend-declared public summaries or labeled published outlines may be disclosed, not raw provider reasoning. Hover action rows fade and rise into place rather than
popping in. A picked mode settles onto the composer as the draft slides aside for it, and
the tools trigger takes the mode's glyph.
Composer expansion uses named view transitions so its field and controls keep
their spatial continuity while the greeting switches without fading (300ms
expansion, 240ms collapse). Honor reduced motion and forced colors and keep focus and drafts
intact.

## Accessibility and verification

Preserve labels, keyboard navigation, visible focus, focus return, touch targets,
contrast, safe areas, reduced motion, forced colors, zoom, and English and
Chinese wrapping. Use HeroUI motion for its own controls. Keep product motion
for an actual change of state, such as docking the composer or changing routes.

Use Storybook to check reusable components and Playwright to check workflows in
the app. Check light and dark appearance and desktop and phone widths. Prefer
assertions for role colors, visible controls, overflow, hit areas, focus and
state preservation. Keep screenshot evidence out of Git.

The [architecture index](docs/architecture/README.md) identifies archived design
material. The [2027-01-01 research](docs/design/design-research.md) and
[design-system implementation map](docs/design/design-system.md) supplement this
contract with observed evidence and component ownership; other dated records
are historical evidence, not competing specifications. The [frontend QA checklist](frontend-next/design-qa.md) records
the current review criteria.
