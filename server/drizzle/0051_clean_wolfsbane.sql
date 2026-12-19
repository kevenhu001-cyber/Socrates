ALTER TABLE "mistakes" ADD COLUMN "redo_session_id" uuid;--> statement-breakpoint
ALTER TABLE "mistakes" ADD CONSTRAINT "mistakes_redo_session_id_sessions_id_fk" FOREIGN KEY ("redo_session_id") REFERENCES "public"."sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mistakes_redo_session_idx" ON "mistakes" USING btree ("redo_session_id");