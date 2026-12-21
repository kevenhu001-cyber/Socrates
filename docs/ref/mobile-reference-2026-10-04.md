# Mobile reference contract — 2026-10-04

Current home-header and drawer behavior is updated in
[the 2026-10-18 reference](mobile-reference-2026-10-18.md). The original capture
below remains context for the unchanged directory and composer surfaces.

The six user-provided screenshots show home, the free account drawer, session
actions, plugins, the library and the account menu. Their 1200×2670 images
include 306px of Android/Chrome chrome. Compare the webpage at 390×769 CSS
pixels after excluding that browser area. Socrates keeps its brand and real
account, session, file and connector data.

| Surface | Reference geometry at 390px | Owner |
| --- | --- | --- |
| Header | 56px high, safe area added independently | `polish/mobile-shell.css` |
| Home | 16px side gutters, centered greeting at 40.5% of content height | `polish/mobile-shell.css` |
| Composer | two rows, 32px visual controls inside 44px touch targets, 22px corners, 7px side gutters, 24px bottom clearance | `frontend-next/app/features/chat/chat.module.css` |
| Drawer | 254px, 40px navigation/history rows, bottom account block | `polish/mobile-sidebar.css` |
| Directories | 36px search, 40px tabs/app icons, 60px file rows | `polish/mobile-directories.css` |
| Popovers | viewport-clamped portal, 40px rows, 20px corners | `menu/AnchoredMenu.tsx`, `components/sidebar.css` |
| Colors | dark page #0d0d0d, composer #303030 with #4f4f4f edge, menus #212121, send disc #4d81ef | `frontend-next/app/theme.css` |
| Text | locally bundled Inter and MiSans (MiSans replaced Noto Sans SC in 824b0864) | `foundations/fonts.css`, `themes.css` |

`themes.css` remains imported exactly once and last. Repeated phone geometry
was removed from compatibility files instead of covered with another cascade
of `!important`. Historical global landing geometry is now desktop-scoped.
`check-mobile-css.mjs` prevents new phone shell and directory geometry outside
their owners. Existing composer and desktop surface guards remain in force.

The Colors row was re-valued again for the composer reference: the phone
conversation canvas is `#0d0d0d`, the composer is the measured `#303030` with
a `#4f4f4f` hairline, and menus keep their separate `#212121` floating
surface. The *relationship* the row records is unchanged: the composer reads
as an elevated field over the phone canvas, while saturated color stays on
the send disc. Phone geometry otherwise follows the two-row measurements
above.

Home and conversation share one composer DOM node. The empty state shows a
bare dictation control beside the blue disabled send disc; a draft hides the
microphone and enables Send, and streaming switches that disc to Stop. The
plain-text model/effort control stays in the lower row, including while a
reply is generating. Project scope and capability directives are inline
lavender text at the start of the editor rather than separate chips. This
uses browser dictation and does not add a realtime voice API.

Reference account names, history titles, files and installed apps belong only
to test fixtures. Production renders actual service data. Android system font
contours can differ from the bundled face, and browser chrome is outside the
SPA, so those areas cannot carry a webpage pixel guarantee.

Follow-up: the user requested Library's heading/actions align with Plugins.
Both phone directories now start below the shared app bar with 20px top and
16px side padding. The Library heading is in normal flow with its New and
Settings actions, rather than fixed into the app bar. Desktop Library uses
the same centered column, heading inset and compact app bar as Plugins;
its former 15–17px horizontal bias has been retired.

Build before visual checks. Capture the six surfaces at 390×769 and also check
320px width, enlarged text preferences, short viewports, light mode and desktop.
Relevant regression specs are `mobile-reference`, `library-directory`,
`plugin-directory`, `composer-parity`, `voice-input`, `landing-light-visual`
and `theme-system`; run a subset instead of the full Playwright suite.
