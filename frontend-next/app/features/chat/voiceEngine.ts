/* Voice conversation engine: the non-UI half of the realtime voice mode.
 *
 * Recording uses MediaRecorder with an energy-based silence detector — the
 * same server transcription path as composer dictation (/api/v2/stt), so
 * browsers without the Web Speech API work identically. Playback prefers
 * the cloud TTS proxy and falls back to the platform speechSynthesis when
 * no voice provider is configured, mirroring the read-aloud contract.
 *
 * Everything here is UI-free and cancel-safe: every async stage takes an
 * AbortSignal, and abandoning a stage must never leave the microphone open
 * or audio playing. */

import { apiResponse } from '../../lib/api';

/* ---------- recording with silence detection ---------- */

export interface RecorderHandle {
  /** Resolves with the recorded blob when silence or the cap ends the take,
      or null when cancelled/discarded. */
  finished: Promise<Blob | null>;
  /** End the take early, keeping what was recorded. */
  stop(): void;
  /** Abandon the take entirely; nothing is uploaded. */
  cancel(): void;
  /** Live mic level 0..1 for the waveform display. */
  level(): number;
}

const SILENCE_MS = 1600;
const MAX_TAKE_MS = 60_000;
const MIN_TAKE_MS = 700;
/* RMS thresholds on a 0..1 scale: speech must be clearly above the room
   floor once before silence can end the take, so a quiet room never
   auto-submits an empty clip. */
const SPEECH_RMS = 0.025;
const SILENCE_RMS = 0.012;

function recorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const mime of [
    'audio/webm;codecs=opus',
    'audio/mp4',
    'audio/webm',
    'audio/ogg;codecs=opus',
  ]) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      /* empty-catch: intentional — some engines throw on malformed probes */
    }
  }
  return '';
}

export function voiceCaptureSupported(): boolean {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    Boolean(recorderMimeType())
  );
}

export async function startRecording(): Promise<RecorderHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mimeType = recorderMimeType();
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };

  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);

  let rms = 0;
  let speechHeard = false;
  let silenceSince: number | null = null;
  let done = false;
  let discarded = false;
  const startedAt = Date.now();

  const cleanup = () => {
    recorder.ondataavailable = null;
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch {
      /* empty-catch: intentional — the recorder may already be stopped */
    }
    stream.getTracks().forEach((track) => track.stop());
    void context.close().catch(() => {});
  };

  let resolveFinished: (blob: Blob | null) => void = () => {};
  const finished = new Promise<Blob | null>((resolve) => {
    resolveFinished = resolve;
  });
  const settle = (keep: boolean) => {
    if (done) return;
    done = true;
    const produce = () => {
      cleanup();
      resolveFinished(
        keep && chunks.length ? new Blob(chunks, { type: recorder.mimeType || mimeType }) : null,
      );
    };
    /* The final dataavailable arrives asynchronously after stop(). */
    try {
      if (recorder.state !== 'inactive') {
        recorder.addEventListener('stop', produce, { once: true });
        recorder.stop();
        stream.getTracks().forEach((track) => track.stop());
        void context.close().catch(() => {});
        return;
      }
    } catch {
      /* empty-catch: intentional — a stopped recorder falls through to immediate produce */
    }
    produce();
  };

  const tick = () => {
    if (done) return;
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i]! * samples[i]!;
    rms = Math.sqrt(sum / samples.length);
    const now = Date.now();
    if (rms >= SPEECH_RMS) {
      speechHeard = true;
      silenceSince = null;
    } else if (speechHeard && rms <= SILENCE_RMS) {
      silenceSince ??= now;
      if (now - silenceSince >= SILENCE_MS && now - startedAt >= MIN_TAKE_MS) {
        settle(true);
        return;
      }
    } else {
      silenceSince = null;
    }
    if (now - startedAt >= MAX_TAKE_MS) {
      settle(true);
      return;
    }
    window.setTimeout(tick, 90);
  };
  recorder.start(250);
  window.setTimeout(tick, 90);

  return {
    finished,
    stop: () => settle(!discarded),
    cancel: () => {
      discarded = true;
      settle(false);
    },
    level: () => Math.min(1, rms * 12),
  };
}

/* ---------- server transcription ---------- */

