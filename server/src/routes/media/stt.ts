/**
 * POST /api/stt — cloud speech-to-text proxy, the input twin of the TTS
 * route.
 *
 * Browser dictation through the Web Speech API depends on the vendor's
 * speech service, which is unreachable or absent for a large share of
 * clients (no engine in Firefox/iOS Safari, network-blocked speech
 * endpoints in some regions). This route moves recognition behind the
 * same built-in provider the rest of the app already trusts: the
 * browser records a short MediaRecorder clip, uploads it here, and the
 * bytes are forwarded — OpenRouter transcription style — to the
 * provider's `/audio/transcriptions` endpoint as base64 JSON.
 *
 * GET /api/stt is a cheap capability probe so the client can pick its
 * engine before the first recording instead of losing a clip to a
 * misconfigured provider.
 *
 * Failure contract (the client relies on it):
 *   - 501 `stt_unavailable` — no built-in provider key; the client falls
 *     back to the browser speech engine.
 *   - 429                 — upstream rate limited.
 *   - 502 `stt_failed`    — upstream error.
 *
 * Input is hard-capped (20 MB, well past the client's 120 s auto-stop)
 * so a single transcription cannot become a billing surprise.
 */

import { Router } from 'express';
import multer from 'multer';
import { requireAuth } from '../../middleware/auth.js';
import { chatLimiter } from '../../middleware/rateLimit.js';
import { getActiveApiKey } from '../../services/core/apiKey.js';

const router = Router();

const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
const STT_TIMEOUT_MS = 60000;
const STT_MODEL = process.env.STT_MODEL || 'fish-audio/transcribe-2-pro:free';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_AUDIO_BYTES, files: 1 },
});

/* The transcription catalog keys on container/codec names rather than
   MIME types; MediaRecorder only emits a handful of shapes. Anything
   outside the table is rejected instead of guessed, because a mislabeled
   buffer transcribes into confident garbage. Exported for unit tests. */
export function audioFormatOf(mime: string): string | null {
  const base = mime.toLowerCase().split(';')[0].trim();
  switch (base) {
    case 'audio/webm':
    case 'video/webm':
      return 'webm';
    case 'audio/ogg':
    case 'application/ogg':
      return 'ogg';
    case 'audio/mp4':
    case 'audio/x-m4a':
    case 'video/mp4':
      return 'm4a';
    case 'audio/mpeg':
    case 'audio/mp3':
      return 'mp3';
    case 'audio/wav':
    case 'audio/x-wav':
    case 'audio/wave':
      return 'wav';
    case 'audio/aac':
    case 'audio/aacp':
      return 'aac';
    case 'audio/flac':
    case 'audio/x-flac':
      return 'flac';
    default:
      return null;
  }
}

/* Fish transcripts inline diarization markers (`<|speaker:0|>`) as the
   model writes them; for short single-speaker dictation they are noise,
   so they are stripped before the text reaches the composer. Exported
   for unit tests. */
export function cleanTranscript(raw: string): string {
  return raw
    .replace(/<\|speaker:\d+\|>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/* ISO-639-1 hint for the transcription model. The client sends its
   voice-language preference (`zh-CN` / `en-US`); anything malformed is
   dropped rather than forwarded. Exported for unit tests. */
export function languageHintOf(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const match = /^([a-zA-Z]{2})([-_][a-zA-Z0-9]+)?$/.exec(raw.trim());
  return match ? match[1].toLowerCase() : undefined;
}

async function providerOrUnavailable(res: import('express').Response) {
  const provider = await getActiveApiKey(null); // null = global built-in
  if (!provider || !provider.keyPlaintext || !provider.url) {
    res
      .status(501)
      .json({ error: 'stt_unavailable', message: 'No transcription provider configured.' });
    return null;
  }
  return provider;
}

router.get('/', requireAuth, async (req, res) => {
  const provider = await providerOrUnavailable(res);
  if (!provider) return;
  res.json({ available: true });
});

router.post('/', requireAuth, chatLimiter, (req, res) => {
  upload.single('audio')(req, res, async (multerErr: (Error & { code?: string }) | null) => {
    try {
      if (multerErr) {
        const tooLarge = multerErr.code === 'LIMIT_FILE_SIZE';
        res.status(tooLarge ? 413 : 400).json({
          error: tooLarge ? 'stt_too_large' : 'stt_bad_upload',
          message: tooLarge ? 'The recording is too large.' : 'The recording could not be read.',
        });
        return;
      }
      const file = (req as { file?: import('multer').UploadedFile }).file;
      if (!file || !file.buffer?.length) {
        res.status(400).json({ error: 'stt_empty_input', message: 'No audio was uploaded.' });
        return;
      }
      const format = audioFormatOf(file.mimetype || '');
      if (!format) {
        res
          .status(415)
          .json({ error: 'stt_unsupported_format', message: 'Unsupported audio format.' });
        return;
      }

      const provider = await providerOrUnavailable(res);
      if (!provider) return;
      const baseUrl = (provider.url || '').replace(/\/+$/, '');
      const language = languageHintOf(req.body?.language);

      const upstream = await fetch(`${baseUrl}/audio/transcriptions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${provider.keyPlaintext}`,
        },
        body: JSON.stringify({
          model: STT_MODEL,
          input_audio: { data: file.buffer.toString('base64'), format },
          ...(language ? { language } : {}),
        }),
        signal: AbortSignal.timeout(STT_TIMEOUT_MS),
      });

      if (!upstream.ok) {
        const detail = await upstream.text().catch(() => '');
        if (upstream.status === 429) {
          res.status(429).json({
            error: 'stt_rate_limited',
            message: 'Transcription service is busy; try again shortly.',
          });
          return;
        }
        /* A provider without a transcription catalog answers 404/400 on
           this endpoint — surface that as unavailable so the client can
           fall back to its browser engine instead of retrying forever. */
        if (upstream.status === 404 || upstream.status === 400) {
          console.warn(
            `[stt] upstream has no transcription endpoint (${upstream.status}): ${detail.slice(0, 160)}`,
          );
          res.status(501).json({
            error: 'stt_unavailable',
            message: 'Transcription provider is not configured.',
          });
          return;
        }
        console.warn(`[stt] upstream ${upstream.status}: ${detail.slice(0, 200)}`);
        res.status(502).json({ error: 'stt_failed', message: 'Transcription failed.' });
        return;
      }

      const payload: { text?: unknown } = await upstream.json().catch(() => ({}));
      const text = typeof payload.text === 'string' ? cleanTranscript(payload.text) : '';
      if (!text) {
        res.status(502).json({ error: 'stt_empty_result', message: 'Nothing was recognized.' });
        return;
      }
      res.json({ text });
    } catch (err) {
      console.warn('[stt] failed:', (err as Error).message);
      if (!res.headersSent) {
        res.status(502).json({ error: 'stt_failed', message: 'Transcription failed.' });
      } else {
        res.end();
      }
    }
  });
});

export default router;
