import { Button } from '@openai/apps-sdk-ui/components/Button';
import { createPortal } from 'react-dom';
import { toast } from '../../ui/toast';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useLanguage, usePreferences } from '../../lib/language';
import { MicIcon, StopIcon, VoiceIcon, XmarkIcon } from '../../ui/icons';
import { useAccount } from '../auth/session';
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
  if (!recognitionConstructor()) return 'unsupported';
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

export function DictationButton({ header, composer }: {
  header?: HTMLDivElement | null;
  composer: RefObject<HTMLFormElement | null>;
}) {
  const t = useLanguage();
  const language = usePreferences((state) => state.language);
  /* The saved voice-language preference wins; "auto" follows the UI language. */
  const voiceLanguage = useAccount().data?.preferences?.voiceLanguage;
  const recognitionLang = voiceLanguage === 'zh-CN' || voiceLanguage === 'en-US'
    ? voiceLanguage
    : language === 'zh' ? 'zh-CN' : 'en-US';
  const [phase, setPhase] = useState<Phase>('idle');
  const [seconds, setSeconds] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const [denied, setDenied] = useState(false);
  const sessionRef = useRef<Session | null>(null);
  const [unavailable] = useState<Unavailable>(() => unavailableReason());

  useEffect(() => () => {
    const session = sessionRef.current;
    if (session?.timerId) clearInterval(session.timerId);
    if (session?.stopFallbackId) clearTimeout(session.stopFallbackId);
    session?.recognition?.abort();
  }, []);

  const copy = {
    requiresHttps: t({ en: 'Voice input requires a secure (HTTPS) connection.', zh: '语音输入需要安全的 HTTPS 连接。' }),
    unsupported: t({ en: 'This browser does not support dictation. Try the keyboard voice input instead.', zh: '当前浏览器不支持听写，请使用键盘语音输入。' }),
    denied: t({ en: 'Dictation unavailable. Allow microphone access for this site in the browser settings.', zh: '语音输入不可用，请在浏览器设置中允许此网站使用麦克风。' }),
    serviceNotAllowed: t({ en: 'Speech recognition is unavailable. Check the system dictation settings or try another browser.', zh: '浏览器语音识别不可用，请检查系统听写设置或更换浏览器。' }),
    audioCapture: t({ en: 'No microphone audio is available. Check the input device and close other apps using it.', zh: '无法获取麦克风声音，请检查输入设备并关闭可能占用麦克风的应用。' }),
    network: t({ en: 'Could not reach the browser’s speech service. Check the connection and try again.', zh: '无法连接浏览器的语音识别服务，请检查网络后重试。' }),
    languageUnsupported: t({ en: 'The browser cannot recognize this language. Choose another dictation language.', zh: '浏览器不支持识别当前语言，请更换语音输入语言。' }),
    noSpeech: t({ en: 'No speech detected.', zh: '没有检测到语音。' }),
    startFailed: t({ en: 'Voice input could not start. Please try again.', zh: '语音输入启动失败，请重试。' }),
  };

  if (unavailable === 'unsupported' && !header) return <span className={styles.dictationSlot} aria-hidden />;

  function finishSession(session: Session) {
    if (session.finished) return;
    session.finished = true;
    if (session.timerId) clearInterval(session.timerId);
    if (session.stopFallbackId) clearTimeout(session.stopFallbackId);
    if (sessionRef.current === session) sessionRef.current = null;
    setPhase('idle');
    setSpeaking(false);
    void notifyError(session);
  }

  async function notifyError(session: Session) {
    if (session.discard || !session.error || session.error === 'aborted') return;
    let code = session.error;
    if (code === 'not-allowed') {
      /* Some engines raise not-allowed for OS speech settings rather than the
         site microphone; only the permission probe can tell them apart. */
      code = await microphoneIsDenied() ? 'mic-denied' : 'service-not-allowed';
      if (code === 'mic-denied') setDenied(true);
    }
    const message = code === 'mic-denied' ? copy.denied
      : code === 'service-not-allowed' ? copy.serviceNotAllowed
      : code === 'audio-capture' ? copy.audioCapture
      : code === 'network' ? copy.network
      : code === 'language-not-supported' ? copy.languageUnsupported
      : code === 'no-speech' ? (session.stopRequested ? '' : copy.noSpeech)
      : copy.startFailed;
    if (message) toast({ message, tone: 'error' });
  }

  function start() {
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
      /* Collect across the whole result list rather than the delta index:
         engines re-report interim segments and an incremental read drops or
         duplicates them. */
      const finalParts: string[] = [];
      const interimParts: string[] = [];
      for (let index = 0; index < event.results.length; index++) {
        const result = event.results[index];
        const transcript = result?.[0]?.transcript ?? '';
        if (!transcript) continue;
        if (result.isFinal) finalParts.push(transcript);
        else interimParts.push(transcript);
      }
      session.final = finalParts.join(' ').trim();
      const combined = `${session.final} ${interimParts.join(' ').trim()}`.trim();
      setComposerText(root, (session.base + combined).trim());
    };
    recognition.onspeechstart = () => { if (!session.finished) setSpeaking(true); };
    recognition.onspeechend = () => { if (!session.finished) setSpeaking(false); };
    recognition.onerror = (event) => {
      if (session.finished) return;
      session.error = event?.error || 'unknown';
      if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') setDenied(true);
      /* WebViews may never dispatch end after refusing recognition. */
      finishSession(session);
    };
    recognition.onend = () => finishSession(session);

    try {
      /* Start inside the same click so the browser keeps user activation; a
         deferred start can lose the microphone grant entirely. */
      recognition.start();
      setPhase('listening');
    } catch {
      session.error = 'unknown';
      finishSession(session);
    }
  }

  function stop() {
    const session = sessionRef.current;
    if (!session) return;
    session.stopRequested = true;
    setPhase('processing');
    if (!session.recognition) {
      finishSession(session);
      return;
    }
    try {
      /* Some engines never fire end after stop; the fallback commits whatever
         transcript is already in the composer instead of hanging the UI. */
      session.stopFallbackId = setTimeout(() => {
        try { session.recognition?.abort(); } catch { /* already closed */ }
        finishSession(session);
      }, 2500);
      session.recognition.stop();
    } catch {
      finishSession(session);
    }
  }

  /* Cancel discards the session and restores the composer text captured at
     start, so nothing half-recognized leaks into the draft. */
  function cancel() {
    const session = sessionRef.current;
    if (!session) return;
    session.discard = true;
    session.stopRequested = true;
    if (session.stopFallbackId) clearTimeout(session.stopFallbackId);
    setComposerText(composer.current, session.base.trim());
    try { session.recognition?.abort(); } catch { /* already closed */ }
    finishSession(session);
  }

  function toggle() {
    if (phase === 'idle') start();
    else if (phase === 'processing') cancel();
    else stop();
  }

  const recording = phase === 'listening';
  const processing = phase === 'processing';
  const label = unavailable === 'https' ? copy.requiresHttps
    : unavailable === 'denied' || denied ? copy.denied
    : processing ? t({ en: 'Cancel voice input', zh: '取消语音输入' })
    : recording ? t({ en: 'Stop dictation', zh: '停止听写' })
    : t({ en: 'Dictate', zh: '语音输入' });
  const glyph = processing ? <XmarkIcon /> : recording ? <StopIcon /> : <MicIcon />;
  return <>
    {header && createPortal(
      <Button data-voice variant="ghost" color="secondary" size="lg" uniform pill
        aria-pressed={phase !== 'idle'}
        aria-label={phase === 'idle' ? t({ en: 'Voice input', zh: '语音听写' }) : label} onClick={toggle}>
        {phase === 'idle' ? <VoiceIcon size={24} data-no-autosize /> : processing ? <XmarkIcon /> : <StopIcon />}
      </Button>, header)}
    {phase !== 'idle' && <span className={styles.voiceTimer} data-speaking={speaking || undefined} role="status"
      aria-label={processing
        ? t({ en: 'Processing voice input', zh: '正在处理语音' })
        : t({ en: `Recording ${seconds} seconds`, zh: `已录音 ${seconds} 秒` })}>
      <span aria-hidden className={styles.voiceDot} />
      {processing ? t({ en: 'Transcribing…', zh: '识别中…' }) : formatClock(seconds)}
    </span>}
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
