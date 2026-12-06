# Mobile Web: reasoning effort before model selection

This is one composer interaction, not a new theme. The target is the phone home
screen, where the model supports effort. In an existing conversation, on desktop,
or without an effort-capable model, retain the old model-first entry.

## Evidence and design decisions

| Evidence | Concrete decision |
| --- | --- |
| The user's mobile Chrome screenshots 9752/9755, and [OpenAI's thinking-level walkthrough](https://help.openai.com/en/articles/20001354-gpt-6-and-other-models-in-chatgpt) | Open directly to one small slider, with the active value above it. The value and right arrow open the model list. No second panel stacks on top. |
| [OpenAI's frontend design article](https://developers.openai.com/blog/designing-delightful-frontends-with-gpt-5-4) | Start with a real visual reference and one clear task. Reuse the current typography, popover palette and composer layout; no decorative sheet or new theme. |
| [Apple: Sliders](https://developer.apple.com/design/human-interface-guidelines/sliders) and [Designing Fluid Interfaces](https://developer.apple.com/videos/play/wwdc2018/803/) | Use a native discrete range with a real visible and announced value; update during the gesture. Keep the track directional and the control reachable by keyboard. Any motion should stay interruptible. |
| [Linear design team's redesign case study](https://linear.app/now/how-we-redesigned-the-linear-ui) and [Karri Saarinen: Output isn’t design](https://linear.app/now/output-isn-t-design) | Define behavior and constraints before adding style. Compare the same content before and after, validate narrow view, keyboard, capability fallback, and the next action before extending the pattern to other screens. |

Before, tapping the home composer chip opened the model list, and selecting
the effort row then showed the range. Now it takes one tap to get to the range.
The chip shows the actual level; its accessible name also includes the model.
A single Escape dismisses the small popover and returns focus when appropriate.

The screenshots set a visual target, not a lease to reproduce unsupported
features. Socrates retains its own provider capabilities, only offers actual
stops, and doesn't add ChatGPT-only Pro/Extra High behavior. The measured reference is about 248 CSS px wide when scaled to a 390px phone,
with its right edge aligned to the effort chip and roughly 7–8px between
the chip and menu. Match this relationship, not the absolute horizontal
coordinate: Socrates doesn't draw a fake second voice control. Keep a minimum
44px hit area for each of the two controls, even if that leaves the panel
slightly taller than the image. At rest it can overlap the idle input's top
edge, as in the reference. While there is a draft or keyboard, prioritize a
clear editor and clamp the same menu to the visual viewport. No physical
Android keyboard test is implied.

The screenshot does not establish ChatGPT's animation duration or easing.
Our 140ms entrance and 135ms exit use the existing Socrates clock and
a short transform towards the chip. Escape and outside click remove the
interactive menu immediately; the exit paints an inert, click-through layer
only until the transition ends. Disable decorative motion when reduced motion
or forced colors are requested.

The phone composer uses the linked [OpenAI Apps SDK UI icon set](https://github.com/openai/apps-sdk-ui)
via the existing MIT-attributed registry, specifically PlusComposer, Mic and
ChevronDown. The compact panel's forward chevron already uses the same
registry's ChevronRight. Do not trace the screenshots or introduce duplicate
paths; keep the current UI glyph when the SDK has no equivalent action.

## Acceptance

- Compare the same provider and theme at 390px before/after. Check 320px and
  desktop separately. The composer stays in place, with the real mic.
- Enter opens the compact view; arrow keys and End change actual persisted
  effort. Confirm the request body changes through the existing send path.
- The value link opens real model options. Capability exclusions and the
  model-only fallback remain correct. No draft clears on close or adjustment.
- Only the real slider fill uses the existing action color; keyboard focus
  keeps the established neutral treatment.

## Proportion pass

At 390px the old chip shrank to 39px with the Chinese level label. The open
chip in the supplied 920px-wide reference projects to roughly 111px. Reserve
a 112×36px visual pill for this homepage path so labels do not shift nearby
controls. Chinese shows the context with the level when closed, and uses the
control name while the popover is open.

The reference image establishes the chip and first popover, not the dimensions
of ChatGPT's separate model list. For Socrates, the second layer retains the
248px width and the same anchor. It lists models rather than duplicating the
effort and speed settings, shows search only above four available models, and
keeps all entries accessible by scrolling. Model management remains in its
top-right action. The full settings entry under More is preserved; desktop
and active conversations keep their existing picker.
