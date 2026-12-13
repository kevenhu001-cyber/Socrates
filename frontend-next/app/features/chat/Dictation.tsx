import { Button } from '@openai/apps-sdk-ui/components/Button';
import { createPortal } from 'react-dom';
import { toast } from '../../ui/toast';
import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { useLanguage, usePreferences } from '../../lib/language';
import { MicIcon, StopIcon, VoiceIcon, XmarkIcon } from '../../ui/icons';
import { useAccount } from '../auth/session';
import { apiResponse } from '../../lib/api';
import styles from './chat.module.css';

/* Web Speech API shapes are not in lib.dom yet; only the surface the
 * composer dictation path uses is declared here. */
interface SpeechResultLike { isFinal: boolean; length: number; 0: { transcript: string } }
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

type Phase = 'idle' | 'listening' | 'processing';
type Unavailable = 'https' | 'unsupported' | 'denied' | null;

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
  if (!recognitionConstructor() && typeof MediaRecorder === 'undefined') return 'unsupported';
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

async function microphoneIsDenied(): Promise<boolean> {
  try {
    const permission = await navigator.permissions?.query({ name: 'microphone' as PermissionName });
    return permission?.state === 'denied';
  } catch {
    return false;
  }
}

function formatClock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

interface Session {
  recognition: RecognitionLike | null;
  base: string;
  final: string;
  error: string;
  discard: boolean;
  finished: boolean;
  stopRequested: boolean;
  timerId: ReturnType<typeof setInterval> | undefined;
  stopFallbackId: ReturnType<typeof setTimeout> | undefined;
  startedAt: number;
}

/* ---------- Server transcription engine ----------
 * The browser speech engine is unreliable for a large share of clients
 * (missing in some browsers, network-blocked in some regions), so the
 * preferred engine records a MediaRecorder clip and lets the server's
 * provider transcribe it. The probe result is cached for the page
 * lifetime: provider configuration cannot change mid-session. */

type ServerStt = 'unknown' | 'available' | 'unavailable';
let serverSttState: ServerStt = 'unknown';
let serverSttProbe: Promise<ServerStt> | undefined;

function probeServerStt(): Promise<ServerStt> {
  if (serverSttState !== 'unknown') return Promise.resolve(serverSttState);
  serverSttProbe ??= apiResponse('/api/v2/stt', { method: 'GET' })
    .then((response) => {
      serverSttState = response.ok ? 'available' : 'unavailable';
      return serverSttState;
    })
    .catch(() => {
      /* A network failure says nothing about provider configuration —
         leave the state unknown so the next click probes again. */
      serverSttProbe = undefined;
      return 'unknown' as ServerStt;
    });
  return serverSttProbe;
}

function mediaRecorderSupported(): boolean {
  return typeof MediaRecorder !== 'undefined'
    && typeof navigator !== 'undefined'
    && Boolean(navigator.mediaDevices?.getUserMedia);
}

function recorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const mime of ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus']) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch { /* some engines throw on malformed probes */ }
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
  discard: boolean;
  finished: boolean;
  stopRequested: boolean;
  timerId: ReturnType<typeof setInterval> | undefined;
  capId: ReturnType<typeof setTimeout> | undefined;
  startedAt: number;
}

/* Recordings auto-commit at the cap so a forgotten open mic cannot turn
   into an unbounded transcription bill. */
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

async function notifyError(session: Session, copy: DictationCopy, setDenied: StateSetter<boolean>) {
  if (session.discard || !session.error || session.error === 'aborted') return;
  let code = session.error;
  if (code === 'not-allowed') {
    /* Some engines raise not-allowed for OS speech settings rather than the
       site microphone; only the permission probe can tell them apart. */
    code = await microphoneIsDenied() ? 'mic-denied' : 'service-not-allowed';
    if (code === 'mic-denied') setDenied(true);
  }
  const message = errorMessage(code, copy, session.stopRequested);
  if (message) toast({ message, tone: 'error' });
}

