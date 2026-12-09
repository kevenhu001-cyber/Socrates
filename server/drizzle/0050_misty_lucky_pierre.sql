ALTER TABLE "mistakes" ADD COLUMN IF NOT EXISTS "is_favorite" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mistakes_user_favorite_idx" ON "mistakes" USING btree ("user_id","is_favorite");
