CREATE TABLE IF NOT EXISTS "exam_evidence" (
	"session_id" uuid NOT NULL CONSTRAINT "exam_evidence_session_id_sessions_id_fk" REFERENCES "sessions"("id") ON DELETE CASCADE,
	"question_index" integer NOT NULL,
	"correct" boolean NOT NULL,
	"mistake_id" uuid CONSTRAINT "exam_evidence_mistake_id_mistakes_id_fk" REFERENCES "mistakes"("id") ON DELETE SET NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_evidence_session_id_question_index_pk" PRIMARY KEY("session_id","question_index")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "exam_evidence_mistake" ON "exam_evidence" USING btree ("mistake_id");