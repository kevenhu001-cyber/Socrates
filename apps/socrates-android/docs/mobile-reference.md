# Native mobile visual reference

> Historical evidence for one completed native pass, not a binding current design contract. The current cross-product visual authority is `docs/design/README.md`; the repository `DESIGN.md` is the Web implementation contract. Android should use these notes only as background and should prefer platform-native accessibility, motion, and component behavior.

This pass followed the supplied light/dark home, effort control, and account-entry
references. The screenshot pixels are visual anchors, not claims about ChatGPT's
private design tokens or source. Android uses native window insets, accessibility,
system fonts and Jetpack Compose. Keep the Socrates brand and actual available
features.

| Surface | Native direction |
| --- | --- |
| Home | Quiet canvas, one centered prompt, a centered Chat / Work switch, and a fixed two-row composer that lifts above the IME. |
| Ongoing chat | Circular drawer control, shared voice / overflow pill, soft blue user bubble on the light canvas, quiet reasoning disclosure, and code/preview controls on diagram cards. The idle composer is a single line; the same editor expands while focused or when tools need more room. |
| Drawer and settings | Text-led history with a fixed two-pill dock; settings use rounded grouped rows, a compact header, and a persistent search field that clears independently from navigation. Preserve working Socrates destinations and never reproduce private sample data. |
| Composer | Visible controls use the small visual scale; their touch targets do not shrink. Speaking/dictation must never send a chat message implicitly. The blue voice entry is not a claim of a real-time voice call. |
| Effort | Put the popover next to the responsible control. Use the existing effort values sent to the backend, and show the selected value while changing it. |
| Sign-in | A narrow action rail, concise intro, outlined options, neutral separators and one primary CTA. Keep only working methods; preserve validation, credentials, and browser handoff. |
| Work and Library | Group actual destinations. Preserve an unfinished draft before replacing its conversation. Download the original file with Android's document picker. |
| Launcher and splash | Scale the original mark inside the adaptive mask. A black-on-white or white-on-black two-piece vector settles in 260 ms, then the system splash fades in 150 ms. Do not replay the mark, wait on network or hold a ready screen after motion. |
| Motion | Anchor movement to its trigger, follow the drag instead of jumping to the destination, and respect the Android animation-duration setting. Static screenshots are not timing measurements. |

Public references: [OpenAI plugin UI guidelines](https://developers.openai.com/plugins/concepts/ui-guidelines),
[ChatGPT mobile experience](https://help.openai.com/en/articles/20001723-using-the-new-experience-in-the-chatgpt-mobile-app),
and [Android edge-to-edge guidance](https://developer.android.com/design/ui/mobile/guides/layout-and-content/edge-to-edge).

## Review on a phone

Use portrait in light and dark themes, then a narrow viewport and enlarged text.
Open Work and return to the same draft; open the effort picker with the IME
visible; drag and cancel the drawer; navigate sign-in and back out without
leaving the browser active. Repeat with Android's animator scale set to off.
For Library, try opening an image and downloading a known PDF to an explicit
destination. Record screenshots against the same viewport and scale before
claiming pixel parity; a successful build is not visual or interaction proof.
