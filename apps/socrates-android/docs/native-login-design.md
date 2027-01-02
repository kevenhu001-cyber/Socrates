# Native Android sign-in: Claude-inspired email entry

The owner selected progressive login and subsequently specified Claude as the
primary visual reference. Actual public pages inspected on 2027-01-02:
[Linear](https://linear.app/login) (18px/500 title, 13px/500 actions, 288px
column, 44px rounded actions) and [Claude](https://claude.ai/login) (in a
1363×936px browser: 390px column, 40px controls, 10px radius, 15px/435 action
text, 12px provider gap, gray tonal backgrounds, Google/Apple above a separate
email entry and primary action). Claude's large marketing serif heading,
artwork, commercial plans and web navigation are not needed for mobile sign-in.
No proprietary artwork, logo, or font is reused.

## Layout and states

A single centered, scrollable native column with max width 320dp and at least
24dp screen margins. Use Socrates' existing white/black canvas, small original
brand mark (38dp; omitted when the keyboard constrains the available height), 20sp/500 heading, 14sp
action and input text, 12sp labels. The compact optical action face is 40dp,
10dp radius, with full 48dp minimum clickable region and spacing. Keep
native accessibility font scaling; fields remain 48dp high, with keyboard
focus visible and 48dp password visibility control.

- Entry: actual Google and GitHub brand marks, two neutral actions, subtle
  separator, one email field and inverted continue action. Password and code
  are not displayed until the user continues with a valid email. Registration
  is available from the entry. The continue step does not send credentials.
- Password: existing native password endpoint with editable carried email
  and a link to email-code sign-in. Code: separate send and verify callbacks,
  stacked controls for narrow screens. Registration and MFA retain their
  original operations and input validation.
- Back returns to entry without discarding the typed email; password, email
  code and recovery-code values remain non-saveable and reset on stage change.
  Closing entry returns to the unchanged chat draft; browser-based OAuth is
  launched only on a real provider tap. No new provider or auth protocol.
- Respect system insets and scroll with IME and large type. Use tonal fills
  without decorative borders or excessive shadows. No change to onboarding,
  splash, app shell, or shared business logic.

Validation targets: offline native callbacks, actual guest-entry light and
dark screenshots, opening an actual IME and reaching continue, returning to
entry with retained email, 200% font scaling, and measured nonoverlapping
touch targets. No real production account or network authentication is used.
