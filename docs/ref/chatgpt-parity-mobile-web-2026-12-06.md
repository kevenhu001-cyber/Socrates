# ChatGPT parity: December 2026 acceptance references

Use matched captures, not a generic "ChatGPT-inspired" design. Treat mobile web, desktop web,
and native Android as separate surfaces. Match the same viewport, locale, theme, content, and
interaction state before comparing. Crop browser and OS chrome. Keep Socrates wordmarks, working
features, and actual sources. An absent ChatGPT-only feature is an explicit difference, not a dead
button.

| Surface | Reference / measurements | Acceptance |
| --- | --- | --- |
| Mobile Web home | Supplied Android Chrome capture. Composer 16 px from each edge; about 86 px tall at 390 px wide. | Two-row composer; compare blank, typed, chip active, sending, and keyboard open. Don't copy app navigation or substitute a fake voice button. |
| Mobile Web add menu | Supplied dark Android Chrome plus-menu capture. Opaque #212121 with a one-column row rhythm of about 39–40 px. Bounds: 16 px side insets; 4 px gap above composer. | Source order: photos, files, library, image creation, web search, project chat, deep research, camera. Inline descriptions where present. Keep extras in More, actions keyboard reachable, and the surface inside the visual viewport with the keyboard open. Don't invent reference-only actions. |
| Mobile Web model + effort | Supplied Android Chrome chooser captures. | Compare chooser and reasoning independently in open, selected, and keyboard states. Preserve provider names and marks. |
| Android rail and settings | Supplied native captures of rail, settings, general. No same-state Android run yet. | Match native navigation and grouped settings against a running APK, not a narrow Chrome screenshot. |
| Conversation activity | Supplied native running/search-complete examples. Re-observe Web states separately. | Running, complete, failed, sources open, and summary open/closed belong to the turn. Verify no separate panel. Track the clicked row and reading anchor while opening/closing and loading older history; CSS timing alone does not establish parity. |
| Desktop Web | September logged-out baseline in [chatgpt-parity.md](chatgpt-parity.md). Current signed-in settings states not matched. | Record current same-state captures for sidebar, composer, chooser, dialogs, settings, attachments, and long transcripts before marking them matched. |

For each surface record which states were compared, what visibly differs, and what cannot be tested
on that platform. At minimum cover 320 and 390 px web widths, a desktop viewport, light/dark themes,
and normal/reduced motion. Compare static geometry separately from focus order, taps, scroll
anchoring and transition time. Keep pixel diffs as review evidence, not a substitute for interaction tests.

### Dark phone reference swatches

- Landing canvas `#0e0e0e`; composer and add menu `#212121`; interacted row approximately
  `#373737`. Don't apply the landing canvas override to desktop or alternate themes.
- In the supplied screenshot, web search is cyan, deep research is blue, and image creation is
  pale blue and yellow. Keep ordinary attachment glyphs and action labels neutral. Match the
  colors' roles and retain tested higher-contrast light-theme tones; the screenshot does not
  establish exact light-theme colors. In forced colors the glyphs use system colors.
