import { Button } from '@openai/apps-sdk-ui/components/Button';
import { toast } from '../../ui/toast';
import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import { useLanguage, usePreferences } from '../../lib/language';
import {
  ArrowUpIcon,
  CheckIcon,
  ComposerMicIcon,
  StopIcon,
  WaveformIcon,
  XmarkIcon,
} from '../../ui/icons';
import { Spinner } from '../../ui/Spinner';
import { useAccount } from '../auth/session';
import { apiResponse } from '../../lib/api';
import styles from './chat.module.css';

/* Web Speech API shapes are not in lib.dom yet; only the surface the
 * composer dictation path uses is declared here. */
interface SpeechResultLike {
  isFinal: boolean;
  length: number;
  0: { transcript: string };
}
interface SpeechEventLike {
  resultIndex: number;
  results: { length: number; [index: number]: SpeechResultLike };
}
interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: (() => void) | null;
  onresult: ((event: SpeechEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
}
type RecognitionCtor = new () => RecognitionLike;

type Phase = 'idle' | 'listening' | 'review' | 'processing';
type Unavailable = 'https' | 'unsupported' | null;

function recognitionConstructor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

/** Insecure contexts block the microphone before any speech engine runs, and
 * the failure surfaces as a confusing generic error — probe it up front so
 * the message can say what is actually wrong. */
function unavailableReason(): Unavailable {
  if (typeof window === 'undefined') return 'unsupported';
  if (window.isSecureContext === false) return 'https';
  /* Server transcription only needs MediaRecorder, so a browser without
     the Web Speech API (Firefox, iOS Safari) can still dictate. */
  if (!recognitionConstructor() && !mediaRecorderSupported()) return 'unsupported';
  return null;
}

/** Dictation inserts into the live composer by setting the textarea value
 * through the native setter and replaying the input event, so the
 * composer runtime sees exactly what a keystroke produces. Shared with
 * surface `prompt` buttons, which hand their text to the composer. */
export function setComposerText(root: ParentNode | null, value: string) {
  const textarea = root?.querySelector('textarea');
  if (!(textarea instanceof HTMLTextAreaElement)) return;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  if (!setter) return;
  setter.call(textarea, value);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

function composerText(root: ParentNode | null): string {
  const textarea = root?.querySelector('textarea');
  return textarea instanceof HTMLTextAreaElement ? textarea.value : '';
}

async function microphonePermission() {
  try {
    const permission = await navigator.permissions?.query({ name: 'microphone' as PermissionName });
    return permission?.state;
  } catch {
    return undefined;
  }
}

interface Session {
  recognition: RecognitionLike | null;
  base: string;
  final: string;
  error: string;
  onSend?: (text: string) => void;
  discard: boolean;
  finished: boolean;
  stopRequested: boolean;
  stopFallbackId: ReturnType<typeof setTimeout> | undefined;
  startedAt: number;
}

/* ---------- Server transcription engine ----------
 * The browser speech engine is unreliable for a large share of clients
 * (missing in some browsers, network-blocked in some regions), so the
 * preferred engine records a MediaRecorder clip and lets the server's
 * provider transcribe it. A negative probe can be refreshed by a later
 * user tap without delaying the browser speech engine. */

type ServerStt = 'unknown' | 'available' | 'unavailable';
const STT_RECHECK_INTERVAL_MS = 30_000;
let serverSttState: ServerStt = 'unknown';
let serverSttProbe: Promise<ServerStt> | undefined;
let serverSttRecheckAt: number | null = null;

function markServerSttUnavailable(source: 'probe' | 'recording') {
  serverSttState = 'unavailable';
  // A GET checks configuration, not whether the provider accepts audio.
  // Do not undo an observed transcription failure on the strength of a GET.
  serverSttRecheckAt = source === 'probe' ? Date.now() + STT_RECHECK_INTERVAL_MS : null;
}

function probeServerStt(recheckUnavailable = false): Promise<ServerStt> {
  if (serverSttProbe) return serverSttProbe;
  if (serverSttState === 'available') return Promise.resolve(serverSttState);
  if (serverSttState === 'unavailable') {
    if (!recheckUnavailable || serverSttRecheckAt === null || Date.now() < serverSttRecheckAt)
      return Promise.resolve(serverSttState);
    // Rate-limit explicit rechecks even if the endpoint times out this time.
    serverSttRecheckAt = Date.now() + STT_RECHECK_INTERVAL_MS;
  }
  serverSttProbe ??= apiResponse('/api/v2/stt', { signal: AbortSignal.timeout?.(5000) })
    .then((response) => {
      if (response.ok) serverSttState = 'available';
      else if (response.status === 501 || response.status === 404)
        markServerSttUnavailable('probe');
      return serverSttState;
    })
    .catch((): ServerStt => 'unknown')
    .finally(() => {
      // Don't cache a temporary network failure as a missing provider.
      serverSttProbe = undefined;
    });
  return serverSttProbe;
}

function mediaRecorderSupported(): boolean {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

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

function recorderExtension(mimeType: string): string {
  const base = mimeType.split(';')[0].toLowerCase();
  if (base.includes('mp4') || base.includes('m4a')) return 'm4a';
  if (base.includes('ogg')) return 'ogg';
  if (base.includes('mpeg') || base.includes('mp3')) return 'mp3';
  if (base.includes('wav')) return 'wav';
  return 'webm';
}

interface RecorderSession {
  engine: 'recorder';
  recorder: MediaRecorder | null;
  stream: MediaStream | null;
  chunks: Blob[];
  mimeType: string;
  base: string;
  error: string;
  onSend?: (text: string) => void;
  discard: boolean;
  finished: boolean;
  stopRequested: boolean;
  capId: ReturnType<typeof setTimeout> | undefined;
  confirmed: boolean;
  clip?: Blob;
  startedAt: number;
}

/* The cap stops the microphone, not consent: the clip stays in memory
   until the user confirms transcription or discards it. */
const MAX_RECORD_SECONDS = 120;

type StateSetter<T> = Dispatch<SetStateAction<T>>;
type DictationCopy = {
  requiresHttps: string;
  unsupported: string;
  denied: string;
  serviceNotAllowed: string;
  audioCapture: string;
  network: string;
  languageUnsupported: string;
  noSpeech: string;
  startFailed: string;
  transcribeFailed: string;
  serverUnavailable: string;
};

type FinishSession = (session: Session) => void;

function dictationLanguage(voiceLanguage: string | undefined, language: string) {
  if (voiceLanguage === 'zh-CN' || voiceLanguage === 'en-US') return voiceLanguage;
  return language === 'zh' ? 'zh-CN' : 'en-US';
}

function errorMessage(code: string, copy: DictationCopy, stopRequested: boolean) {
  if (code === 'mic-denied') return copy.denied;
  if (code === 'service-not-allowed') return copy.serviceNotAllowed;
  if (code === 'audio-capture') return copy.audioCapture;
  if (code === 'network') return copy.network;
  if (code === 'language-not-supported') return copy.languageUnsupported;
  if (code === 'no-speech') return stopRequested ? '' : copy.noSpeech;
  return copy.startFailed;
}

async function notifyError(session: Session, copy: DictationCopy) {
  if (session.discard || !session.error || session.error === 'aborted') return;
  let code = session.error;
  if (code === 'not-allowed') {
    /* Some engines raise not-allowed for OS speech settings rather than the
       site microphone; only the permission probe can tell them apart. */
    code = (await microphonePermission()) === 'denied' ? 'mic-denied' : 'service-not-allowed';
  }
  const message = errorMessage(code, copy, session.stopRequested);
  if (message) toast({ message, tone: 'error' });
}

function finishSession(
  session: Session,
  sessionRef: RefObject<Session | null>,
  setPhase: StateSetter<Phase>,
  copy: DictationCopy,
) {
  if (session.finished) return;
  session.finished = true;
  if (session.stopFallbackId) clearTimeout(session.stopFallbackId);
  if (sessionRef.current === session) sessionRef.current = null;
  setPhase('idle');
  void notifyError(session, copy);
  if (!session.discard && !session.error && session.final.trim()) {
    session.onSend?.((session.base + session.final).trim());
  }
}

function transcriptParts(event: SpeechEventLike) {
  /* Collect across the whole result list rather than the delta index:
     engines re-report interim segments and an incremental read drops or
     duplicates them. */
  const finalParts: string[] = [];
  const interimParts: string[] = [];
  for (const result of Array.from(event.results)) {
    const transcript = result?.[0]?.transcript ?? '';
    if (!transcript) continue;
    if (result.isFinal) finalParts.push(transcript);
    else interimParts.push(transcript);
  }
  return { final: finalParts.join(' ').trim(), interim: interimParts.join(' ').trim() };
}

function wireRecognition(
  recognition: RecognitionLike,
  session: Session,
  root: ParentNode | null,
  actions: Readonly<{
    setPhase: StateSetter<Phase>;
    finish: FinishSession;
  }>,
) {
  const { setPhase, finish } = actions;
  recognition.onstart = () => {
    if (session.finished || session.stopRequested) return;
    session.startedAt = performance.now();
    setPhase('listening');
  };
  recognition.onresult = (event) => {
    if (session.finished || session.discard) return;
    const parts = transcriptParts(event);
    session.final = parts.final;
    const combined = `${session.final} ${parts.interim}`.trim();
    setComposerText(root, (session.base + combined).trim());
  };
  recognition.onerror = (event) => {
    if (session.finished) return;
    session.error = event?.error || 'unknown';
    /* WebViews may never dispatch end after refusing recognition. */
    finish(session);
  };
  recognition.onend = () => finish(session);
}

function startDictation({
  unavailable,
  copy,
  composer,
  recognitionLang,
  sessionRef,
  setPhase,
  finish,
}: Readonly<{
  unavailable: Unavailable;
  copy: DictationCopy;
  composer: RefObject<HTMLFormElement | null>;
  recognitionLang: string;
  sessionRef: RefObject<Session | null>;
  setPhase: StateSetter<Phase>;
  finish: FinishSession;
}>) {
  if (unavailable === 'https') {
    toast({ message: copy.requiresHttps, tone: 'error' });
    return;
  }
  const Ctor = recognitionConstructor();
  if (!Ctor) {
    toast({ message: copy.unsupported, tone: 'error' });
    return;
  }
  const root = composer.current;
  const base = composerText(root).trim();
  const session: Session = {
    recognition: null,
    base: base ? `${base} ` : '',
    final: '',
    error: '',
    discard: false,
    finished: false,
    stopRequested: false,
    stopFallbackId: undefined,
    startedAt: 0,
  };
  sessionRef.current = session;

  try {
    const recognition = new Ctor();
    recognition.lang = recognitionLang;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    session.recognition = recognition;
    wireRecognition(recognition, session, root, { setPhase, finish });
    /* Start inside the same click so the browser keeps user activation; a
       deferred start can lose the microphone grant entirely. */
    setPhase('listening');
    recognition.start();
  } catch (error) {
    session.error = (error as DOMException)?.name === 'NotAllowedError' ? 'not-allowed' : 'unknown';
    finish(session);
  }
}

function stopDictation(
  sessionRef: RefObject<Session | null>,
  setPhase: StateSetter<Phase>,
  finish: FinishSession,
) {
  const session = sessionRef.current;
  if (!session) return;
  session.stopRequested = true;
  setPhase('processing');
  if (!session.recognition) {
    finish(session);
    return;
  }
  try {
    /* Some engines never fire end after stop; the fallback commits whatever
       transcript is already in the composer instead of hanging the UI. */
    session.stopFallbackId = setTimeout(() => {
      try {
        session.recognition?.abort();
      } catch {
        /* empty-catch: intentional — the recognition or recorder is already closed */
      }
      finish(session);
    }, 2500);
    session.recognition.stop();
  } catch {
    finish(session);
  }
}

/* Cancel discards the session and restores the composer text captured at
   start, so nothing half-recognized leaks into the draft. */
function cancelDictation(
  sessionRef: RefObject<Session | null>,
  composer: RefObject<HTMLFormElement | null>,
  finish: FinishSession,
) {
  const session = sessionRef.current;
  if (!session) return;
  session.discard = true;
  session.stopRequested = true;
  if (session.stopFallbackId) clearTimeout(session.stopFallbackId);
  setComposerText(composer.current, session.base.trim());
  try {
    session.recognition?.abort();
  } catch {
    /* empty-catch: intentional — the recognition or recorder is already closed */
  }
  finish(session);
}

/* ---------- Recorder engine lifecycle ---------- */

function releaseStream(session: RecorderSession) {
  session.stream?.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      /* empty-catch: intentional — the media track is already stopped */
    }
  });
  session.stream = null;
}