function finishSession(session: Session, sessionRef: RefObject<Session | null>, setPhase: StateSetter<Phase>,
  setSpeaking: StateSetter<boolean>, copy: DictationCopy, setDenied: StateSetter<boolean>) {
  if (session.finished) return;
  session.finished = true;
  if (session.timerId) clearInterval(session.timerId);
  if (session.stopFallbackId) clearTimeout(session.stopFallbackId);
  if (sessionRef.current === session) sessionRef.current = null;
  setPhase('idle');
  setSpeaking(false);
  void notifyError(session, copy, setDenied);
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

function wireRecognition(recognition: RecognitionLike, session: Session, root: ParentNode | null, actions: Readonly<{
  setSeconds: StateSetter<number>;
  setPhase: StateSetter<Phase>;
  setSpeaking: StateSetter<boolean>;
  setDenied: StateSetter<boolean>;
  finish: FinishSession;
}>) {
  const { setSeconds, setPhase, setSpeaking, setDenied, finish } = actions;
  recognition.onstart = () => {
    if (session.finished || session.stopRequested) return;
    session.startedAt = performance.now();
    setSeconds(0);
    session.timerId = setInterval(() => {
      setSeconds(Math.max(0, Math.floor((performance.now() - session.startedAt) / 1000)));
    }, 250);
    setPhase('listening');
  };
  recognition.onresult = (event) => {
    if (session.finished || session.discard) return;
    const parts = transcriptParts(event);
    session.final = parts.final;
    const combined = `${session.final} ${parts.interim}`.trim();
    setComposerText(root, (session.base + combined).trim());
  };
  recognition.onspeechstart = () => { if (!session.finished) setSpeaking(true); };
  recognition.onspeechend = () => { if (!session.finished) setSpeaking(false); };
  recognition.onerror = (event) => {
    if (session.finished) return;
    session.error = event?.error || 'unknown';
    if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') setDenied(true);
    /* WebViews may never dispatch end after refusing recognition. */
    finish(session);
  };
  recognition.onend = () => finish(session);
}

function startDictation({ unavailable, denied, copy, composer, recognitionLang, sessionRef, setPhase, setSeconds, setSpeaking, setDenied, finish }: Readonly<{
  unavailable: Unavailable;
  denied: boolean;
  copy: DictationCopy;
  composer: RefObject<HTMLFormElement | null>;
  recognitionLang: string;
  sessionRef: RefObject<Session | null>;
  setPhase: StateSetter<Phase>;
  setSeconds: StateSetter<number>;
  setSpeaking: StateSetter<boolean>;
  setDenied: StateSetter<boolean>;
  finish: FinishSession;
}>) {
  if (unavailable === 'https') {
    toast({ message: copy.requiresHttps, tone: 'error' });
    return;
  }
  if (unavailable === 'denied' || denied) {
    toast({ message: copy.denied, tone: 'error' });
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
    timerId: undefined,
    stopFallbackId: undefined,
    startedAt: 0,
  };
  sessionRef.current = session;

  const recognition = new Ctor();
  recognition.lang = recognitionLang;
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  session.recognition = recognition;
  wireRecognition(recognition, session, root, { setSeconds, setPhase, setSpeaking, setDenied, finish });

  try {
    /* Start inside the same click so the browser keeps user activation; a
       deferred start can lose the microphone grant entirely. */
    recognition.start();
    setPhase('listening');
  } catch {
    session.error = 'unknown';
    finish(session);
  }
}

function stopDictation(sessionRef: RefObject<Session | null>, setPhase: StateSetter<Phase>, finish: FinishSession) {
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
      try { session.recognition?.abort(); } catch { /* already closed */ }
      finish(session);
    }, 2500);
    session.recognition.stop();
  } catch {
    finish(session);
  }
}

/* Cancel discards the session and restores the composer text captured at
   start, so nothing half-recognized leaks into the draft. */
function cancelDictation(sessionRef: RefObject<Session | null>, composer: RefObject<HTMLFormElement | null>, finish: FinishSession) {
  const session = sessionRef.current;
  if (!session) return;
  session.discard = true;
  session.stopRequested = true;
  if (session.stopFallbackId) clearTimeout(session.stopFallbackId);
  setComposerText(composer.current, session.base.trim());
  try { session.recognition?.abort(); } catch { /* already closed */ }
  finish(session);
}

/* ---------- Recorder engine lifecycle ---------- */

function releaseStream(session: RecorderSession) {
  session.stream?.getTracks().forEach((track) => {
    try { track.stop(); } catch { /* already stopped */ }
  });
  session.stream = null;
}

function finishRecorderSession(session: RecorderSession, recorderRef: RefObject<RecorderSession | null>,
  setPhase: StateSetter<Phase>, setSpeaking: StateSetter<boolean>) {
  if (session.finished) return;
  session.finished = true;
  if (session.timerId) clearInterval(session.timerId);
  if (session.capId) clearTimeout(session.capId);
  releaseStream(session);
  if (recorderRef.current === session) recorderRef.current = null;
  setPhase('idle');
  setSpeaking(false);
}

