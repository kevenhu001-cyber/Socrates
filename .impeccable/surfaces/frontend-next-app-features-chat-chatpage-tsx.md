---
version: 2
slug: "frontend-next-app-features-chat-chatpage-tsx"
primary_target: "frontend-next/app/features/chat/ChatPage.tsx"
related_targets: ["frontend-next/app/features/settings/SettingsPage.tsx","frontend-next/app/features/chat/Transcript.tsx"]
---

## Direction contract
THESIS: Socrates opens as a quiet question surface where the interface recedes until the learner asks. It refuses the AI-dashboard rut, recommendation feeds, hero artwork, and decorative chrome; conversation, memory, and interactive results carry the product.

OWN-WORLD: HeroUI v3 is the visual system, not just the toolkit. The dark canvas is HeroUI's near-black background role (light remains a user-selectable reading scheme), chrome is quiet neutral, and the system font stack carries first-class CJK fallback. Color is spent deliberately: HeroUI's native blue accent marks primary action (New chat, send, key confirmations), links, and focus; selection in navigation and lists is neutral; segmented choices use the native toggle group with its accent-soft selected segment. Controls are HeroUI's own — a primary action is a primary Button with native hover, pressed and focus states, not a hand-rolled reproduction of one.

STORY: A learner lands on a calm time-aware greeting and can ask immediately. Prior conversations and learning surfaces stay one quiet sidebar away, incognito remains a single top-level control, and no suggested-prompt buttons compete with the blank page. Answers read as prose first; tools, figures, and exercises appear inline only when they help the learner act.

FIRST VIEWPORT: On desktop a narrow quiet sidebar sits at the left of an otherwise empty canvas; centered at optical mid-height are a two-line 24px greeting and a 48rem single-row composer. On phones circular navigation and incognito controls rest at the top corners, the same greeting sits optically centered, and a bottom composer sits above the safe edge with narrow side gutters. The phone composer is intentionally two rows (revised 2026-12-25 per owner): an input row, plus a quiet control row carrying attachment on the left and model access with dictation on the right at low weight; send appears only once a draft exists, and a non-default model/effort choice must read clearly. There are no recommendation buttons in the default empty state.

FORM: seed: none (pinned) — “把前端做成如图的样子，背景要用黑色，干净好看。默认不要有任何推荐按钮”. The supplied mobile conversational reference pins the dark ground, sparse top chrome, central two-line invitation, bottom composer, and zero default suggestions; Socrates keeps its own learning scope, brand, bilingual copy, and product-specific surfaces. Visual implementation follows HeroUI's design decisions (updated 2026-12-27 per owner): native tokens, native control styling, custom treatment only where a workflow has a specific need.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