function finishRecorderSession(
  session: RecorderSession,
  recorderRef: RefObject<RecorderSession | null>,
  setPhase: StateSetter<Phase>,
) {
  if (session.finished) return;
  session.finished = true;
  if (session.capId) clearTimeout(session.capId);
  releaseStream(session);
  session.clip = undefined;
  session.chunks = [];
  if (recorderRef.current === session) recorderRef.current = null;
  setPhase('idle');
}

async function transcribeClip(
  blob: Blob,
  mimeType: string,
  language: string,
): Promise<{ text?: string; unavailable?: boolean; error?: string }> {
  const form = new FormData();
  form.append('audio', blob, `clip.${recorderExtension(mimeType)}`);
  if (language) form.append('language', language);
  try {
    const response = await apiResponse('/api/v2/stt', { method: 'POST', body: form });
    if (response.status === 501) return { unavailable: true };
    if (!response.ok) return { error: `status-${response.status}` };
    const data: { text?: string } = await response.json().catch(() => ({}));
    return data.text?.trim() ? { text: data.text.trim() } : { error: 'empty' };
  } catch {
    return { error: 'network' };
  }
}

type RecorderActions = Readonly<{
  composer: RefObject<HTMLFormElement | null>;
  language: string;
  copy: DictationCopy;
  recorderRef: RefObject<RecorderSession | null>;
  setPhase: StateSetter<Phase>;
}>;

