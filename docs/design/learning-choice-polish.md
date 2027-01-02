# Learning choices — shared interaction

## Reference observed
[Share Until We Break Up](https://saved.design/works/moguzbulbul-share-until-we-break-up), Oğuz B.
The still shows a restrained dark palette and a rounded option surface. In the
8.6-second video, at 1.66/2.14 seconds the compact control opens into a group;
at 3.00 seconds a lighter rounded highlight moves between choices; at 5.34
seconds the choice resolves into a concise message. Those are visual
observations, not claims about the implementation. The shared neutral surface
and moving highlight are the borrowed principles. The quiz lettering, grading,
input field, explanations and their layout are Socrates' own implementation.
No artwork, copy, branding, or exact layout is imported.

## Component contract
`frontend-next/app/ui/AnswerChoicePanel.tsx` owns only choice-group geometry;
chat's Quiz and ExamSheet retain their existing grading, answer persistence,
and keyboard/accessibility behavior.

| Role | Specification |
| --- | --- |
| Option group | Existing `surface-secondary` token; 20px radius; 6px inset; 2px row gap; max width 30rem, fluid on mobile |
| Row | 48px minimum interactive height; 8px × 12px padding; 16px radius; 16px text, 1.55 line height |
| Single selection | One full-row `surface-tertiary` highlight; 220ms shared fluid easing, 150ms opacity |
| Multiple selection | Individual fills; no sliding highlight that implies exclusivity |
| Feedback | Existing success/danger tokens, 12% tint and letter cue; explanations revealed only after submission |
| Blank/short answer | Existing field, neutral surface, 16px radius and text, minimum 48px, 12px padding; one-line autosizing for blanks, two for short answers |
| Focus | Visible keyboard focus; pointer selection uses surface contrast rather than borders |
| Reduced motion | No selection travel |

Dark and light colors come from the existing semantic theme rather than a new
local palette. No change to the approved composer, glass material, header or
navigation. Exam fill-blanks already have an answer contract; no new chat node
or fake grading is introduced.
