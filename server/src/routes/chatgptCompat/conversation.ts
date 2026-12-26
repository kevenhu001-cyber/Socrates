/**
 * ChatGPT conversation SSE bridge — the heart of the compat layer.
 *
 * Receives POST /backend-api/f/conversation in the ChatGPT wire shape,
 * threads per-conversation history (keyed by the client-generated
 * conversation_id), streams the built-in provider via Socrates' own
 * llm/stream pipeline, and re-encodes the output as ChatGPT full-text
 * snapshot events — the client's event decoder accepts snapshots, so no
 * incremental diff protocol is needed.
 */
import type { Request, Response } from 'express';
import { getActiveApiKey } from '../../services/core/apiKey.js';
import { streamChatCompletion } from '../../services/core/llm/stream.js';
import { uuidHex } from './tokens.js';
import { persistTurn, userIdForScCookie } from './persistence.js';
import { scCookieFor } from './wizard.js';

interface HistoryEntry {
  role: string;
  content: string;
}

const conversations = new Map<string, HistoryEntry[]>();

interface ChatGptMessage {
  content?: { parts?: unknown[] };
}

function extractPrompt(messages: ChatGptMessage[] | undefined): string {
  let prompt = '';
  for (const m of messages ?? []) {
    const parts = m?.content?.parts ?? [];
    const got = parts.filter((p): p is string => typeof p === 'string').join(' ');
    if (got) prompt = got;
  }
  return prompt;
}


/** Decode the compat-minted bearer token's user id (sub = socrates|<uuid>). */
function subFromJwt(token: string): string | null {
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      sub?: string;
      compat_uid?: string;
    };
    if (payload.compat_uid) return payload.compat_uid;
    const sub = payload.sub ?? '';
    return sub.includes('|') ? sub.split('|')[1] : null;
  } catch {
    return null;
  }
}

export function compatUserIdFrom(req: Request): string | null {
  const auth = (req.headers.authorization ?? '') as string;
  if (auth) {
    const token = auth.replace(/^(Bearer|DPoP)\s+/i, '');
    const uid = subFromJwt(token);
    if (uid) return uid;
  }
  const cookie = (req.headers.cookie ?? '') as string;
  for (const part of cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith('oai-sc=compat-')) {
      const value = trimmed.slice('oai-sc=compat-'.length);
      const aliased = userIdForScCookie(value);
      if (aliased) return aliased;
      if (/^[0-9a-f-]{36}$/.test(value)) return value;
    }
    if (trimmed.startsWith('auth-session-minimized=')) {
      const uid = subFromJwt(trimmed.slice('auth-session-minimized='.length));
      if (uid) return uid;
    }
  }
  return null;
}

export async function handleConversationSend(req: Request, res: Response): Promise<void> {
  const body = (req.body ?? {}) as {
    conversation_id?: string;
    messages?: ChatGptMessage[];
  };
  const convId = body.conversation_id || uuidHex();
  const prompt = extractPrompt(body.messages);
  console.log(`[chatgpt-compat] conversation send: ${JSON.stringify(prompt.slice(0, 100))} conv=${convId.slice(0, 12)}`);

  const msgId = uuidHex();
  const hist = conversations.get(convId) ?? [];
  if (!conversations.has(convId)) conversations.set(convId, hist);
  hist.push({ role: 'user', content: prompt });

  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });

  const emit = async (acc: string): Promise<void> => {
    const ev = {
      conversation_id: convId,
      message: {
        id: msgId,
        author: { role: 'assistant' },
        content: { content_type: 'text', parts: [acc] },
        metadata: {},
      },
    };
    res.write(`data: ${JSON.stringify(ev)}\n\n`);
  };

  const abort = new AbortController();
  res.on('close', () => abort.abort());

  let fullText = '';
  let usedModel = 'unknown';
  try {
    const provider = await getActiveApiKey(null);
    if (!provider?.keyPlaintext) {
      fullText = '（Socrates 内置 LLM 提供方未配置。）';
      await emit(fullText);
    } else {
      usedModel = provider.model;
      const messages = hist.slice(-20).map((m) => ({ role: m.role, content: m.content }));
      let lastEmit = 0;
      let done = false;
      const state: { failed?: Error } = {};
      await new Promise<void>((resolve) => {
        void streamChatCompletion(
          {
            apiBase: provider.url,
            apiKey: provider.keyPlaintext ?? '',
            model: provider.model,
            instantEncoding: provider.instantEncoding ?? null,
            messages,
            maxTokens: 4096,
            temperature: 0.7,
            signal: abort.signal,
          },
          (chunk) => {
            fullText += chunk;
            const now = Date.now();
            if (now - lastEmit > 150) {
              lastEmit = now;
              void emit(fullText);
            }
          },
          () => {
            done = true;
            resolve();
          },
          (err) => {
            state.failed = err;
            resolve();
          },
        );
      });
      if (!done && state.failed) {
        console.warn('[chatgpt-compat] provider stream failed:', state.failed.message);
        if (!fullText) fullText = `（Socrates 推理调用失败：${state.failed.message}）`;
      }
      if (fullText) await emit(fullText);
    }
  } catch (err) {
    console.warn('[chatgpt-compat] conversation bridge failed:', (err as Error).message);
    if (!fullText) {
      fullText = `（Socrates 推理调用失败：${(err as Error).message}）`;
      await emit(fullText);
    }
  }

  hist.push({ role: 'assistant', content: fullText });
  if (hist.length > 20) hist.splice(0, hist.length - 20);

  const userId = compatUserIdFrom(req);
  if (true) {
    console.log('[chatgpt-compat] hdrs-auth:', JSON.stringify({
      authorization: req.headers.authorization ?? null,
      cookie: req.headers.cookie ?? null,
      deviceId: req.headers['oai-device-id'] ?? null,
      sessionToken: req.headers['oai-session-token'] ?? null,
    }));
  }
  console.log(`[chatgpt-compat] persist check: userId=${userId ? userId.slice(0, 8) : 'null'} auth=${(req.headers.authorization ?? '').slice(0, 30)} textLen=${fullText.length}`);
  if (userId && fullText) {
    void persistTurn(userId, convId, prompt, fullText, usedModel);
  }

  if (fullText && prompt) {
    const title = prompt.replace(/\s+/g, ' ').trim().slice(0, 60) || 'New chat';
    res.write(`data: ${JSON.stringify({ type: 'title_generation', title, conversation_id: convId })}\n\n`);
  }
  res.write('data: {"type":"message_stream_complete"}\n\n');
  res.write('data: [DONE]\n\n');
  res.end();
}

export function handleConversationInit(req: Request, res: Response): void {
  const sc = scCookieFor(req);
  if (sc) res.set('Set-Cookie', sc);
  res.json({
    type: 'conversation_detail_metadata',
    banner_info: null,
    blocked_features: [],
    model_limits: [],
    limits_progress: [],
    default_model_slug: 'socrates',
    intended_default_model_slug: 'socrates',
    atlas_mode_enabled: null,
    file_attachment_limits: { max_size_mb: 512 },
    enable_websocket: false,
  });
}