async function submitRecording(session: RecorderSession, actions: RecorderActions) {
  const { composer, language, copy, recorderRef, setPhase } = actions;
  const clip = session.clip;
  if (!clip || session.discard || session.finished) return;
  session.clip = undefined;
  setPhase('processing');
  const result = await transcribeClip(clip, session.mimeType, language);
  if (session.discard || session.finished) return;
  if (result.unavailable) {
    markServerSttUnavailable('recording');
    toast({ message: copy.serverUnavailable, tone: 'error' });
  } else if (result.text) {
    const text = (session.base + result.text).trim();
    if (session.onSend) session.onSend(text);
    else setComposerText(composer.current, text);
  } else {
    toast({ message: copy.transcribeFailed, tone: 'error' });
    if (
      result.error === 'network' ||
      result.error === 'status-429' ||
      result.error === 'status-502'
    ) {
      // Keep a recoverable clip in memory, never its earlier send intent.
      session.clip = clip;
      session.onSend = undefined;
      setPhase('review');
      return;
    }
  }
  finishRecorderSession(session, recorderRef, setPhase);
}

function wireRecorder(session: RecorderSession, actions: RecorderActions) {
  const { composer, copy, recorderRef, setPhase } = actions;
  const recorder = session.recorder;
  if (!recorder) return;
  recorder.onstart = () => {
    if (session.finished) return;
    session.startedAt = performance.now();
    setPhase('listening');
  };
  recorder.onerror = () => {
    if (session.finished) return;
    session.error = 'capture';
    finishRecorderSession(session, recorderRef, setPhase);
    toast({ message: copy.audioCapture, tone: 'error' });
  };
  recorder.onstop = () => {
    releaseStream(session);
    if (session.finished) return;
    if (session.discard) {
      setComposerText(composer.current, session.base.trim());
      finishRecorderSession(session, recorderRef, setPhase);
      return;
    }
    const blob = new Blob(session.chunks, { type: session.mimeType || 'audio/webm' });
    session.chunks = [];
    if (blob.size < 256) {
      /* An empty clip is almost always a tap-mistake; silently restore. */
      finishRecorderSession(session, recorderRef, setPhase);
      return;
    }
    session.clip = blob;
    if (session.confirmed) void submitRecording(session, actions);
    else setPhase('review');
  };
  recorder.ondataavailable = (event) => {
    if (event.data?.size) session.chunks.push(event.data);
  };
}

