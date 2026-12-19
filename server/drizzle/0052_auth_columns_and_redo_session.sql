ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "has_password" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "webauthn_credentials" ADD COLUMN IF NOT EXISTS "device_type" text;--> statement-breakpoint
ALTER TABLE "webauthn_credentials" ADD COLUMN IF NOT EXISTS "backed_up" boolean;--> statement-breakpoint
ALTER TABLE "mistakes" ADD COLUMN IF NOT EXISTS "redo_session_id" uuid;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'mistakes'::regclass AND conname = 'mistakes_redo_session_id_sessions_id_fk'
  ) THEN
    ALTER TABLE "mistakes" ADD CONSTRAINT "mistakes_redo_session_id_sessions_id_fk" FOREIGN KEY ("redo_session_id") REFERENCES "public"."sessions"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mistakes_redo_session_idx" ON "mistakes" USING btree ("redo_session_id");
