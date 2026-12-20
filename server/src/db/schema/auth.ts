import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  integer,
  bigint,
  jsonb,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';

/* ──────────────────────────────────────────────
   Users
   ────────────────────────────────────────────── */
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull().unique(),
    clerkUserId: text('clerk_user_id').unique(),
    displayName: text('display_name'),
    passwordHash: text('password_hash').notNull(),
    /* ADR 0029 — OAuth-created accounts carry a random unusable hash;
     * this flag is the honest "user can sign in with a password"
     * signal for identifier-first method discovery. Set false at OAuth
     * signup, flipped true by register/reset/set-password. */
    hasPassword: boolean('has_password').notNull().default(true),
    tier: text('tier').notNull().default('diophantus'), // diophantus | riemann | descartes | euclid
    plan: text('plan'),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    isGuest: boolean('is_guest').notNull().default(false),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    customInstructions: text('custom_instructions'),
    defaultModel: text('default_model'),
    preferences: jsonb('preferences').default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('users_email_idx').on(table.email)],
);

/* ──────────────────────────────────────────────
   Auth sessions (sid cookie → user mapping)

   Credential rows for every auth mechanism share this table. `token`
   stores SHA-256(raw credential) for all long-lived credentials
   (browser sid/refresh, ma./mr. mobile pairs, mw./mo. one-time
   capabilities); legacy rows written before ADR 0029 still hold the
   plaintext token and are matched by the dual-read fallback. The
   `nh.` native-handoff rows are the sole plaintext exception: the
   exchange endpoint reconstructs the full token in SQL to consume it
   atomically, and the 5-minute single-use value is not worth a
   composite-column redesign.

   `kind` discriminates the credential grammar:
     browser          — legacy 30-day sid rows (pre-ADR-0029)
     browser_access   — short-lived sid (7d) under a refresh family
     browser_refresh  — rotating rt.* refresh credential (90d absolute)
     mobile_access    — ma.* 15-minute bearer
     mobile_refresh   — mr.* 30-day rotating refresh
     handoff          — nh.* 5-minute native browser hand-off code
     web_session      — mw.* 5-minute mobile WebView capability
     oauth_exchange   — mo.* 5-minute mobile OAuth exchange token
   `family_id` groups the browser_access/browser_refresh rows minted
   by one login so refresh reuse can revoke the whole family and the
   session list can render one entry per login. `pair_id` carries the
   ma./mr. pair identifier so family operations no longer rely on a
   LIKE prefix over the token column (impossible once tokens are
   hashed). `consumed_at` marks a rotated refresh token for reuse
   detection; `last_seen_at` is throttled-updated for the session
   management UI. `id` is the public handle for DELETE /auth/sessions/:id.
   ────────────────────────────────────────────── */
export const authSessions = pgTable(
  'auth_sessions',
  {
    token: text('token').primaryKey(), // sha256 hex (new) or legacy raw credential
    id: uuid('id').notNull().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull().default('browser'),
    pairId: text('pair_id'),
    familyId: uuid('family_id'),
    userAgent: text('user_agent'),
    ip: text('ip'),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex('auth_sessions_id_idx').on(table.id),
    index('auth_sessions_user_id_idx').on(table.userId),
    index('auth_sessions_expires_at_idx').on(table.expiresAt),
    index('auth_sessions_family_id_idx').on(table.familyId),
    index('auth_sessions_pair_id_idx').on(table.pairId),
    index('auth_sessions_kind_idx').on(table.kind),
  ],
);

/* ──────────────────────────────────────────────
   User identities — provider accounts linked to a user (ADR 0029).

   One row per (provider, provider_uid). Password and email-code are
   first-party credentials and stay on users.passwordHash /
   verification_tokens — they are not identities. OAuth providers
   (github, google) and legacy clerk links live here so account
   linking never again depends on matching emails.
   ────────────────────────────────────────────── */