async function startRecording({
  copy,
  composer,
  language,
  recorderRef,
  setPhase,
  setLiveStream,
  signal,
}: Readonly<{
  copy: DictationCopy;
  composer: RefObject<HTMLFormElement | null>;
  language: string;
  recorderRef: RefObject<RecorderSession | null>;
  setPhase: StateSetter<Phase>;
  setLiveStream: StateSetter<MediaStream | null>;
  signal: AbortSignal;
}>) {
  const root = composer.current;
  const base = composerText(root).trim();
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    if (signal.aborted) return;
    const name = (err as DOMException)?.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      const permission = await microphonePermission();
      if (signal.aborted) return;
      toast({ message: permission === 'granted' ? copy.audioCapture : copy.denied, tone: 'error' });
    } else if (name === 'NotFoundError' || name === 'NotReadableError') {
      toast({ message: copy.audioCapture, tone: 'error' });
    } else {
      toast({ message: copy.startFailed, tone: 'error' });
    }
    setPhase('idle');
    return;
  }
  // getUserMedia cannot itself be aborted. Discard any grant that arrives
  // after cancellation or navigation before a recording can begin.
  if (signal.aborted) {
    stream.getTracks().forEach((track) => track.stop());
    return;
  }
  const mimeType = recorderMimeType();
  const session: RecorderSession = {
    engine: 'recorder',
    recorder: null,
    stream,
    chunks: [],
    mimeType,
    base: base ? `${base} ` : '',
    error: '',
    discard: false,
    finished: false,
    stopRequested: false,
    capId: undefined,
    confirmed: false,
    startedAt: 0,
  };
  recorderRef.current = session;
  try {
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    session.recorder = recorder;
    session.mimeType = recorder.mimeType || mimeType;
    wireRecorder(session, { composer, language, copy, recorderRef, setPhase });
    /* A timeslice keeps data flowing so a crash mid-utterance loses at
       most a quarter second of audio. */
    recorder.start(250);
    setLiveStream(stream);
    setPhase('listening');
    session.capId = setTimeout(() => {
      if (!session.finished && !session.stopRequested) stopRecording(recorderRef, setPhase, false);
    }, MAX_RECORD_SECONDS * 1000);
  } catch {
    session.error = 'start';
    finishRecorderSession(session, recorderRef, setPhase);
    toast({ message: copy.startFailed, tone: 'error' });
  }
}

