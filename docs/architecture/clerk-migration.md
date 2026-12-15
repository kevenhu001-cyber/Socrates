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
- The cloud frontend uses `https://socrates.topodrive.top`. Its same-origin API is
  served by the Vercel Node Function (`api/handler.js`), **not** the legacy
  `app.topodrive.top` server. The server-deployed edition retains its existing
  Express entry point, database and optional Clerk configuration.
- For the cloud API, set `CLERK_ISSUER=https://clerk.socrates.topodrive.top`,
  `CLERK_ALLOWED_ORIGINS=https://socrates.topodrive.top` and
  `CORS_ALLOWED_HOSTS=socrates.topodrive.top`. The cloud edition uses secure
  host-only prefixed session and CSRF cookies, separate from legacy shared-domain
  cookies. Google and GitHub production OAuth credentials still need configuring.
- Production deployment remains **manual** (the existing Vercel Git deployment
  disable flags remain unchanged). Do not enable a development Clerk key on a
  public production domain. Roll back by removing the client publishable key and
  setting `CLERK_AUTH_ENABLED=false`; leave the identity column intact.

## Supabase cloud database

The separate Socrates Supabase project (Singapore) is an empty cloud application
database, not a copy of the legacy production database. Do not repoint the old
`app.topodrive.top` service at it without an explicit data-migration plan.

A fresh-project bootstrap can be reproduced from this commit's actual Drizzle
journal:

```sh
node server/scripts/generate-supabase-bootstrap.mjs > /tmp/socrates-bootstrap.sql
```

Apply the generated SQL as one transaction using the Supabase SQL editor or
migration API, as the database owner, **only on a completely empty application
database**. It creates the same schema and migration hashes/timestamps as the
Drizzle migrator. It refuses if application tables already exist. The cloud
database is initialized through migration 0049; do not run the bootstrap again.
All 55 public application tables have RLS enabled and no browser/API roles have
table or sequence access. No browser policies are intentional: the trusted
Express service, not Supabase Data API, performs authorization. Future migrations
must maintain this access policy (default grants are revoked).

## Two supported deployment entrypoints

### Standalone server (unchanged)

Use the existing `deploy.sh`, or the existing server Docker image and persistent
services. This edition retains its existing database, storage, long-lived workers,
LISTEN/NOTIFY, scheduler, Python execution and legacy authentication defaults.
Clerk is opt-in when the operator supplies that installation's matching instance
keys. Do not apply the cloud bootstrap to a populated standalone database.

### Vercel + Supabase + Clerk

Use the repository root as the Vercel project root. The root `vercel.json` installs
both packages, builds the Express application and the `frontend-next` SPA, deploys
`frontend-next/build/client` as static assets, and rewrites `/api/*` to one Node Function in
Singapore. The standalone entrypoint is never invoked by the Function. No
background daemons or migrations run on cold starts; a bounded database pool is
reused while a Function instance lives. Chat SSE uses persisted turn events and
polling. The cloud build uses the supported TypeScript WASM fallback when the
Rust artifact is missing.

In Vercel's **Production** environment only, set these secrets:
- `DATABASE_URL`: obtain the exact session pooler connection string (port 5432)
  from Supabase's Connect panel. Append `?sslmode=verify-full&sslrootcert=ops/certs/supabase-prod-ca-2021.crt`
  (use `&` instead of `?` if the URL already has query parameters). The public
  Supabase Root 2021 CA is bundled in the Vercel Function for verified TLS. Direct IPv6 connections need IPv6-capable runtime networking.
  Do not copy a transaction-pooler URL or use client-side `VITE_` database credentials.
  The cloud project is already initialized; do not run the bootstrap again.
- `CLERK_SECRET_KEY`: production key from the Socrates Clerk dashboard.
- `SESSION_SECRET`: persistent cryptographically random encryption key.

Set Vercel Node.js 24 and `NODE_OPTIONS=--experimental-require-module` so the
server can load jsdom's ESM-only transitive dependencies. The standalone runtime
continues to use its existing settings.

Other settings: `SOCRATES_RUNTIME=vercel`, `VITE_SOCRATES_RUNTIME=vercel`,
`APP_URL=https://socrates.topodrive.top`, and the previously described Clerk
issuer/origins/production publishable key. Never set these cloud flags in the
legacy server configuration.

**Initial cloud compatibility profile:** auth, database-backed user settings,
chat and history use the shared API; persistent uploads, detached research,
scheduled jobs and local code/agent tools are explicitly unavailable until an
object-storage and durable worker adapter is implemented. The API refuses those
requests rather than writing unrecoverable data to the ephemeral filesystem.
They remain available on the standalone deployment. Vercel Functions cap
execution duration and request size; never assume an indefinite stream.

Run a manual Vercel deployment only after secret configuration, CI, and merge
review. Verify `/api/v2/health` reports a connected database, `/api/v2/auth/csrf-token`
sets a secure host-only cloud cookie, unsigned `/api/v2/auth/me` returns 401, and
a real Clerk sign-in, user creation, conversation and SSE round-trip work.
