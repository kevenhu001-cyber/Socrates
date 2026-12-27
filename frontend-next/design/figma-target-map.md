# Figma target map

This file maps the production React Router frontend to the only visual
reference: [Socrates final UI in Figma](https://www.figma.com/design/BOVEYRQsDoiS6spA8EA6Rv).
The Figma file uses ChatGPT labels and marks; this implementation keeps the
Socrates name and logo while translating the layout, component states, and
design variables into Socrates features.

## Route coverage

| Production route | Current page/component | Figma target / treatment |
| --- | --- | --- |
| `/` | `ChatPage` new conversation | Desktop and mobile Main / Typing / Loading frames; Compose/Home variants |
| `/chat/:chatId` | `ChatPage` transcript | Typing, Loading, Rich Layout, Detail, Booking, Expedia, Nimble Strategy Agent, Spotify, Walmart, Walmart Order frames; existing transcript and tool surfaces retain their behavior |
| `/library` | `LibraryPage` | Components, Colors, Typography, Spacing & Grid, and Shadows design language; cards, lists, filters, dialogs use shared tokens |
| `/library/studio/:documentId` | `StudioPage` and document editors | Shared token system plus Figma component states; editor canvas remains document-specific |
| `/learning/:section?` | `LearningPage` | Shared typography, spacing, card, list, menu, and status colors |
| `/projects/:projectId?` | `ProjectsPage` | Shared shell, card, list, menu, dialog, and accent tokens |
| `/plugins` | `PluginsPage` | Shared shell, card, list, icon, and status tokens |
| `/more` | `MorePage` | Shared shell, navigation, cards, and action states |
| `/exam/:examId?` | `ExamPage` | Shared form controls, cards, typography, and status colors |
| `/scheduled/:section?` | `TasksPage` | Shared navigation, list, menu, tabs, status, and date control language |
| `/settings/:section?` | `SettingsPage` | Shared spacing, typography, form control, toggle, menu, and dialog variants |
| `/sign-in` | `AuthPage` | Shared Figma form, button, field, and overlay primitives |
| `/auth/android/callback` | `AuthPage` | Shared loading and feedback states |
| `/admin` | `AdminPage` | Shared shell, typography, table, form, and feedback tokens |
| `/a/:token` | shared conversation reader | Figma transcript and message surfaces; Socrates sharing controls remain intact |
| `/profile` | redirect route | Redirects to settings; no standalone screen |
| `*` | not-found route | Shared typography, spacing, and action button language |

## Figma pages and component states

| Figma page | Production mapping |
| --- | --- |
| `Thumbnail`, `Support` | File cover and support materials; no production route |
| `ChatGPT Mobile & Desktop UI` | Chat route at 390×844 and 1512×982, including idle, typing, loading, rich results, details, booking, provider, and order states |
| `Components` | Shared `frontend-next` buttons, menus, toggle groups, composer, navigation, message, card, list, rating, and status patterns |
| `Colors` | `app/heroui.css` and `app/theme.css` semantic light/dark roles |
| `Typography` | Inter Latin face, bundled Chinese face, sizes, weights, and line heights |
| `Spacing & Grid` | Shared spacing, widths, radius, breakpoints, and responsive shell |
| `Shadows` | Composer, surface, and overlay elevation tokens |
| `Foundations` and divider pages | Empty organizational pages; no separate product surface |

The chat page contains 71 top-level frames. Their ids, titles, viewport sizes,
and intended route family are recorded below so each design frame is accounted
for. Component-set variants and local variable definitions are cached beside
the screenshots under `/tmp/socrates-figma-cache/`.

### Mobile frames (34)

| Node id | Frame | Size | Socrates mapping |
| --- | --- | ---: | --- |
| 4457:6508 | ChatGPT5 - Walmart Order | 390×1772 | OpenUI fixture · pickup · time selected |
| 4451:15839 | ChatGPT5 - Walmart Order | 390×1773 | OpenUI fixture · pickup · time unset |
| 4464:111218 | ChatGPT5 - Walmart | 390×2363 | OpenUI fixture · basket · short list |
| 4464:111895 | ChatGPT5 - Walmart | 390×844 | OpenUI fixture · basket · quantity change |
| 4445:5657 | ChatGPT5 - Walmart | 390×3426 | OpenUI fixture · basket · expanded list |
| 4445:5598 | ChatGPT5 - Loading | 390×844 | ChatPage · loading · Yes |
| 4445:2843 | ChatGPT5 - Loading | 390×844 | ChatPage · loading · No Mushrooms |
| 4445:2657 | ChatGPT5 - Typing | 390×844 | ChatPage · follow-up · No mushroo |
| 4445:2398 | ChatGPT5 - Rich Layout | 390×844 | ChatPage · reply |
| 4442:3889 | ChatGPT5 - Loading | 390×844 | ChatPage · loading · with jump to latest (pending) |
| 4445:2339 | ChatGPT5 - Loading | 390×844 | ChatPage · loading · Weight management |
| 4442:3637 | ChatGPT5 - Typing | 390×844 | ChatPage · follow-up · Weight manageme |
| 4442:3544 | ChatGPT5 - Rich Layout | 390×844 | ChatPage · reply |
| 4442:3039 | ChatGPT5 - Loading | 390×844 | ChatPage · loading · I’m vegetarian, but my partn |
| 4442:2744 | ChatGPT5 - Typing | 390×844 | ChatPage · follow-up · I’m vegetarian, but my partner eats mea |
| 4442:2277 | ChatGPT5 - Rich Layout | 390×844 | ChatPage · reply |
| 4442:2064 | ChatGPT5 - Loading | 390×844 | ChatPage · loading · I want to create a weekly di |
| 4441:1587 | ChatGPT5 - Typing | 390×844 | ChatPage · New chat · draft |
| 4445:5142 | ChatGPT5 - Walmart | 390×844 | OpenUI fixture · weekly meals · Yes |
| 4445:3028 | ChatGPT5 - Walmart | 390×844 | OpenUI fixture · weekly meals |
| 4420:1295 | ChatGPT5 - Nimble Strategy Agent | 390×844 | Markdown fixture · strategy |
| 4420:2045 | ChatGPT5 - Expedia | 390×844 | OpenUI fixture · flights |
| 4402:39935 | ChatGPT5 - Spotify | 390×844 | OpenUI fixture · playlist |
| 4402:39791 | ChatGPT5 - Booking | 390×844 | OpenUI fixture · hotels |
| 4420:1859 | ChatGPT5 - Typing | 390×844 | ChatPage · New chat · draft |
| 4420:1684 | ChatGPT5 - Keyboard | 390×844 | ChatPage · New chat · keyboard focus |
| 4420:1535 | ChatGPT5 - Main | 390×844 | ChatPage · New chat · idle |
| 4402:40348 | ChatGPT5 - Detail | 390×844 | OpenUI fixture · map detail |
| 4402:40290 | ChatGPT5 - Detail | 390×844 | OpenUI fixture · restaurant detail |
| 4402:40198 | ChatGPT5 - Rich Layout | 390×844 | OpenUI fixture · map |
| 4402:40112 | ChatGPT5 - Rich Layout | 390×844 | OpenUI fixture · menu |
| 4402:40043 | ChatGPT5 - Rich Layout | 390×844 | OpenUI fixture · gallery |
| 4402:39701 | ChatGPT5 - Rich Layout | 390×844 | OpenUI fixture · restaurants |
| 4420:1172 | ChatGPT5 - Loading | 390×844 | ChatPage · loading · Can you send me a list of pi |

### Desktop frames (37)

| Node id | Frame | Size | Socrates mapping |
| --- | --- | ---: | --- |
| 4983:16930 | ChatGPT5 - Main | 1512×982 | ChatPage · New chat · idle |
| 4983:16940 | ChatGPT5 - Typing | 1512×982 | ChatPage · New chat · draft |
| 4996:22357 | ChatGPT5 - Typing | 1512×982 | ChatPage · New chat · draft |
| 4983:16950 | ChatGPT5 - Loading | 1512×982 | ChatPage · loading · Can you send me a list of pi |
| 4996:22600 | ChatGPT5 - Loading | 1512×982 | ChatPage · loading · I want to create a weekly di |
| 4996:23626 | ChatGPT5 - Loading | 1512×982 | ChatPage · loading · I’m vegetarian, but my partn |
| 4996:24366 | ChatGPT5 - Loading | 1512×982 | ChatPage · loading · Weight management |
| 4996:24597 | ChatGPT5 - Rich Layout | 1512×982 | ChatPage · reply |
| 4996:23861 | ChatGPT5 - Rich Layout | 1512×982 | ChatPage · reply |
| 4983:16963 | ChatGPT5 - Rich Layout | 1512×982 | OpenUI fixture · skeleton · menu |
| 4995:12059 | ChatGPT5 - Rich Layout | 1512×982 | OpenUI fixture · skeleton · map |
| 4996:16302 | ChatGPT5 - Detail | 1512×982 | OpenUI fixture · split map |
| 4996:20423 | ChatGPT5 - Detail | 1512×982 | OpenUI fixture · split map |
| 4996:19387 | ChatGPT5 - Detail | 1512×982 | OpenUI fixture · map detail |
| 4996:19863 | ChatGPT5 - Detail | 1512×982 | OpenUI fixture · skeleton · map detail |
| 4995:13865 | ChatGPT5 - Rich Layout | 1512×982 | OpenUI fixture · map |
| 4983:16982 | ChatGPT5 - Booking | 1512×982 | OpenUI fixture · hotels |
| 5047:33294 | ChatGPT5 - Booking | 1512×982 | OpenUI fixture · playlist (Spotify content in Booking frame) |
| 5047:33776 | ChatGPT5 - Expedia | 1512×982 | OpenUI fixture · flights |
| 5047:35035 | ChatGPT5 - Nimble Strategy Agent | 1512×982 | Markdown fixture · strategy |
| 4983:16998 | ChatGPT5 - Rich Layout | 1512×982 | OpenUI fixture · skeleton · restaurants |
| 4996:22835 | ChatGPT5 - Rich Layout | 1512×982 | ChatPage · reply |
| 4996:23318 | ChatGPT5 - Typing | 1512×982 | ChatPage · follow-up · I’m vegetarian, but my partner eats mea |
| 4996:24123 | ChatGPT5 - Typing | 1512×982 | ChatPage · follow-up · Weight manageme |
| 4996:24859 | ChatGPT5 - Typing | 1512×982 | ChatPage · follow-up · No mushroo |
| 5047:20243 | ChatGPT5 - Loading | 1512×982 | ChatPage · loading · No Mushrooms |
| 5047:23673 | ChatGPT5 - Loading | 1512×982 | ChatPage · loading · Yes |
| 5047:20487 | ChatGPT5 - Walmart | 1512×982 | OpenUI fixture · weekly meals |
| 5047:23084 | ChatGPT5 - Walmart | 1512×982 | OpenUI fixture · weekly meals · Yes |
| 5047:23905 | ChatGPT5 - Walmart | 1512×3360 | OpenUI fixture · basket · expanded list |
| 5047:28889 | ChatGPT5 - Walmart | 1512×3360 | OpenUI fixture · basket · expanded list |
| 5047:25453 | ChatGPT5 - Walmart | 1512×982 | OpenUI fixture · basket · quantity change |
| 5047:30059 | ChatGPT5 - Walmart Order | 1512×1720 | OpenUI fixture · pickup · time unset |
| 5047:32426 | ChatGPT5 - Walmart Order | 1512×1720 | OpenUI fixture · pickup · time selected |
| 4983:17014 | ChatGPT5 - Rich Layout | 1512×982 | OpenUI fixture · skeleton · gallery |
| 4983:19505 | ChatGPT5 - Rich Layout | 1512×982 | OpenUI fixture · gallery |
| 4983:17029 | ChatGPT5 - Rich Layout | 1512×982 | OpenUI fixture · menu |

## Shared visual rules

- Desktop shell: 260px navigation rail, 10px rail-to-canvas gap, 768px default
  chat column, and a 52px desktop header rhythm.
- Mobile shell: 44px app header plus the device safe area; content remains
  touch-sized and scrollable at the 390px Figma width.
- Light palette: `#ffffff`, `#e8e8e8`, `#f3f3f3`; primary, secondary, and
  tertiary ink `#0d0d0d`, `#5d5d5d`, `#8f8f8f`.
- Dark palette: `#212121`, `#303030`, `#414141`; primary, secondary, and
  tertiary ink `#ffffff`, `#cdcdcd`, `#afafaf`.
- Accent roles: blue `#0285ff`, red `#e02e2a`, orange `#e25507`, green
  `#008635`; dark-mode semantic red/orange/green use `#ff8583`, `#ff9e6c`,
  and `#40c977`.
- Socrates branding and product wording stay in place. Figma's component
  behavior, size, alignment, and state treatment inform the implementation.

## Local Figma cache

The complete read-only extraction is stored outside the repository at
`/tmp/socrates-figma-cache` so design assets and screenshots do not enter a
commit. It contains:

- 11 page inventories and representative design-context responses;
- the 71 top-level chat frames listed above (34 mobile and 37 desktop), plus
  page and foundation captures for 87 PNG screenshots total;
- 105 component nodes across 21 component sets, including each discovered
  variant and its properties;
- 6 variable collections with 107 variables;
- 147 cached SVG/PNG assets and the asset manifest.

The detailed component inventory is in `inventory/4420-2484.json`, variables
are in `inventory/variables.json`, extracted node contexts are in `contexts/`,
and image exports are in `screenshots/` and `assets/`.

## Browser verification

The production frontend was opened in the browser at 1512×982 for route
coverage, and at 390×844 for the mobile home and model selector. The home
layout was checked against the matching Figma Main frames. The desktop chat
column is 768×56 for the composer; the Figma mobile prompt cards are 202×72
with the composer at 366×44. The mobile selector opens with model, reasoning,
Manage models, and Chat/Tutor controls. The More menu opens with prompt actions
and a working single-selection conversation-mode group; Chat→Tutor→Chat was
exercised and returned to Chat. The light/dark root tokens were checked against
the Figma values; dark mode resolves to `#212121` background, `#303030`
secondary surface, and `#ffffff` primary text.

For a pixel-difference check, the 1512×982 Figma desktop capture was resampled
to the browser capture's 1280×831 dimensions. Mean absolute RGB error was
5.65/255 for the whole image, 2.33/255 for the main home content region, and
1.67/255 around the composer and suggestions. The sidebar region measured
19.73/255 because Socrates keeps its own logo, navigation, account, and live
recent chats. The 390×844 Figma mobile capture was resampled to the browser
capture's 780×1688 pixels; whole-image error was 4.00/255 and the bottom cards
and composer region measured 10.27/255. That region still differs in the
incognito placeholder and the empty-send icon, and the browser does not render
Figma's iOS status and home bars. These metrics include text and live data, so
they are comparison evidence rather than a claim of pixel identity.

Routes opened and checked for a loaded page state:

- `/`, `/chat/:chatId`;
- `/library`, `/library/studio/:documentId`;
- `/learning`, `/learning/classroom`, `/projects`, `/plugins`, `/more`;
- `/exam`, `/scheduled`;
- `/settings`, `/settings/display`, `/settings/models`, `/settings/account`;
- `/auth/android/callback`, `/admin`, and an unknown route.

`/profile` redirected to account settings. `/sign-in` redirected to `/` because
the browser profile was authenticated, so the unauthenticated screen was not
available in this run. A valid `/a/:token` link was not available; creating a
share solely for this check was avoided. Browser checks did not submit prompts
or save document edits.

The chat pass uses cached conversations in the production React tree, with
local image fixtures and a suspended test stream for loading states. The
original unsent composer draft was restored. The local comparison index is
`/tmp/socrates-figma-cache/index.html`. Its CSV records mean absolute RGB
error on a 0–255 scale and the share of pixels whose largest channel
difference exceeds 24 after resampling both captures to the frame size.
These measurements include the entire viewport, including OS and brand
differences. No automatic visual acceptance threshold was applied.

## Coverage limits

The Figma file supplies detailed product frames for chat, component states,
foundations, and visual tokens. It does not supply dedicated layouts for the
Library, Learning, Projects, Plugins, Exam, Scheduled, Settings, Auth, or Admin
routes. Those routes use the shared Figma typography, neutral ramps, accents,
radii, borders, shadows, and component states; they cannot be called
frame-by-frame pixel matches to a nonexistent route design. All 71 chat frames
have browser comparisons. The rich results are examples using the existing
renderer. Provider data, booking and order execution, music playback, linked
map panels, and native iOS keyboard behavior remain outside this verification.
No third-party service was contacted to place an order. Socrates keeps its
own navigation and actions, so sidebar content differs from the source.