export const userIdentities = pgTable(
  'user_identities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(), // github | google | clerk | ...
    providerUid: text('provider_uid').notNull(), // stable id from the provider (github id, google sub, clerk user id)
    email: text('email'), // provider-reported email at link time (normalized)
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('user_identities_provider_uid_idx').on(table.provider, table.providerUid),
    index('user_identities_user_id_idx').on(table.userId),
  ],
);

/* ──────────────────────────────────────────────
   WebAuthn credentials — passkeys (ADR 0029 Phase 3).

   credentialId is the base64url credential id the browser returns;
   publicKey is the COSE-encoded key (base64url). signCount implements
   the clone-detection counter from the WebAuthn spec.
   ────────────────────────────────────────────── */
export const webauthnCredentials = pgTable(
  'webauthn_credentials',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    credentialId: text('credential_id').notNull().unique(),
    publicKey: text('public_key').notNull(),
    signCount: integer('sign_count').notNull().default(0),
    transports: jsonb('transports').$type<string[]>().notNull(),
    /* 'singleDevice' | 'multiDevice' and backup state from the
     * authenticator — needed to reason about sync/cloned credentials. */
    deviceType: text('device_type'),
    backedUp: boolean('backed_up'),
    deviceName: text('device_name'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  },
  (table) => [index('webauthn_credentials_user_id_idx').on(table.userId)],
);

/* ──────────────────────────────────────────────
   TOTP MFA — one row per user who enrolled (ADR 0029 Phase 3).

   secretCiphertext is AES-256-GCM via lib/crypto encryptionKey() —
   the same at-rest protection as provider API keys. lastUsedStep is
   the last accepted 30-second time-step; a code at or below it is a
   replay and rejected. recoveryCodeHashes holds SHA-256 hashes of
   the ten one-time recovery codes (plaintext is shown once at
   enrollment and never stored).
   ────────────────────────────────────────────── */
export const userTotp = pgTable('user_totp', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  secretCiphertext: text('secret_ciphertext').notNull(),
  enabledAt: timestamp('enabled_at', { withTimezone: true }),
  lastUsedStep: bigint('last_used_step', { mode: 'number' }),
  recoveryCodeHashes: jsonb('recovery_code_hashes').$type<string[]>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/* ──────────────────────────────────────────────
   Pending registrations (account not created until email verified)
   ────────────────────────────────────────────── */
export const pendingRegistrations = pgTable(
  'pending_registrations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    token: text('token').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('pending_registrations_token_idx').on(table.token),
    index('pending_registrations_email_idx').on(table.email),
  ],
);

/* ──────────────────────────────────────────────
   Verification tokens (email verify, password reset)
   ────────────────────────────────────────────── */
export const verificationTokens = pgTable(
  'verification_tokens',
  {
    token: text('token').primaryKey(), // 16-char hex
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(), // email_verify | password_reset
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('verification_tokens_user_id_idx').on(table.userId),
    index('verification_tokens_kind_idx').on(table.kind),
  ],
);

/* ──────────────────────────────────────────────
   API Keys / Providers
   ────────────────────────────────────────────── */
export const apiKeys = pgTable(
  'api_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    url: text('url').notNull(),
    model: text('model').notNull(),
    keyCiphertext: text('key_ciphertext'), // AES-256-GCM encrypted
    keyHint: text('key_hint'), // First 8 chars for UI display
    isActive: boolean('is_active').notNull().default(false),
    isBuiltIn: boolean('is_built_in').notNull().default(false),
    /* user-controlled flag marking this
     * provider as vision-capable. Replaces the previous regex-based
     * detection in lib/multimodal.js. Built-in Beagle rows are seeded
     * with true; custom providers default to false and the user opts
     * in via the API key editor. */
    isMultimodal: boolean('is_multimodal').notNull().default(false),
    /* per-provider override for how
     * "no thinking" is encoded on the wire. The capability registry answers
     * from the model id; the ONE case it cannot answer from the model id
     * alone is the same model served by two documented, incompatible
     * endpoints (Qwen's Model Studio vs a self-hosted vLLM), which the
     * registry disambiguates by endpoint host. This column lets the
     * operator state the truth for their own endpoint instead of the
     * server guessing from a hostname. NULL means "use the registry". */
    instantEncoding: text('instant_encoding'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('api_keys_user_id_idx').on(table.userId)],
);

