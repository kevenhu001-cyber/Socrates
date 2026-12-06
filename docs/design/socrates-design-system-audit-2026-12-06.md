# Socrates: work from the reference, not a reskin

The owner preferred the appearance before the graphite-and-gold experiment. The
experiment's palette, empty states and scheduled template layouts are withdrawn.
The reference-pinned mobile Library upload tile, scheduled cards, neutral
navigation and existing settings appearance remain. Localized profile text and
accessible names for icon-only creation actions are independent improvements and
remain too.

## Match like for like

| Product evidence | What transfers to Socrates | What does not transfer |
| --- | --- | --- |
| [OpenAI's Library walkthrough](https://help.openai.com/en/articles/20001052-using-library-to-manage-files-in-chatgpt), populated Suggested and All views and the open Filters screenshot | Keep search and browsing in the page, pin the small filter menu to its icon, and make the active selection visible. Direct upload and New remain identifiable. | The populated desktop pictures do not establish an empty phone layout. Do not strip the approved first-use tile, add unsupported source filters or copy the whole account shell. |
| [Apple Files on iPhone](https://support.apple.com/en-ie/guide/iphone/iphc61044c11/ios), Icons/List choices in the folder's More menu | View and sort choices belong beside the collection being changed. They don't replace the collection or become global preferences. | Do not turn a web popover into an iOS system sheet or copy the native tab bar. |
| [Apple HIG: Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables) and [iPhone Settings](https://support.apple.com/guide/iphone/find-settings-iph079e1fe9d/ios) | Use groups for related settings and a check for a selected option. Show the selected value without relying on color alone. | A settings hierarchy isn't a template directory. It is not a rule that all pages must use the same grouped list. |
| User's supplied ChatGPT phone screenshots: 9752, 9755, 9756; 9615, 9616, 9617, 9622 | Use the web screenshots for the home, composer and plus menu. Use the native execution sequence as a reference for what information appears inline and when it folds. See [mobile tool display](../ref/mobile-tool-display-2026-12-06.md). | Do not transfer the native bottom bar, raw connector arguments or unsupported controls to Socrates Web. |

## First small change

Library's file-type menu uses the shared anchored menu with an explicit visible
heading, radio semantics, a trailing check on the selected option, an opaque
surface and a viewport-bounded scroll region. Preserve the page layout, button
position and original list/grid controls. Arrow keys and selection should work
before and after reopening; Escape returns focus. Keep the entire menu reachable
at 320 px width and when touch targets use the 44px rung.

For subsequent screens, compare the same task and interaction state on the same
platform. Prioritize title position, prose column, action grouping, open/closed
behavior and keyboard placement over swapping colors or calling a new shape a
design system. Take a before/after capture before extending a change to other
surfaces.
