CREATE TABLE IF NOT EXISTS "user_identities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_uid" text NOT NULL,
	"email" text,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_totp" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"secret_ciphertext" text NOT NULL,
	"enabled_at" timestamp with time zone,
	"last_used_step" bigint,
	"recovery_code_hashes" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "webauthn_credentials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"credential_id" text NOT NULL,
	"public_key" text NOT NULL,
	"sign_count" integer DEFAULT 0 NOT NULL,
	"transports" jsonb NOT NULL,
	"device_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "webauthn_credentials_credential_id_unique" UNIQUE("credential_id")
);
--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "kind" text DEFAULT 'browser' NOT NULL;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "pair_id" text;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "family_id" uuid;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "user_agent" text;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "ip" text;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "last_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD COLUMN IF NOT EXISTS "consumed_at" timestamp with time zone;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'user_identities'::regclass AND conname = 'user_identities_user_id_users_id_fk'
  ) THEN
    ALTER TABLE "user_identities" ADD CONSTRAINT "user_identities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'user_totp'::regclass AND conname = 'user_totp_user_id_users_id_fk'
  ) THEN
    ALTER TABLE "user_totp" ADD CONSTRAINT "user_totp_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'webauthn_credentials'::regclass AND conname = 'webauthn_credentials_user_id_users_id_fk'
  ) THEN
    ALTER TABLE "webauthn_credentials" ADD CONSTRAINT "webauthn_credentials_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "user_identities_provider_uid_idx" ON "user_identities" USING btree ("provider","provider_uid");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_identities_user_id_idx" ON "user_identities" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "webauthn_credentials_user_id_idx" ON "webauthn_credentials" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "auth_sessions_id_idx" ON "auth_sessions" USING btree ("id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "auth_sessions_family_id_idx" ON "auth_sessions" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "auth_sessions_pair_id_idx" ON "auth_sessions" USING btree ("pair_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "auth_sessions_kind_idx" ON "auth_sessions" USING btree ("kind");--> statement-breakpoint
-- Backfill kind + pair_id for pre-ADR-0029 credential rows. The column
-- default 'browser' is correct only for legacy sid rows; every prefixed
-- grammar gets its real kind so session management and pair operations
-- can discriminate without parsing the token.
UPDATE "auth_sessions" SET "kind" = 'mobile_access', "pair_id" = split_part("token", '.', 2) WHERE "token" LIKE 'ma.%';--> statement-breakpoint
UPDATE "auth_sessions" SET "kind" = 'mobile_refresh', "pair_id" = split_part("token", '.', 2) WHERE "token" LIKE 'mr.%';--> statement-breakpoint
UPDATE "auth_sessions" SET "kind" = 'handoff' WHERE "token" LIKE 'nh.%';--> statement-breakpoint
UPDATE "auth_sessions" SET "kind" = 'web_session' WHERE "token" LIKE 'mw.%';--> statement-breakpoint
UPDATE "auth_sessions" SET "kind" = 'oauth_exchange' WHERE "token" LIKE 'mo.%';--> statement-breakpoint
-- Carry existing Clerk links into the provider-identity table before the
-- clerk_user_id column becomes write-only legacy. Idempotent via the
-- (provider, provider_uid) unique index.
INSERT INTO "user_identities" ("user_id", "provider", "provider_uid", "email", "verified_at")
SELECT "id", 'clerk', "clerk_user_id", "email", "verified_at"
FROM "users"
WHERE "clerk_user_id" IS NOT NULL
ON CONFLICT ("provider", "provider_uid") DO NOTHING;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "has_password" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "webauthn_credentials" ADD COLUMN IF NOT EXISTS "device_type" text;--> statement-breakpoint
ALTER TABLE "webauthn_credentials" ADD COLUMN IF NOT EXISTS "backed_up" boolean;
