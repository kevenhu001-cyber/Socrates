import { normalizeTurnRuntime } from '@socrates/core/turnRuntime';
import type { TurnRuntime, WebTurnSource } from '@socrates/contracts';
import { normalizeTurnSource } from '@socrates/core/turnEvidence';
import { Router } from 'express';
import { eq, and, isNull } from 'drizzle-orm';
import { getDb } from '../../db/index.js';
import { shares, sessions, messages, users } from '../../db/schema/index.js';
import { optionalAuth } from '../../middleware/auth.js';

const router = Router();

/* Decide whether the current request is allowed to view a share
 * based on its visibility setting and the optional auth state.
 * Pure function so it can be unit-tested without DB / Express.
 *
 *   public | unlisted   → any caller (token is the credential)
 *   private             → only the session owner with a valid session
 *
 * Returns a tri-state: 'ok' / 'forbidden' / 'unauthorized'.
 */
export function checkShareAccess(
  share: typeof shares.$inferSelect | null | undefined,
  session: typeof sessions.$inferSelect | null | undefined,
  user: typeof users.$inferSelect | null | undefined,
) {
  if (!share || !session) return 'unauthorized';
  if (share.visibility === 'public' || share.visibility === 'unlisted') return 'ok';
  if (share.visibility === 'private') {
    if (user && user.id && session.userId && session.userId === user.id) return 'ok';
    return 'forbidden';
  }
  return 'forbidden';
}

/** Only link words and destinations the shared response already contained.
 * Do not return the private runtime, connector records, source snippets,
 * UI surfaces or additional source URLs. */
export function sharedCitationEvidence(runtime: unknown, text: string, calls: unknown) {
  const evidence: TurnRuntime | null = normalizeTurnRuntime(runtime);
  if (!evidence?.claims?.length || !Array.isArray(calls)) return undefined;
  const visible = new Set<string>();
  const add = (input: unknown) => {
    const page = normalizeTurnSource({ id: 'page', url: input });
    if (page && page.kind !== 'pdf-page') visible.add(page.url);
  };
  for (const call of calls) {
    if (call?.name !== 'web_search') continue;
    if (Array.isArray(call.results)) for (const page of call.results) add(page?.url);
    // Older saved search rows printed URLs in the already-shared tool output.
    if (typeof call.output === 'string') {
      for (const match of call.output.matchAll(/^\s*URL:\s*(https?:\/\/[^\s<>]+)\s*$/gm))
        add(match[1]);
    }
  }
  const sources = (evidence.sources ?? []).filter((source): source is WebTurnSource => source.kind !== 'pdf-page' && visible.has(source.url));
  const citations = (evidence.citations ?? []).filter(({ sourceId }) =>
    sources.some(({ id }) => id === sourceId),
  );
  const claims = evidence.claims.flatMap((claim) => {
    const citationIds = claim.citationIds.filter((id) =>
      citations.some((citation) => citation.id === id),
    );
    return citationIds.length && text.slice(claim.start, claim.end) === claim.quote
      ? [{ ...claim, citationIds }]
      : [];
  });
  if (!claims.length) return undefined;
  const used = citations.filter(({ id }) => claims.some((claim) => claim.citationIds.includes(id)));
  return {
    claims,
    citations: used,
    sources: sources
      .filter(({ id }) => used.some(({ sourceId }) => id === sourceId))
      .map(({ id, url }) => ({ id, url, title: new URL(url).hostname, snippet: '' })),
  };
}

/* GET /api/shares/:token — public read-only view of a shared session.
 *
 * Visibility rules:
 *   - 'public' / 'unlisted' — anyone with the token may read.
 *   - 'private'              — only the session owner with a valid
 *     session cookie may read; anonymous or other logged-in users
 *     receive 403.
 *
 * Returns the session metadata + the message list (the front-end
 * re-renders the same way as the live app). Sensitive fields
 * (attachments, html snapshots, raw provider reasoning) are explicitly excluded; `rawText` is
 * included because the inline tool layout is sliced from it — see the
 * projection comment below for why that adds no new exposure.
 */