async function transcribeClip(blob: Blob, mimeType: string, language: string): Promise<{ text?: string; unavailable?: boolean; error?: string }> {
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

function wireRecorder(session: RecorderSession, root: ParentNode | null, actions: Readonly<{
  composer: RefObject<HTMLFormElement | null>;
  language: string;
  copy: DictationCopy;
  recorderRef: RefObject<RecorderSession | null>;
  setSeconds: StateSetter<number>;
  setPhase: StateSetter<Phase>;
  setSpeaking: StateSetter<boolean>;
}>) {
  const { composer, language, copy, recorderRef, setSeconds, setPhase, setSpeaking } = actions;
  const recorder = session.recorder;
  if (!recorder) return;
  recorder.onstart = () => {
    if (session.finished) return;
    session.startedAt = performance.now();
    setSeconds(0);
    session.timerId = setInterval(() => {
      setSeconds(Math.max(0, Math.floor((performance.now() - session.startedAt) / 1000)));
    }, 250);
    setPhase('listening');
    setSpeaking(true);
  };
  recorder.onerror = () => {
    if (session.finished) return;
    session.error = 'capture';
    finishRecorderSession(session, recorderRef, setPhase, setSpeaking);
    toast({ message: copy.audioCapture, tone: 'error' });
  };
  recorder.onstop = async () => {
    releaseStream(session);
    if (session.finished) return;
    if (session.discard) {
      setComposerText(composer.current, session.base.trim());
      finishRecorderSession(session, recorderRef, setPhase, setSpeaking);
      return;
    }
    const blob = new Blob(session.chunks, { type: session.mimeType || 'audio/webm' });
    session.chunks = [];
    if (blob.size < 256) {
      /* An empty clip is almost always a tap-mistake; silently restore. */
      finishRecorderSession(session, recorderRef, setPhase, setSpeaking);
      return;
    }
    const result = await transcribeClip(blob, session.mimeType, language);
    if (session.discard || session.finished) return;
    if (result.unavailable) {
      serverSttState = 'unavailable';
      finishRecorderSession(session, recorderRef, setPhase, setSpeaking);
      toast({ message: copy.serverUnavailable, tone: 'error' });
      return;
    }
    if (result.text) {
      setComposerText(root, `${session.base}${result.text}`.trim());
    } else {
      toast({ message: copy.transcribeFailed, tone: 'error' });
    }
    finishRecorderSession(session, recorderRef, setPhase, setSpeaking);
  };
  recorder.ondataavailable = (event) => {
    if (event.data?.size) session.chunks.push(event.data);
  };
}

async function startRecording({ copy, composer, language, recorderRef, setPhase, setSeconds, setSpeaking, setDenied }: Readonly<{
  copy: DictationCopy;
  composer: RefObject<HTMLFormElement | null>;
  language: string;
  recorderRef: RefObject<RecorderSession | null>;
  setPhase: StateSetter<Phase>;
  setSeconds: StateSetter<number>;
  setSpeaking: StateSetter<boolean>;
  setDenied: StateSetter<boolean>;
}>) {
  const root = composer.current;
  const base = composerText(root).trim();
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    const name = (err as DOMException)?.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      setDenied(true);
      toast({ message: copy.denied, tone: 'error' });
    } else if (name === 'NotFoundError' || name === 'NotReadableError') {
      toast({ message: copy.audioCapture, tone: 'error' });
    } else {
      toast({ message: copy.startFailed, tone: 'error' });
    }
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
    timerId: undefined,
    capId: undefined,
    startedAt: 0,
  };
  recorderRef.current = session;
  try {
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    session.recorder = recorder;
    session.mimeType = recorder.mimeType || mimeType;
    wireRecorder(session, root, { composer, language, copy, recorderRef, setSeconds, setPhase, setSpeaking });
    /* A timeslice keeps data flowing so a crash mid-utterance loses at
       most a quarter second of audio. */
    recorder.start(250);
    setPhase('listening');
    session.capId = setTimeout(() => {
      if (!session.finished && !session.stopRequested) stopRecording(recorderRef, setPhase, setSpeaking);
    }, MAX_RECORD_SECONDS * 1000);
  } catch {
    session.error = 'start';
    finishRecorderSession(session, recorderRef, setPhase, setSpeaking);
    toast({ message: copy.startFailed, tone: 'error' });
  }
}

