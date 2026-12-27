import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { resourceScope } from '../../middleware/scopes.js';
import { getBrowserPrompt } from '../../lib/prompts.js';
import { handleBrowserCommand } from './browserCommand.js';

const router = Router();

router.post('/', requireAuth, resourceScope('chat'), async (req, res) => {
  if (req.body?.op === 'stream') res.locals.timeoutMs = 0;
  await handleBrowserCommand(req.userId!, req.body, res, undefined, getBrowserPrompt);
});

export default router;
