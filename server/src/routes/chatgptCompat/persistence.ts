/**
 * Real-backend alignment for the compat layer: user provisioning, session
 * and message persistence into the Socrates database, and conversation
 * reads shaped back into the ChatGPT wire format.
 */
import { and, desc, eq, isNull } from 'drizzle-orm';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { getDb } from '../../db/index.js';
import { users } from '../../db/schema/auth.js';
import { messages, sessions } from '../../db/schema/chat.js';

/**
 * oai-sc cookie value → Socrates user id. The app keeps whichever oai-sc
 * it received first (pre-login sentinel mints a random one), so the token
 * issuance records an alias for whatever cookie the request carried.
 */
const ALIAS_FILE = process.env.CHATGPT_COMPAT_ALIAS_FILE ?? '/tmp/chatgpt-compat-alias.json';
const scAlias = new Map<string, string>();
try {
  if (existsSync(ALIAS_FILE)) {
    for (const [k, v] of Object.entries(JSON.parse(readFileSync(ALIAS_FILE, 'utf8')) as Record<string, string>)) {
      scAlias.set(k, v);
    }
  }
} catch {
  /* empty-catch: intentional — The persisted aliases are a cache. Login can establish fresh aliases. */
}

export function bindScAlias(cookieValue: string, userId: string): void {
  if (!cookieValue) return;
  scAlias.set(cookieValue, userId);
  try {
    writeFileSync(ALIAS_FILE, JSON.stringify(Object.fromEntries(scAlias)));
  } catch {
    /* empty-catch: intentional — The in-memory alias still serves this process if the cache write fails. */
  }
}

export function userIdForScCookie(cookieValue: string): string | null {
  return scAlias.get(cookieValue) ?? null;
}

export interface CompatUser {
  id: string;
  email: string;
  displayName: string;
}

/** Find or provision a Socrates user for a compat login email. */
export async function ensureCompatUser(email: string): Promise<CompatUser | null> {
  try {
    const db = getDb();
    const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (rows[0]) {
      return {
        id: rows[0].id,
        email: rows[0].email,
        displayName: rows[0].displayName || email.split('@')[0] || 'User',
      };
    }
    const inserted = await db
      .insert(users)
      .values({
        email,
        displayName: email.split('@')[0] || 'User',
        passwordHash: '$compat-no-password$',
        hasPassword: false,
      })
      .returning();
    const row = inserted[0];
    return row
      ? { id: row.id, email: row.email, displayName: row.displayName || email }
      : null;
  } catch (err) {
    console.error('[chatgpt-compat] ensureCompatUser failed:', (err as Error).message);
    return null;
  }
}

/** chatgpt conv id ↔ session uuid bridging, persisted via sessions.branchedFrom. */
const convToSession = new Map<string, string>();

export function sessionIdFor(convId: string): string | undefined {
  return convToSession.get(convId);
}

/** Persist one user+assistant turn; creates the session row on first sight. */
export async function persistTurn(
  userId: string,
  convId: string,
  userText: string,
  assistantText: string,
  model: string,
): Promise<void> {
  try {
    const db = getDb();
    let sessionId = convToSession.get(convId);
    if (!sessionId) {
      const existing = await db
        .select()
        .from(sessions)
        .where(eq(sessions.userId, userId))
        .orderBy(desc(sessions.updatedAt))
        .limit(200);
      const hit = existing.find((s) => (s.branchedFrom as { compat?: string } | null)?.compat === convId);
      if (hit) {
        sessionId = hit.id;
        convToSession.set(convId, sessionId);
      }
    }
    if (!sessionId) {
      const inserted = await db
        .insert(sessions)
        .values({
          userId,
          title: userText.slice(0, 60),
          topic: userText.slice(0, 200),
          mode: 'chat',
          kind: 'chat',
          preview: assistantText.slice(0, 200),
          branchedFrom: { compat: convId },
        })
        .returning();
      sessionId = inserted[0]?.id;
      if (sessionId) convToSession.set(convId, sessionId);
    }
    if (!sessionId) return;
    const userMsg = await db
      .insert(messages)
      .values({ sessionId, role: 'user', content: userText })
      .returning();
    await db.insert(messages).values({
      sessionId,
      role: 'assistant',
      content: assistantText,
      model,
      parentId: userMsg[0]?.id,
    });
    await db
      .update(sessions)
      .set({ updatedAt: new Date(), preview: assistantText.slice(0, 200) })
      .where(eq(sessions.id, sessionId));
  } catch (err) {
    console.error('[chatgpt-compat] persistTurn failed:', (err as Error).message);
  }
}

