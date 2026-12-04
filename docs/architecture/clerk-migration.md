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
- The production Vercel frontend domain is `https://socrates.topodrive.top`.
  The checked-in Vercel rewrites forward only `/api/*` (including `/api/v2/*`)
  to the existing Express/nginx origin `https://app.topodrive.top`. Keep the
  old site in place. Before activation, verify the upstream is reachable and
  has the new Clerk session endpoint deployed, and verify same-origin cookie,
  CSRF, authenticated API and SSE behavior through Vercel. Cookies with
  `Domain=.topodrive.top` cannot work on the default `*.vercel.app` hostname.
- For the production pilot, set Express `CLERK_ISSUER=https://clerk.socrates.topodrive.top`,
  `CLERK_ALLOWED_ORIGINS=https://socrates.topodrive.top` and add
  `socrates.topodrive.top` to the existing `CORS_ALLOWED_HOSTS` list (do not
  replace other authorized hosts). Provision the secret on the Express host,
  not in Vite. Set the frontend publishable key only after the Clerk DNS/TLS
  checks, server migration and backend smoke checks pass. Configure Google and
  GitHub's production OAuth credentials separately; development shared
  credentials do not work in production.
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

The business API is a long-lived Express process; its database listener uses
PostgreSQL LISTEN/NOTIFY. Use the Supabase **direct connection** (IPv6-capable
host) or **session pooler** (port 5432, IPv4-compatible), never transaction pooling
(port 6543). Obtain the connection string and CA certificate from the project
Connect panel; use TLS verification (`sslmode=verify-full` with the supplied
root certificate). Set `DATABASE_URL` and a persistent `SESSION_SECRET` in the
backend's secret environment, not in Vite or Git. Configure Clerk's secret key
on the same backend, and use the issuer and origin above. The Vercel project's
production publishable key is safe in the frontend; a manual build must wait
until the API and production identity flow are ready.

Rollout requires a separately identified backend host/instance, persistent
upload storage, and an explicit routing choice for the cloud API. For a new
empty cloud database, prefer a separate Express process and upstream hostname
rather than reusing the existing legacy API and its shared cookies. Keep the
existing backend URL in the staged rewrite only as a provisional upstream;
do not deploy it against a different data store until cookie isolation and an
end-to-end routing check are in place. Never reset either database as part of
this rollout.
