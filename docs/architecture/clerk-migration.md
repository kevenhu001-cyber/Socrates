# Clerk browser-auth migration (staged)

Socrates keeps its existing Express API, PostgreSQL user UUIDs and all user-owned
records. Clerk is the optional identity issuer, not the application database or AI
backend. Do not enable the new flow on production before migration verification.

## Configuration and rollout

- Frontend: `VITE_CLERK_PUBLISHABLE_KEY` for the intended Clerk instance; an empty
  value keeps the existing UI and auth flow. Embedded native clients retain legacy auth.
- Express: `CLERK_AUTH_ENABLED=true`, `CLERK_SECRET_KEY`, `CLERK_ISSUER`
  (exact JWT issuer URL), and comma-separated `CLERK_ALLOWED_ORIGINS` (exact frontend
  origins). Never put secret keys in a Vite variable or repository.
- Apply migration 0049 before enabling the backend. The unique nullable Clerk identity
  preserves the existing user UUID; no records are deleted.
- Run a development smoke test with test users. Verify sign-in, registration, email
  verification, MFA, recovery, logout, the existing `/api/auth/me`, and a protected
  conversation API. Test a duplicate email and a bad token (must reject).
- Existing verified non-guest users: run `npx tsx scripts/migrate-clerk-users.ts`
  from the server directory for counts only. Only after confirming the intended
  production instance and reviewing the dry run, manually pass
  `--execute --confirm-import`. Bcrypt-compatible password hashes and the original
  UUID (Clerk externalId) are imported; incompatible/OAuth-only accounts require
  separate review. Never automatically attach an old account by email alone.
- The bridge validates JWT signature, issuer, origin/authorized party, and the
  active Clerk session, and checks the verified primary email. It issues a
  one-hour Socrates browser session for the already existing API contract.
  Explicit logout signs out both sessions. This pilot has a bounded revocation
  lag; before retiring legacy auth, implement and verify Clerk session/deletion
  webhooks or direct session JWT validation on every protected request.
- The static Vercel frontend currently has no working `/api/*` endpoint. Configure
  an explicitly verified same-origin upstream/host and cookie policy before
  enabling Clerk on that deployment; serving frontend files alone does not
  make application authentication or chat functional. Set the Clerk production
  domain and OAuth callbacks only after domain ownership is confirmed.
- Production deployment remains **manual** (the existing Vercel Git deployment
  disable flags remain unchanged). Do not enable a development Clerk key on a
  public production domain. Roll back by removing the client publishable key and
  setting `CLERK_AUTH_ENABLED=false`; leave the identity column intact.
