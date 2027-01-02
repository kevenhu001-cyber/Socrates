# Socrates Android: first-run and native sign-in

## Observed reference
[Nikk Badlani — Loop AI Crew Onboarding](https://saved.design/works/nikkbadlani-loop-ai-crew-onboarding),
cover image and 30.88-second video viewed January 2, 2027. At 1.2 s a large
wordmark sits on a colored opening screen; at 4.6 s the welcome screen combines
an example conversation, a short headline, and two stacked bottom buttons. At
8.9 s the black introduction uses a thin segmented step indicator, short chat
bubbles, and a fixed bottom action. At 12.7 s the screen isolates one capability;
at 16.6 s content is visibly in transition. At 20.5/24.2 s the flow presents
short selectable options and feedback; at 28.4 s there is a separate offer
screen. These observations describe the media, not its implementation.

Borrow: concise staged narrative, one focal element per step, clear progress,
and a stable primary action. Original: the Socrates mark and neutral glass
material, learning-oriented dialogue and actual local exercise preview, native
system theme, skip and direct sign-in. None of the reference's characters, art,
copy, pricing, or exact layout is copied.

## Flow and states
- Fresh signed-out installation: a three-step optional welcome. Direct sign-in
  and skip are available from the first step. Back returns through steps;
  the system splash is unchanged and there is no new splash timer.
- Welcome introduces the brand; dialogue shows a clearly labeled example;
  learning demonstrates a locally interactive question with honest feedback.
  It performs no model request, sends no personal data, and creates no session.
- Finishing or skipping stores a local seen bit. A signed-in launch bypasses
  the guide; returning after sign-in cancellation, sign-out, or process restart
  does not repeat a completed/skipped guide. Pending auth takes priority.
- Login uses the existing native password/email-code/registration/MFA flows,
  provider Custom Tabs and mobile OAuth callback, with existing busy/error
  states and no passkeys, browser WebView or new authentication endpoint.

## Rendering contract
| Element | Exact values |
|---|---|
| Canvas | ChatPage #FFFFFF / #000000; ChatInk #0D0D0D / #FFFFFF |
| Supporting text | ChatMuted #5D5D5D / #BEBEBE |
| Neutral controls | PhoneControl #F3F3F3 / #303030 |
| Primary actions | ink on inverse canvas; 54dp min height, pill; 16sp/24sp medium |
| Body and title | native family, 16sp/24sp regular, 32sp/38sp semibold welcome title; 24sp/28sp auth title; 14sp/20sp secondary text |
| Welcome layout | 24dp side gutters, content max 448dp, safe drawing/system gesture insets; scrollable center and bottom actions |
| Progress | three 3dp bars, 4dp gaps, ink vs PhoneControl |
| Mark | existing mark at 94dp in 148dp / 42dp-radius inner glass; outer 212dp / 54dp-radius glass; no imported images |
| Dialogue | 20dp radius user bubble, 14 × 12dp inset; 10dp assistant mark gap |
| Learning sample | 20dp outer radius, 6dp inset, 2dp gaps, 48dp min choice height, 16dp row radius |
| Sign-in | 40dp brand mark; max form width 420dp; 52dp min fields and provider buttons; 56dp minimum method selector; 19dp original provider icons |
| Compact height | under 430dp available body space: 24sp/28sp title, 14sp/20sp copy, 180dp outer brand art, narrower vertical spacing; 48dp+ controls unchanged |
| Motion | existing native 220ms decelerating entrance, 6–8dp travel, dialogue stagger 100ms; no automatic page advance, reduced-motion obeyed |

Implementation: `FirstRunScreen.kt`, `SocratesApp.kt`, `LoginScreen.kt`.
Guest shell, transcript, composer, session state and API are unchanged.

Verification: run Android build/JVM tests/instrumentation compile, then the
existing opt-in Android runtime lane. `FirstRunUiTest` exercises the real entry
route, local sample, direct sign-in, skip, native login and launch recreation,
and saves actual welcome, dialogue, learning and login screenshots in both
themes. No live credentials or real account creation are used.