interface ChatGptConvNode {
  id: string;
  message?: {
    id: string;
    author: { role: string };
    create_time?: number;
    content: { content_type: string; parts: string[] };
    metadata: object;
  } | null;
  parent: string | null;
  children: string[];
}

/** Load one persisted conversation in the ChatGPT mapping shape. */
export async function loadConversation(
  userId: string,
  convId: string,
): Promise<object | null> {
  try {
    const db = getDb();
    let sessionId = convToSession.get(convId);
    if (!sessionId) {
      const rows = await db
        .select()
        .from(sessions)
        .where(eq(sessions.userId, userId))
        .orderBy(desc(sessions.updatedAt))
        .limit(200);
      const hit = rows.find((s) => (s.branchedFrom as { compat?: string } | null)?.compat === convId);
      if (!hit) return null;
      sessionId = hit.id;
      convToSession.set(convId, sessionId);
    }
    const msgs = await db
      .select()
      .from(messages)
      .where(eq(messages.sessionId, sessionId))
      .orderBy(messages.createdAt);
    const mapping: Record<string, ChatGptConvNode> = {};
    const rootId = 'client-created-root';
    mapping[rootId] = { id: rootId, message: null, parent: null, children: [] };
    let parent = rootId;
    let lastId = rootId;
    for (const m of msgs) {
      const nodeId = m.id;
      mapping[parent]?.children.push(nodeId);
      mapping[nodeId] = {
        id: nodeId,
        message: {
          id: nodeId,
          author: { role: m.role },
          create_time: (m.createdAt?.getTime() ?? Date.now()) / 1000,
          content: { content_type: 'text', parts: [m.content] },
          metadata: {},
        },
        parent,
        children: [],
      };
      parent = nodeId;
      lastId = nodeId;
    }
    return {
      conversation_id: convId,
      title: msgs.length ? '' : '',
      mapping,
      current_node: lastId,
      create_time: Date.now() / 1000,
      update_time: Date.now() / 1000,
      moderation_results: [],
      plugin_ids: null,
      gizmo_id: null,
      is_archived: false,
      safe_urls: [],
    };
  } catch (err) {
    console.error('[chatgpt-compat] loadConversation failed:', (err as Error).message);
    return null;
  }
}

/** List persisted conversations in the ChatGPT sidebar shape. */
export async function listConversations(userId: string): Promise<object> {
  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(sessions)
      .where(and(eq(sessions.userId, userId), isNull(sessions.archivedAt)))
      .orderBy(desc(sessions.updatedAt))
      .limit(50);
    const items = rows.map((s) => {
      const compatId = (s.branchedFrom as { compat?: string } | null)?.compat ?? s.id;
      if (!convToSession.has(compatId)) convToSession.set(compatId, s.id);
      return {
        id: compatId,
        title: s.title || 'New chat',
        create_time: (s.createdAt?.getTime() ?? 0) / 1000,
        update_time: (s.updatedAt?.getTime() ?? 0) / 1000,
        mapping: null,
        current_node: null,
        conversation_template_id: null,
        gizmo_id: null,
        is_archived: false,
        is_starred: false,
        safe_urls: [],
        blocked_urls: [],
        default_model_slug: 'auto',
        snippet: s.preview || '',
        memory_scope: 'global_enabled',
        owner: null,
        async_status: null,
        normalized_url: null,
        workspace_id: null,
        do_not_show: null,
      };
    });
    return { items, total: items.length, limit: 50, offset: 0, has_missing_conversations: false, cursor: null };
  } catch (err) {
    console.error('[chatgpt-compat] listConversations failed:', (err as Error).message);
    return { items: [], cursor: null };
  }
}

export async function conversationTitleFor(userId: string, convId: string): Promise<string | null> {
  try {
    const db = getDb();
    let sessionId = convToSession.get(convId);
    if (!sessionId) {
      const rows = await db
        .select()
        .from(sessions)
        .where(eq(sessions.userId, userId))
        .orderBy(desc(sessions.updatedAt))
        .limit(200);
      const hit = rows.find((s) => (s.branchedFrom as { compat?: string } | null)?.compat === convId);
      if (!hit) return null;
      sessionId = hit.id;
      convToSession.set(convId, sessionId);
    }
    const rows = await db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1);
    const title = rows[0]?.title;
    return title && title.trim().length > 0 ? title : null;
  } catch {
    return null;
  }
}
