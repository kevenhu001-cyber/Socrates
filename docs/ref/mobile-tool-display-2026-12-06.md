# Mobile chat display reference · 2026-12-06

This pass compares seven user-provided ChatGPT screenshots. They show two different surfaces: Chrome mobile web for home, reasoning effort and the action menu; the mobile app for execution inside a conversation. The browser bar and native bottom navigation are not part of the Socrates web layout. These are observations from screenshots, not ChatGPT's internal design tokens or animation timings.

| Reference | What to carry into Socrates |
| --- | --- |
| 9752: home | Keep the greeting, ample space and two-row composer. A contextual prompt can sit above the input without adding a grid of cards. Do not copy another account's suggestion or imply a voice mode we don't provide. |
| 9755: reasoning | Show the selected effort in a short anchored control. A slider changes effort; a separate action leads to model selection. Keep capability filtering, accessible range names, keyboard access and draft/keyboard position. This is separate from the tool display patch. |
| 9756: plus menu | One scrollable list with the icons in one column and subdued descriptions beside useful items. Core inputs and tools first. Keep specialty workflows under More rather than copying options Socrates doesn't offer. |
| 9615: search underway | A short status in the reading column; site favicons and compact domain links only once actual results are known. Avoid a second heading or surrounding card. |
| 9616, 9617: following steps | Previous searching settles into one line; unrelated operations stay compact and only actionable rows get an expansion affordance. The reference reveals technical parameters in one disclosure; Socrates deliberately doesn't. |
| 9622: prose interleaved with work | Put public progress at the sentence-safe boundary that introduced it. The answer should remain the strongest element. Background logs, directives and private reasoning don't belong in the transcript. |

## State rules for the mobile-web source preview

1. While the tool is searching with no public sources, show one status and no placeholder domains or source count.
2. On a real result, the latest search can show its favicon links directly under the row. The current backend returns the URLs with the result, not during its initial searching event, so the UI does not guess sites or keep displaying “searching” after completion.
3. When the stream continues with prose or a newer operation, close the preview unless the user opened it or focused a source. A closed preview isn't keyboard-focusable. Keep the whole activity folded in the same answer on completion; citations and rendered outputs still belong to the answer.
4. Use the existing disclosure motion and reduced-motion policy. Keep neutral keyboard focus, colored source logos, the current composer, and desktop behavior.

The reference sources separate importance from decoration: [Apple Human Interface Guidelines: Disclosure controls](https://developer.apple.com/design/human-interface-guidelines/disclosure-controls) puts detail near its control and reveals it when useful; [Apple: Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback) recommends integrating status where work occurs; [Apple: Motion](https://developer.apple.com/design/human-interface-guidelines/motion) favors short, purposeful feedback without relying on motion to convey meaning. [ChatGPT Search](https://help.openai.com/en/articles/9237897-searching-the-web-with-chatgpt) and [Perplexity Search](https://www.perplexity.ai/en-GB/hub/products/search) both make evidence directly checkable. Adopt that verification flow, not a second pane or a copy of their brand chrome.