export async function transcribe(blob: Blob, lang: string, signal?: AbortSignal): Promise<string> {
  const form = new FormData();
  const extension = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
  form.set('audio', blob, `voice.${extension}`);
  form.set('lang', lang);
  const response = await apiResponse('/api/v2/stt', {
    method: 'POST',
    body: form,
    signal,
  });
  if (!response.ok) throw new Error(`stt_${response.status}`);
  const data = (await response.json()) as { text?: string };
  return (data.text || '').trim();
}

/* ---------- spoken playback ---------- */

/* Sentences in either language, grouped into chunks the provider accepts
   quickly: shorter first chunks cut the wait for the first audible word. */
export function speechChunks(text: string, max = 220): string[] {
  const clean = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~`>|-]{1,3}\s?/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?。！？；;]+[.!?。！？；;]?\s*/g) || [clean];
  const chunks: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if (current && (current + sentence).length > max) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current += sentence;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

interface ActivePlayback {
  stop(): void;
}
let activePlayback: ActivePlayback | null = null;

export function stopVoicePlayback() {
  activePlayback?.stop();
}

/* Speak the chunks in order over the cloud TTS proxy; returns false when
   no voice provider is configured so the caller can fall back to the
   platform speech engine. The abort signal both cancels in-flight fetches
   and stops the current audio element. */
export async function speakCloud(
  text: string,
  lang: string,
  signal: AbortSignal,
  onError?: () => void,
): Promise<boolean> {
  const chunks = speechChunks(text);
  if (!chunks.length) return true;
  let stopped = false;
  let audio: HTMLAudioElement | null = null;
  const stop = () => {
    stopped = true;
    audio?.pause();
    if (audio) audio.src = '';
  };
  activePlayback = { stop };
  signal.addEventListener('abort', stop, { once: true });
  const fetchChunk = (chunk: string) =>
    apiResponse('/api/v2/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: chunk, lang }),
      signal,
    });
  try {
    /* Prefetch the next chunk while the current one plays — otherwise each
       sentence boundary costs a full provider round trip of dead air. */
    let pending = fetchChunk(chunks[0]!);
    for (let index = 0; index < chunks.length; index++) {
      if (stopped || signal.aborted) break;
      const response = await pending.catch(() => null);
      if (!response) {
        onError?.();
        return true;
      }
      if (response.status === 501 || response.status === 404) return false;
      if (!response.ok) {
        onError?.();
        return true;
      }
      pending = index + 1 < chunks.length ? fetchChunk(chunks[index + 1]!) : Promise.resolve(response);
      const bytes = await response.blob();
      if (stopped || signal.aborted) break;
      const url = URL.createObjectURL(bytes);
      audio = new Audio(url);
      try {
        await new Promise<void>((resolve) => {
          const element = audio!;
          const finish = () => {
            window.clearInterval(watchdog);
            element.onended = null;
            element.onerror = null;
            resolve();
          };
          const watchdog = window.setInterval(() => {
            if (stopped || signal.aborted) {
              element.pause();
              finish();
            }
          }, 150);
          element.onended = finish;
          element.onerror = finish;
          void element.play().catch(finish);
        });
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    return true;
  } finally {
    signal.removeEventListener('abort', stop);
    if (activePlayback) activePlayback = null;
  }
}

/* Platform speech engine fallback: no provider needed, but no Chinese
   voice guarantee either — the utterance language is still set so engines
   with a matching voice use it. */
export function speakPlatform(text: string, lang: string, onDone: () => void): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onDone();
    return () => {};
  }
  const chunks = speechChunks(text, 400);
  let index = 0;
  let cancelled = false;
  const speakNext = () => {
    if (cancelled || index >= chunks.length) {
      if (!cancelled) onDone();
      return;
    }
    const utterance = new SpeechSynthesisUtterance(chunks[index]!);
    utterance.lang = lang === 'zh' ? 'zh-CN' : 'en-US';
    utterance.onend = () => {
      index += 1;
      speakNext();
    };
    utterance.onerror = () => {
      index += 1;
      speakNext();
    };
    window.speechSynthesis.speak(utterance);
  };
  speakNext();
  return () => {
    cancelled = true;
    window.speechSynthesis.cancel();
  };
}
