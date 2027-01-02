# Native Android sign-in parity

The authoritative layout reference is the current Socrates Web sign-in source
(`frontend-next/app/features/auth/AuthPage.tsx`, `auth.module.css`). The live
route timed out during research; no production screenshot is claimed. Its
mobile composition hides the desktop scene, starts with a small header brand,
places GitHub/Google before credentials, and offers email code as a distinct
mode with a separate send action. The native design follows that information
order without copying desktop decoration or adding an introductory flow.

Design reading:
- [Apple HIG — Managing accounts](https://developer.apple.com/design/human-interface-guidelines/managing-accounts):
  short, purposeful account access.
- [Apple HIG — Design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles):
  stable control placement, clarity, input accessibility.
- [Google sign-in branding](https://developers.google.com/identity/branding-guidelines):
  use the recognized multicolor mark with a clear labeled button and comparable provider prominence.

## Layout and states

A single flat, scrollable column; white/true-black chat canvas; 56dp header
with back, 26dp actual Socrates mark and 20sp wordmark. No decorative hero,
container card, onboarding, extra splash, or new login mechanism.

- Password: compact 26sp (otherwise 30sp) heading, provider-first 48dp
  gray tonal buttons (8dp gap, 20dp marks), divider, 14dp-radius neutral
  email/password fields, 50dp inverted primary action, two text links.
- Email code: independent mode with email plus 8-character code, separate
  48dp send button, disabled verify until valid code/email. Inline send on
  sufficient width; stack on narrow or large type. Reuse the real send/verify
  callbacks. Existing register and MFA screens retain their existing fields
  and calls; no native passkey/reset flow is claimed.
- Field/interaction: 16sp body and input, 12sp label, 48dp min control
  height, 24dp content inset, max column 420dp. Existing semantic dark/light
  tones, no resting field border; keyboard focus/error keep clear border.
  Password visibility keeps 48dp hit area. Short viewports and onscreen
  keyboard scroll; no forced footer that hides fields.
- Providers: reuse the current web Google vector and existing Android
  GitHub vector. No new dependency or auto OAuth launch, no changed backend
  or startup path. Auth errors and busy state are retained; sensitive values
  remain non-saveable across process death.

Validation: existing auth callbacks, credential flow, UI geometry, and
actual guest-route tests, including captured light/dark password and code
screens. No production account or network login used.