/* ──────────────────────────────────────────────
   Audit Events — user action log
   Tracks who did what and when. Insert-only;
   records are never updated or deleted.
   ────────────────────────────────────────────── */
export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    action: text('action').notNull(), // register | login | logout | chat | create_api_key | delete_api_key | etc.
    detail: jsonb('detail').default({}), // request-specific metadata
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_events_user_id_idx').on(table.userId),
    index('audit_events_created_at_idx').on(table.createdAt),
    index('audit_events_action_idx').on(table.action),
  ],
);

/* ──────────────────────────────────────────────
   Login Failures — per-email brute-force tracking
   Persists failure counts and lockout timestamps so
   the lockout is process-global (safe under
   multi-worker / cluster deployments).
   One row per email; UPSERTed on each failure.
   ────────────────────────────────────────────── */
export const loginFailures = pgTable(
  'login_failures',
  {
    email: text('email').primaryKey(), // lowercased email
    count: integer('count').notNull().default(0),
    firstAt: timestamp('first_at', { withTimezone: true }).notNull().defaultNow(),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
  },
  (table) => [index('login_failures_locked_until_idx').on(table.lockedUntil)],
);

/* ──────────────────────────────────────────────
   Agent API keys (Phase D) — long-lived scoped credentials for headless agents.
   The plaintext secret is shown exactly once at creation; only the SHA-256 of
   "<keyId>.<secret>" is persisted. keyId is public (it prefixes the bearer).
   ────────────────────────────────────────────── */
export const agentApiKeys = pgTable(
  'agent_api_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /* SHA-256 of "<keyId>.<secret>" — never store the plaintext secret. */
    secretHash: text('secret_hash').notNull(),
    keyId: text('key_id').notNull().unique(), // "ak_<base32>" — public identifier
    label: text('label').notNull(),
    scopes: jsonb('scopes').$type<string[]>().notNull(), // ["chat:read", ...]
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [index('agent_api_keys_owner_idx').on(table.ownerUserId)],
);

/* ──────────────────────────────────────────────
   OAuth 2.0 authorization server (Phase D)
   First-party client registry for the authorization-code + PKCE flow.
   ────────────────────────────────────────────── */
export const oauthClients = pgTable('oauth_clients', {
  clientId: text('client_id').primaryKey(),
  clientSecretHash: text('client_secret_hash').notNull(),
  name: text('name').notNull(),
  homepageUrl: text('homepage_url'),
  logoUrl: text('logo_url'),
  redirectUris: jsonb('redirect_uris').$type<string[]>().notNull(),
  allowedScopes: jsonb('allowed_scopes').$type<string[]>().notNull(),
  requirePkce: boolean('require_pkce').notNull().default(true),
  requireConsent: boolean('require_consent').notNull().default(true),
  /* Null for dynamically registered clients (RFC 7591) — they have no
   * account-holder owner until an operator adopts them. */
  ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
});

export const oauthAuthorizationCodes = pgTable(
  'oauth_authorization_codes',
  {
    codeHash: text('code_hash').primaryKey(),
    clientId: text('client_id')
      .notNull()
      .references(() => oauthClients.clientId, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    redirectUri: text('redirect_uri').notNull(),
    scopes: jsonb('scopes').$type<string[]>().notNull(),
    codeChallenge: text('code_challenge'),
    codeChallengeMethod: text('code_challenge_method').default('S256'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('oauth_authorization_codes_user_idx').on(table.userId)],
);

export const oauthAccessTokens = pgTable(
  'oauth_access_tokens',
  {
    tokenHash: text('token_hash').primaryKey(),
    clientId: text('client_id')
      .notNull()
      .references(() => oauthClients.clientId, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    scopes: jsonb('scopes').$type<string[]>().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    refreshTokenHash: text('refresh_token_hash'),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('oauth_access_tokens_user_idx').on(table.userId),
    index('oauth_access_tokens_refresh_idx').on(table.refreshTokenHash),
  ],
);
