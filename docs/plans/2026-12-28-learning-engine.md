# Learning engine rollout

1. Reliable recall (first slice). Reuse Active recall in the learning center.
   Present due concepts with a definition, reveal it only on request, and
   record one self-rating per attempt. Keep the source session as the privacy
   and deletion boundary. A self-rating is not proof of mastery. Show the
   latest self-rating only to the owning session's Tutor. Separate subjective
   exam questions from objective scores on Web.
2. Expand evidence. Bring Android grading into parity before ingesting exam
   results. Add rubric review, source message references, paged mistake
   counts and delayed transfer tests. Never use old keyword scores as proof.
3. Expand the graph. Project Tutor writes as well as recall, reconcile old
   sessions in batches, introduce explicit edge IDs and user-confirmed aliases.
   Do not merge homonyms across projects by string equality. Compare projected
   reads against legacy reads before switching the map.
4. Expand context. Rank scoped evidence alongside memory and document snippets
   under a shared token budget. Expose provenance and exclusion controls before
   enabling cross-session recall of self-ratings. Test project and private modes.

First-slice gates: retrying a grade cannot duplicate evidence; stale positions
cannot rate another concept; deleting a session removes its graph and evidence;
review works at 320px and by keyboard; an all-subjective exam has no percentage.

Second slice: Today's study promotes due recall without removing Tutor practice.
An expanded concept shows up to five self-ratings from its latest review source.
Assessment and review sources can differ; only the latter selects the history.
The queue still uses source concepts, not inferred cross-project identities.
Next: objective exam evidence and complete mistake counts beyond the first page.

Deploy additive migration 0053 before the API, then Web. No destructive backfill.
Roll back Web and API together, retaining new tables and existing session fields.
If a previous API wrote reviews during rollback, reconcile newer session stamps
before treating projected evidence as authoritative.