function stopRecording(recorderRef: RefObject<RecorderSession | null>, setPhase: StateSetter<Phase>, setSpeaking: StateSetter<boolean>) {
  const session = recorderRef.current;
  if (!session) return;
  session.stopRequested = true;
  setPhase('processing');
  try {
    if (session.recorder && session.recorder.state !== 'inactive') session.recorder.stop();
    else finishRecorderSession(session, recorderRef, setPhase, setSpeaking);
  } catch {
    finishRecorderSession(session, recorderRef, setPhase, setSpeaking);
  }
}

function cancelRecording(recorderRef: RefObject<RecorderSession | null>, composer: RefObject<HTMLFormElement | null>, setPhase: StateSetter<Phase>, setSpeaking: StateSetter<boolean>) {
  const session = recorderRef.current;
  if (!session) return;
  session.discard = true;
  session.stopRequested = true;
  if (session.capId) clearTimeout(session.capId);
  try {
    if (session.recorder && session.recorder.state !== 'inactive') session.recorder.stop();
    else {
      setComposerText(composer.current, session.base.trim());
      finishRecorderSession(session, recorderRef, setPhase, setSpeaking);
    }
  } catch {
    finishRecorderSession(session, recorderRef, setPhase, setSpeaking);
  }
}

function controlLabel({ unavailable, denied, processing, recording, copy, t }: Readonly<{
  unavailable: Unavailable;
  denied: boolean;
  processing: boolean;
  recording: boolean;
  copy: DictationCopy;
  t: ReturnType<typeof useLanguage>;
}>) {
  if (unavailable === 'https') return copy.requiresHttps;
  if (unavailable === 'denied' || denied) return copy.denied;
  if (processing) return t({ en: 'Cancel voice input', zh: '取消语音输入' });
  if (recording) return t({ en: 'Stop dictation', zh: '停止听写' });
  return t({ en: 'Dictate', zh: '语音输入' });
}