router.get('/:token', async (req, res, next) => {
  try {
    const db = getDb();
    const [share] = await db
      .select()
      .from(shares)
      .where(eq(shares.token, req.params.token))
      .limit(1);
    if (!share) {
      return res.status(404).json({ code: 'NOT_FOUND', message: 'Share not found' });
    }
    if (share.visibility === 'private') {
      res.setHeader('Cache-Control', 'private, no-store');
      await optionalAuth(req, res, () => undefined);
      if (req.authKind !== 'session' && req.authKind !== 'mobile_bearer') {
        return res.status(403).json({ code: 'PRIVATE', message: 'This share is private' });
      }
    }

    // Archived sessions are private/trash; an old share token must
    // not bypass that and expose the content to its holder.
    const [session] = await db
      .select()
      .from(sessions)
      .where(and(eq(sessions.id, share.sessionId), isNull(sessions.archivedAt)))
      .limit(1);
    if (!session) {
      return res.status(404).json({ code: 'NOT_FOUND', message: 'Session not found' });
    }

    const access = checkShareAccess(share, session, req.user || null);
    if (access === 'forbidden') {
      return res.status(403).json({ code: 'PRIVATE', message: 'This share is private' });
    }
    if (access === 'unauthorized') {
      return res.status(401).json({ code: 'UNAUTHORIZED', message: 'Authentication required' });
    }

    /* public share tokens must NOT leak
     * private attachment data (base64 image dataUrls, extracted PDF
     * text, etc.) to anyone holding the link. Select an explicit
     * projection that omits the `attachments` jsonb column along with
     * other implementation-detail fields (sources, html) that
     * could leak PII or be used to re-derive the user's input style.
     *
     * `rawText` is back, and only because the
     * read-only viewer now lays a turn out from it: the inline tool
     * rows are spliced at `toolCalls[].textOffset`, which indexes the
     * RAW markdown, not the rendered HTML. It is the same body the
     * already-public `content` carries (sessions.ts writes `content`
     * as `html || rawText` and rawText as `sanitizePlainText` of the
     * same string), so for an assistant turn it adds no text the
     * recipient does not already have; the user turns' raw input was
     * public through `content` before this change too. What stays out
     * of the projection is `attachments` — that is the column with
     * dataUrls and extracted file text. Raw provider reasoning is not
     * public answer prose either; the citation projection below contains
     * no reasoning activities. */
    const msgs = await db
      .select({
        id: messages.id,
        sessionId: messages.sessionId,
        role: messages.role,
        content: messages.content,
        rawText: messages.rawText,
        model: messages.model,
        tokenCount: messages.tokenCount,
        parentId: messages.parentId,
        createdAt: messages.createdAt,
        toolCalls: messages.toolCalls,
        turnRuntime: messages.turnRuntime,
      })
      .from(messages)
      .where(eq(messages.sessionId, session.id))
      .orderBy(messages.createdAt)
      .limit(200);

    return res.json({
      id: session.id,
      title: session.title,
      topic: session.topic,
      domain: session.domain,
      mode: session.mode,
      /* shareable exam sessions need kind + exam_data
       * so the read-only viewer can render the questions/answers
       * instead of (or in addition to) the chat-style message list.
       * exam_data itself may carry per-question attachments via
       * question stems; we keep it for now because it does not (yet)
       * store image dataUrls, only text. Re-evaluate if a future
       * question author uploads a figure. */
      kind: session.kind,
      examData: session.examData,
      createdAt: session.createdAt,
      visibility: share.visibility,
      messages: msgs.map(({ turnRuntime, ...message }) => ({
        ...message,
        turnRuntime: sharedCitationEvidence(turnRuntime, message.rawText ?? '', message.toolCalls),
      })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