function stopRecording(
  recorderRef: RefObject<RecorderSession | null>,
  setPhase: StateSetter<Phase>,
  confirmed: boolean,
) {
  const session = recorderRef.current;
  if (!session || session.stopRequested) return;
  session.stopRequested = true;
  session.confirmed = confirmed;
  setPhase('processing');
  try {
    if (session.recorder && session.recorder.state !== 'inactive') session.recorder.stop();
    else finishRecorderSession(session, recorderRef, setPhase);
  } catch {
    finishRecorderSession(session, recorderRef, setPhase);
  }
}

function cancelRecording(
  recorderRef: RefObject<RecorderSession | null>,
  composer: RefObject<HTMLFormElement | null>,
  setPhase: StateSetter<Phase>,
) {
  const session = recorderRef.current;
  if (!session) return;
  session.discard = true;
  session.stopRequested = true;
  if (session.capId) clearTimeout(session.capId);
  try {
    if (session.recorder && session.recorder.state !== 'inactive') session.recorder.stop();
    else {
      setComposerText(composer.current, session.base.trim());
      finishRecorderSession(session, recorderRef, setPhase);
    }
  } catch {
    finishRecorderSession(session, recorderRef, setPhase);
  }
}

function VoiceWaveform({
  stream,
  processing,
}: Readonly<{ stream: MediaStream | null; processing: boolean }>) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx2d = canvas?.getContext('2d');
    if (!canvas || !ctx2d) return undefined;
    let audioCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let bins: Uint8Array<ArrayBuffer> | null = null;
    if (stream && !processing) {
      try {
        audioCtx = new AudioContext();
        /* The context can start suspended when the effect runs outside the
           activating gesture; resume is unconditional and cheap. */
        if (audioCtx.state === 'suspended') void audioCtx.resume().catch(() => {});
        const source = audioCtx.createMediaStreamSource(stream);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 2048;
        source.connect(analyser);
        bins = new Uint8Array(analyser.fftSize);
      } catch {
        /* empty-catch: intentional — keep the quiet baseline when audio samples are unavailable */
      }
    }
    // Each dot represents one interval of microphone history, newest on the right.
    const history: number[] = [];
    const draw = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx2d.clearRect(0, 0, width, height);
      ctx2d.fillStyle = getComputedStyle(canvas).color;
      const count = Math.floor(width / 5);
      for (let i = 0; i < count; i++) {
        const h = 2 + (history.at(-1 - i) ?? 0) * (height - 2);
        ctx2d.beginPath();
        ctx2d.roundRect(width - 4 - i * 5, (height - h) / 2, 2, h, 1);
        ctx2d.fill();
      }
    };
    const resize = new ResizeObserver(draw);
    resize.observe(canvas);
    const timer =
      analyser && bins
        ? window.setInterval(() => {
            let energy = 0;
            analyser.getByteTimeDomainData(bins);
            for (const sample of bins) energy += ((sample - 128) / 128) ** 2;
            const rms = Math.sqrt(energy / bins.length);
            history.push(Math.min(1, Math.max(0, rms - 0.008) * 7));
            if (history.length > canvas.clientWidth / 5) history.shift();
            draw();
          }, 45)
        : undefined;
    return () => {
      resize.disconnect();
      window.clearInterval(timer);
      if (audioCtx) void audioCtx.close().catch(() => {});
    };
  }, [stream, processing]);
  return <canvas ref={canvasRef} className={styles.voiceCanvas} aria-hidden />;
}