export function DictationButton({ header, composer }: Readonly<{
  header?: HTMLDivElement | null;
  composer: RefObject<HTMLFormElement | null>;
}>) {
  const t = useLanguage();
  const language = usePreferences((state) => state.language);
  /* The saved voice-language preference wins; "auto" follows the UI language. */
  const voiceLanguage = useAccount().data?.preferences?.voiceLanguage;
  const recognitionLang = dictationLanguage(voiceLanguage, language);
  const [phase, setPhase] = useState<Phase>('idle');
  const [seconds, setSeconds] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const [denied, setDenied] = useState(false);
  const sessionRef = useRef<Session | null>(null);
  const recorderRef = useRef<RecorderSession | null>(null);
  const [unavailable] = useState<Unavailable>(() => unavailableReason());

  useEffect(() => () => {
    const session = sessionRef.current;
    if (session?.timerId) clearInterval(session.timerId);
    if (session?.stopFallbackId) clearTimeout(session.stopFallbackId);
    session?.recognition?.abort();
    const recorderSession = recorderRef.current;
    if (recorderSession) {
      recorderSession.discard = true;
      if (recorderSession.timerId) clearInterval(recorderSession.timerId);
      if (recorderSession.capId) clearTimeout(recorderSession.capId);
      try {
        if (recorderSession.recorder && recorderSession.recorder.state !== 'inactive') recorderSession.recorder.stop();
      } catch { /* already closed */ }
      releaseStream(recorderSession);
    }
  }, []);

  const copy: DictationCopy = {
    requiresHttps: t({ en: 'Voice input requires a secure (HTTPS) connection.', zh: '语音输入需要安全的 HTTPS 连接。' }),
    unsupported: t({ en: 'This browser does not support dictation. Try the keyboard voice input instead.', zh: '当前浏览器不支持听写，请使用键盘语音输入。' }),
    denied: t({ en: 'Dictation unavailable. Allow microphone access for this site in the browser settings.', zh: '语音输入不可用，请在浏览器设置中允许此网站使用麦克风。' }),
    serviceNotAllowed: t({ en: 'Speech recognition is unavailable. Check the system dictation settings or try another browser.', zh: '浏览器语音识别不可用，请检查系统听写设置或更换浏览器。' }),
    audioCapture: t({ en: 'No microphone audio is available. Check the input device and close other apps using it.', zh: '无法获取麦克风声音，请检查输入设备并关闭可能占用麦克风的应用。' }),
    network: t({ en: 'Could not reach the browser’s speech service. Check the connection and try again.', zh: '无法连接浏览器的语音识别服务，请检查网络后重试。' }),
    languageUnsupported: t({ en: 'The browser cannot recognize this language. Choose another dictation language.', zh: '浏览器不支持识别当前语言，请更换语音输入语言。' }),
    noSpeech: t({ en: 'No speech detected.', zh: '没有检测到语音。' }),
    startFailed: t({ en: 'Voice input could not start. Please try again.', zh: '语音输入启动失败，请重试。' }),
    transcribeFailed: t({ en: 'Transcription failed. Please try again.', zh: '语音识别失败，请重试。' }),
    serverUnavailable: t({ en: 'Transcription is unavailable on this server; browser dictation will be used next time.', zh: '服务器语音识别不可用，下次将使用浏览器听写。' }),
  };

  if (unavailable === 'unsupported' && !header) return <span className={styles.dictationSlot} aria-hidden />;

  const finish: FinishSession = (session) => finishSession(session, sessionRef, setPhase, setSpeaking, copy, setDenied);
  const startBrowser = () => startDictation({
    unavailable, denied, copy, composer, recognitionLang, sessionRef, setPhase, setSeconds, setSpeaking, setDenied, finish,
  });
  /* The server engine is preferred whenever the provider can transcribe;
     the browser engine covers self-hosted installs without one. MediaRecorder
     support is a hard requirement — without it the browser engine is all
     there is. */
  const start = () => {
    if (!mediaRecorderSupported()) {
      startBrowser();
      return;
    }
    if (unavailable === 'https') {
      toast({ message: copy.requiresHttps, tone: 'error' });
      return;
    }
    void probeServerStt().then((state) => {
      if (state === 'available') {
        void startRecording({
          copy, composer, language: recognitionLang, recorderRef, setPhase, setSeconds, setSpeaking, setDenied,
        });
      } else {
        startBrowser();
      }
    });
  };
  const stop = () => {
    if (recorderRef.current) stopRecording(recorderRef, setPhase, setSpeaking);
    else stopDictation(sessionRef, setPhase, finish);
  };
  const cancel = () => {
    if (recorderRef.current) cancelRecording(recorderRef, composer, setPhase, setSpeaking);
    else cancelDictation(sessionRef, composer, finish);
  };

  function toggle() {
    if (phase === 'idle') start();
    else if (phase === 'processing') cancel();
    else stop();
  }

  const recording = phase === 'listening';
  const processing = phase === 'processing';
  const label = controlLabel({ unavailable, denied, processing, recording, copy, t });
  let glyph = <MicIcon />;
  if (processing) glyph = <XmarkIcon />;
  else if (recording) glyph = <StopIcon />;
  let headerGlyph = <StopIcon />;
  if (phase === 'idle') headerGlyph = <VoiceIcon size={24} data-no-autosize />;
  else if (processing) headerGlyph = <XmarkIcon />;
  return <>
    {header && createPortal(
      <Button data-voice variant="ghost" color="secondary" size="lg" uniform pill
        aria-pressed={phase !== 'idle'}
        aria-label={phase === 'idle' ? t({ en: 'Voice input', zh: '语音听写' }) : label} onClick={toggle}>
        {headerGlyph}
      </Button>, header)}
    {phase !== 'idle' && <output className={styles.voiceTimer} data-speaking={speaking || undefined}
      aria-label={processing
        ? t({ en: 'Processing voice input', zh: '正在处理语音' })
        : t({ en: `Recording ${seconds} seconds`, zh: `已录音 ${seconds} 秒` })}>
      <span aria-hidden className={styles.voiceDot} />
      {processing ? t({ en: 'Transcribing…', zh: '识别中…' }) : formatClock(seconds)}
    </output>}
    {/* Unavailable states stay clickable: the toast explains what is wrong,
        which a disabled control never can. */}
    <Button variant="ghost" color="secondary" size="md" iconSize="sm" uniform pill
      selected={recording}
      className={`${styles.dictationButton} ${recording ? styles.dictationRecording : ''}`}
      aria-pressed={phase !== 'idle'} aria-label={label} title={label}
      onClick={toggle}>
      {glyph}
    </Button>
  </>;
}
