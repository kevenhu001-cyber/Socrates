CREATE TABLE IF NOT EXISTS "learning_concepts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL REFERENCES "sessions"("id") ON DELETE CASCADE,
	"name" text NOT NULL,
	"links" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "recall_evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"concept_id" uuid NOT NULL REFERENCES "learning_concepts"("id") ON DELETE CASCADE,
	"grade" integer NOT NULL,
	"reviewed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "learning_concepts_source" ON "learning_concepts" USING btree ("session_id","name");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "recall_evidence_latest" ON "recall_evidence" USING btree ("concept_id","reviewed_at");