export function DictationButton({
  composer,
  onSend,
  voiceShortcut = false,
}: Readonly<{
  onSend?: (text: string) => void;
  composer: RefObject<HTMLFormElement | null>;
  voiceShortcut?: boolean;
}>) {
  const t = useLanguage();
  const language = usePreferences((state) => state.language);
  /* The saved voice-language preference wins; "auto" follows the UI language. */
  const voiceLanguage = useAccount().data?.preferences?.voiceLanguage;
  const recognitionLang = dictationLanguage(voiceLanguage, language);
  const [phase, setPhase] = useState<Phase>('idle');
  const [liveStream, setLiveStream] = useState<MediaStream | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const recorderRef = useRef<RecorderSession | null>(null);
  const [unavailable] = useState<Unavailable>(() => unavailableReason());
  const pending = useRef<AbortController | null>(null);

  // Resolve capabilities without asking for microphone access, so a browser
  // fallback can start synchronously in the user's tap on mobile.
  useEffect(() => {
    if (!unavailable && mediaRecorderSupported()) void probeServerStt();
    return () => pending.current?.abort();
  }, [unavailable]);

  /* The voice bar replaces the composer control row while a clip is open;
     the attribute drives that layout without React re-rendering the form. */
  useEffect(() => {
    const root = composer.current;
    if (!root) return undefined;
    if (phase !== 'idle') root.setAttribute('data-voice', '');
    else root.removeAttribute('data-voice');
    return () => root.removeAttribute('data-voice');
  }, [phase, composer]);

  useEffect(() => {
    if (phase === 'idle' || phase === 'review') setLiveStream(null);
  }, [phase]);

  useEffect(
    () => () => {
      const session = sessionRef.current;
      if (session?.stopFallbackId) clearTimeout(session.stopFallbackId);
      if (session) {
        session.discard = true;
        session.finished = true;
        session.recognition?.abort();
      }
      const recorderSession = recorderRef.current;
      if (recorderSession) {
        recorderSession.discard = true;
        recorderSession.finished = true;
        recorderSession.clip = undefined;
        recorderSession.chunks = [];
        if (recorderSession.capId) clearTimeout(recorderSession.capId);
        try {
          if (recorderSession.recorder && recorderSession.recorder.state !== 'inactive')
            recorderSession.recorder.stop();
        } catch {
          /* empty-catch: intentional — the recognition or recorder is already closed */
        }
        releaseStream(recorderSession);
      }
    },
    [],
  );

  const copy: DictationCopy = {
    requiresHttps: t({
      en: 'Voice input requires a secure (HTTPS) connection.',
      zh: '语音输入需要安全的 HTTPS 连接。',
    }),
    unsupported: t({
      en: 'This browser does not support dictation. Try the keyboard voice input instead.',
      zh: '当前浏览器不支持听写，请使用键盘语音输入。',
    }),
    denied: t({
      en: 'Dictation unavailable. Allow microphone access for this site in the browser settings.',
      zh: '语音输入不可用，请在浏览器设置中允许此网站使用麦克风。',
    }),
    serviceNotAllowed: t({
      en: 'Speech recognition is unavailable. Check the system dictation settings or try another browser.',
      zh: '浏览器语音识别不可用，请检查系统听写设置或更换浏览器。',
    }),
    audioCapture: t({
      en: 'No microphone audio is available. Check the input device and close other apps using it.',
      zh: '无法获取麦克风声音，请检查输入设备并关闭可能占用麦克风的应用。',
    }),
    network: t({
      en: 'Could not reach the browser’s speech service. Check the connection and try again.',
      zh: '无法连接浏览器的语音识别服务，请检查网络后重试。',
    }),
    languageUnsupported: t({
      en: 'The browser cannot recognize this language. Choose another dictation language.',
      zh: '浏览器不支持识别当前语言，请更换语音输入语言。',
    }),
    noSpeech: t({ en: 'No speech detected.', zh: '没有检测到语音。' }),
    startFailed: t({
      en: 'Voice input could not start. Please try again.',
      zh: '语音输入启动失败，请重试。',
    }),
    transcribeFailed: t({
      en: 'Transcription failed. Please try again.',
      zh: '语音识别失败，请重试。',
    }),
    serverUnavailable: t({
      en: 'Transcription is unavailable on this server; browser dictation will be used next time.',
      zh: '服务器语音识别不可用，下次将使用浏览器听写。',
    }),
  };

  const finish: FinishSession = (session) => finishSession(session, sessionRef, setPhase, copy);
  const startBrowser = () =>
    startDictation({
      unavailable,
      copy,
      composer,
      recognitionLang,
      sessionRef,
      setPhase,
      finish,
    });
  /* The server engine is preferred whenever the provider can transcribe;
     the browser engine covers self-hosted installs without one. MediaRecorder
     support is a hard requirement — without it the browser engine is all
     there is. */
  /* Voice-mode starts flag the fresh session so its transcript sends instead
     of docking. The refs only populate inside the start calls, so the wiring
     reads them afterwards in a scope the control-flow narrowing cannot poison. */
  const wireVoiceSend = () => {
    if (!onSend) return;
    const session = recorderRef.current ?? sessionRef.current;
    if (session) session.onSend = onSend;
  };
  const start = async (voiceMode = false) => {
    if (pending.current || sessionRef.current || recorderRef.current) return;
    const canRecord = !unavailable && mediaRecorderSupported();
    if (!canRecord || serverSttState === 'unavailable') {
      // A manual retry may refresh stale provider availability. Do not
      // await it before starting Web Speech: mobile browsers need this tap.
      if (canRecord) void probeServerStt(true);
      startBrowser();
      if (voiceMode) wireVoiceSend();
      return;
    }
    const request = new AbortController();
    pending.current = request;
    setPhase('processing');
    try {
      const state = serverSttState === 'available' ? 'available' : await probeServerStt();
      if (request.signal.aborted) return;
      if (state !== 'available') {
        setPhase('idle');
        startBrowser();
        if (voiceMode) wireVoiceSend();
        return;
      }
      await startRecording({
        copy,
        composer,
        language: recognitionLang,
        recorderRef,
        setPhase,
        setLiveStream,
        signal: request.signal,
      });
      if (voiceMode) wireVoiceSend();
    } finally {
      if (pending.current === request) pending.current = null;
    }
  };
  const stop = () => {
    const recorderSession = recorderRef.current;
    if (recorderSession?.clip) {
      void submitRecording(recorderSession, {
        composer,
        language: recognitionLang,
        copy,
        recorderRef,
        setPhase,
      });
    } else if (recorderSession) {
      stopRecording(recorderRef, setPhase, true);
    } else {
      stopDictation(sessionRef, setPhase, finish);
    }
  };
  const send = () => {
    const session = recorderRef.current ?? sessionRef.current;
    if (!session || session.finished || session.discard) return;
    session.onSend = onSend;
    stop();
  };
  const cancel = () => {
    if (pending.current) {
      pending.current.abort();
      pending.current = null;
      setPhase('idle');
    } else if (recorderRef.current) cancelRecording(recorderRef, composer, setPhase);
    else cancelDictation(sessionRef, composer, finish);
  };

  if (phase === 'idle') {
    const label = t({ en: 'Dictate', zh: '语音输入' });
    return (
      <>
        <Button
          type="button"
          variant="ghost"
          color="secondary"
          size="md"
          iconSize="sm"
          uniform
          pill
          className={styles.dictationButton}
          data-dictation-trigger
          aria-label={label}
          title={label}
          onClick={() => void start()}
        >
          <ComposerMicIcon />
        </Button>
        {voiceShortcut && (
          <Button
            type="button"
            color="primary"
            size="lg"
            uniform
            pill
            className={`${styles.sendButton} ${styles.voiceShortcut}`}
            data-voice-shortcut
            aria-label={t({ en: 'Dictate and send', zh: '语音输入并发送' })}
            title={t({ en: 'Dictate and send', zh: '语音输入并发送' })}
            onClick={() => void start(true)}
          >
            <WaveformIcon size={20} data-no-autosize />
          </Button>
        )}
      </>
    );
  }

  const processing = phase === 'processing';
  const review = phase === 'review';
  const confirm = t({ en: 'Transcribe recording', zh: '转写录音' });
  const stopLabel = review ? confirm : t({ en: 'Stop and transcribe', zh: '停止并转写' });
  const sendLabel = t({ en: 'Transcribe and send', zh: '转写并发送' });
  return (
    <div
      className={styles.voiceBar}
      role="group"
      aria-label={
        review
          ? t({ en: 'Review recording', zh: '确认录音' })
          : processing
            ? t({ en: 'Processing voice input', zh: '正在处理语音' })
            : t({ en: 'Recording voice input', zh: '正在录音' })
      }
    >
      <Button
        type="button"
        variant="ghost"
        color="secondary"
        size="md"
        iconSize="sm"
        uniform
        pill
        className={styles.voiceBarButton}
        aria-label={t({ en: 'Cancel voice input', zh: '取消语音输入' })}
        title={t({ en: 'Cancel voice input', zh: '取消语音输入' })}
        onClick={cancel}
      >
        <XmarkIcon />
      </Button>
      {review ? (
        <span role="status" className={styles.voiceReview}>
          {t({
            en: 'Recording stopped. Confirm to transcribe.',
            zh: '录音已停止，确认后转写。',
          })}
        </span>
      ) : (
        <VoiceWaveform stream={liveStream} processing={processing} />
      )}
      {processing ? (
        <span className={styles.voiceBarPending} aria-hidden>
          <Spinner size={18} />
        </span>
      ) : (
        <>
          <Button
            type="button"
            variant="ghost"
            color="secondary"
            size="md"
            uniform
            pill
            className={styles.voiceBarButton}
            aria-label={stopLabel}
            title={stopLabel}
            onClick={stop}
          >
            {review ? <CheckIcon /> : <StopIcon />}
          </Button>
          {onSend && (
            <Button
              type="button"
              color="primary"
              size="md"
              uniform
              pill
              className={styles.voiceBarConfirm}
              aria-label={sendLabel}
              title={sendLabel}
              onClick={send}
            >
              <ArrowUpIcon />
            </Button>
          )}
        </>
      )}
    </div>
  );
}
