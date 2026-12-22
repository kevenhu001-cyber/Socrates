import { Router } from 'express';
import crypto from 'node:crypto';
import { getDb } from '../../db/index.js';
import { sessions, messages, apiKeys } from '../../db/schema/index.js';
import { requireAuth } from '../../middleware/auth.js';
import { encrypt, encryptionKey } from '../../lib/crypto.js';
import { resolveUserProviderEndpoint } from '../../lib/userProviderPolicy.js';
import { countSupportedApiKeys, invalidateApiKeyCache } from '../../services/core/apiKey.js';

import { Forbidden } from '../../lib/errors.js';
import { getApiKeyLimit } from '../../lib/tiers.js';

const router = Router();
router.use(requireAuth);

/* POST /api/migrate — import localStorage data on first login */
router.post('/', async (req, res, next) => {
  try {
    const db = getDb();
    const { localSessions, localApi } = req.body;
    // Older clients clear their local data after any success, so reject
    // unsupported provider imports before copying any other local data.
    const endpoint =
      typeof localApi?.key === 'string' && localApi.key
        ? resolveUserProviderEndpoint(localApi)
        : null;
    if (
      endpoint &&
      (await countSupportedApiKeys(req.userId!, db)) >= getApiKeyLimit(req.user?.tier)
    ) {
      throw new Forbidden('FORBIDDEN', 'API key limit reached for your plan.');
    }

    // Migrate sessions
    if (Array.isArray(localSessions)) {
      for (const s of localSessions) {
        const sessionId = s.id || crypto.randomUUID();
        await db
          .insert(sessions)
          .values({
            id: sessionId,
            userId: req.userId!,
            topic: s.topic || '',
            title: s.title || s.topic || null,
            domain: s.domain || null,
            mode: s.mode || 'chat',
            phase: s.phase || 'topic',
            pinned: !!s.pinned,
            kbNodes: s.kbNodes || [],
            mistakes: s.mistakes || [],
            totalQ: s.totalQ || 0,
            currentNode: s.currentNode || 0,
          })
          .onConflictDoNothing();

        if (Array.isArray(s.messages)) {
          for (const m of s.messages) {
            await db
              .insert(messages)
              .values({
                sessionId,
                role: m.role || 'user',
                content: m.rawText || m.content || '',
                rawText: m.rawText || null,
                html: m.html || null,
                type: m.type || null,
                sources: m.sources || null,
              })
              .onConflictDoNothing();
          }
        }
      }
    }

    if (endpoint) {
      await db
        .insert(apiKeys)
        .values({
          userId: req.userId!,
          label: localApi.label || endpoint.label,
          url: endpoint.baseUrl,
          model: localApi.model || 'gpt-4o',
          keyCiphertext: encrypt(localApi.key, encryptionKey()),
          keyHint: localApi.key.slice(0, 8),
          isActive: true,
        })
        .onConflictDoNothing();
      invalidateApiKeyCache(req.userId);
    }
    return res.json({ ok: true, providerMigration: endpoint ? 'saved' : 'none' });
  } catch (err) {
    next(err);
  }
});

export default router;
