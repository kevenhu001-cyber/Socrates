# Socrates product quality playbook

Use ChatGPT as the interaction reference for chat, not as a requirement to copy account offers,
labels or platform chrome. Keep useful Socrates differences, including tutoring, provider setup,
scheduled work, and its existing project and library workflows.

## What to borrow, and where to stop

| Reference | What Socrates should adopt | What to avoid |
| --- | --- | --- |
| [ChatGPT: finding chats, projects and files](https://help.openai.com/en/articles/10056348-finding-your-chats-projects-and-files-in-chatgpt) | Put recent work near the top and keep global search accessible when the sidebar is closed. Design distinct states for no history, no results and unavailable search. | Don't claim content or archived-chat search until the server query and visibility boundaries have been tested. |
| [Apple: search fields](https://developer.apple.com/design/human-interface-guidelines/search-fields) and [color](https://developer.apple.com/design/human-interface-guidelines/color) | Group related settings and search by the user's vocabulary; give tools recognizable accents, while keeping controls and status legible without color. | Don't transplant iOS system navigation into the mobile browser or make every row a card. |
| [Linear: search](https://linear.app/docs/search) and [menu interaction](https://linear.app/now/invisible-details) | Use one keyboard-reachable way to find commands; if a phone shortcut moves under More, the direct route and command palette should still lead to the same destination. | Don't duplicate similar search experiences without clearly naming their scope. |
| [Notion: how offline works](https://www.notion.com/blog/how-we-made-notion-available-offline) | Treat unsent edits as valuable. Preserve draft text and reply context across retry and show which state is local vs synced. | Don't imply complete offline support just because a local draft is retained. |

## Acceptance checklist

1. **Reading.** At 320/390px and desktop, compare the same prose with headings, ordered lists,
   quotes, wide tables, formulae, inline citations, code and tool activity. Wide blocks scroll
   internally instead of widening the page. Test streaming, settled and restored copies of the
   same turn. Opening a detail should not drag the clicked row out of view; while the user reads
   older text, automatic following must give way to them.
2. **Navigation and preferences.** Mobile drawer keeps high-frequency destinations first. Check
   all moved routes through More, active state, keyboard dismissal/focus return, initial search
   results, and direct reload. Settings have one editing surface per preference, searchable
   with synonyms, and controls whose state survives navigation. Group layout uses one outer
   surface, lightweight dividers and stable tap targets.
3. **Resilience.** Exercise a failed lazy chunk, a failed provider call, a slow/aborted stream,
   and a failed settings save. Distinguish retrying a read from sending a second user request;
   preserve drafts and completed output and never label an unconfirmed save as synced. Validate
   permissions/device/service failures separately for mobile voice.
4. **Release evidence.** Production build, lint, relevant Chromium flows, and before/after
   screenshots from matched states. Repeat representative flows in dark/light and with reduced
   motion. Recheck keyboard/long history on a real default Android WebView and report separately;
   Chromium phone emulation is not an Android release test.

Priority after the visual pass: reading anchor under disclosure and streaming, recoverable
send/settings failures, then consolidate divergent visual implementations. Keep changes narrow
enough to compare and roll back. These are acceptance targets, not claims the current release passes.

## Extension entry points

Keep the primary composer menu about material and discovery: files, library and projects where
supported, image creation, web search, and deep research. Under More, use **Study** (study outline
and exam), **Create & analyze** (writing, data and sites), and **Extensions** (skills and connected
apps). The outline mode works from the student's current conversation or attached material and
doesn't send or replace the draft when selected. Test one run with material supplied and another
without it; the latter should ask for the missing topic.

Do not advertise the same native file-picker action twice: mobile WeChat files goes through Files.
Remove Explore from the default menu alongside Deep Research, but keep its existing workflow and
stored references valid. Keep error, interrupted and approval states readable in the answer while
the current tool leads with one activity indicator and retains real source favicons.
