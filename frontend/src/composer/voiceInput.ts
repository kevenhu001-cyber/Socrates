import type {
  VoiceSession,
  SpeechRecognitionRuntime,
  SpeechResultEvent,
} from '../types/speechRuntime.ts';
import { getComposerMarkdown, insertComposerText } from './controller.ts';
import { showToast } from '../ui/toast.js';
import { reportSwallow } from '../util/reportSwallow.ts';
import { t } from '../i18n/index.ts';
import { useVoiceInputStore } from './voiceInput.store.ts';

let activeSession: VoiceSession | null = null;

function speechRecognitionConstructor() {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionRuntime;
    webkitSpeechRecognition?: new () => SpeechRecognitionRuntime;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function copy(key: string, english: string, chinese: string) {
  try {
    const translated = t(key);
    if (translated && translated !== key) return translated;
  } catch (error) {
    reportSwallow(error, 'legacy/voiceInput.ts:16');
  }
  return document.documentElement.lang === 'zh' ? chinese : english;
}

function notify(message: unknown) {
  showToast(message);
}

function updateRecordingTimer(session: VoiceSession) {
  const elapsed = session.startedAt
    ? Math.max(0, Math.floor((performance.now() - session.startedAt) / 1000))
    : 0;
  useVoiceInputStore.getState().setElapsedSeconds(elapsed);
}

function updateLiveTranscript(session: VoiceSession) {
  const value = `${session.finalTranscript} ${session.interimTranscript}`.trim();
  useVoiceInputStore.getState().setTranscript(value);
}

function startTimer(session: VoiceSession) {
  session.startedAt = performance.now();
  updateRecordingTimer(session);
  session.timerId = setInterval(function () {
    updateRecordingTimer(session);
  }, 250);
}

function setSessionError(session: VoiceSession, error: string) {
  session.error = error || 'unknown';
}

function insertFinalTranscript(session: VoiceSession, transcript: string) {
  if (!transcript || session.inserted || session.discard) return;
  session.inserted = true;
  const existing = getComposerMarkdown(session.surface as 'topic' | 'chat').trim();
  insertComposerText(session.surface as 'topic' | 'chat', `${existing ? ' ' : ''}${transcript}`);
}

async function microphoneIsDenied(): Promise<boolean> {
  try {
    // Only diagnose after an error; don't gate start on an optional browser API.
    const doc = document as Document & {
      permissionsPolicy?: { allowsFeature(name: string): boolean };
      featurePolicy?: { allowsFeature(name: string): boolean };
    };
    const policy = doc.permissionsPolicy || doc.featurePolicy;
    if (policy && !policy.allowsFeature('microphone')) return false;
    const permission = await navigator.permissions?.query({ name: 'microphone' });
    return permission?.state === 'denied';
  } catch (error) {
    reportSwallow(error, 'composer/voiceInput.microphonePermission', 'expected');
    return false;
  }
}

async function notifyFinishedSession(session: VoiceSession, transcript: string) {
  if (session.discard || transcript || !session.error || session.error === 'aborted') return;
  let code = session.error;
  if (code === 'not-allowed') {
    const denied = await microphoneIsDenied();
    if (activeSession) return;
    // Some engines use not-allowed for OS speech settings, not the site mic.
    code = denied ? 'mic-denied' : 'service-not-allowed';
  }
  switch (code) {
    case 'mic-denied':
      notify(
        copy(
          'voice.permission',
          'Allow microphone access for this site to use voice input.',
          '请在浏览器设置中允许此网站使用麦克风。',
        ),
      );
      break;
    case 'service-not-allowed':
      notify(
        copy(
          'voice.serviceUnavailable',
          'Speech recognition is unavailable. Try a full browser and check system dictation settings.',
          '浏览器语音识别不可用。请用系统浏览器打开，并检查系统听写设置。',
        ),
      );
      break;
    case 'audio-capture':
      notify(
        copy(
          'voice.audioCapture',
          'No microphone audio is available. Check the input device and close other apps using it.',
          '无法获取麦克风声音。请检查输入设备，并关闭可能占用麦克风的应用。',
        ),
      );
      break;
    case 'network':
      notify(
        copy(
          'voice.network',
          'Could not reach the browser’s speech service. Check your connection and try again.',
          '无法连接浏览器的语音识别服务，请检查网络后重试。',
        ),
      );
      break;
    case 'language-not-supported':
      notify(
        copy(
          'voice.languageUnavailable',
          'The browser cannot recognize this language. Choose another dictation language.',
          '浏览器不支持识别当前语言。请更改语音输入语言。',
        ),
      );
      break;
    case 'no-speech':
      if (!session.stopRequested) {
        notify(copy('voice.noSpeech', 'No speech detected.', '没有检测到语音。'));
      }
      break;
    default:
      notify(
        copy(
          'voice.error',
          'Voice input could not start. Please try again.',
          '语音输入启动失败，请重试。',
        ),
      );
  }
}

function finishSession(session: VoiceSession) {
  if (!session || session.finished) return;
  session.finished = true;

  if (session.timerId) clearInterval(session.timerId);
  if (session.stopFallbackId) clearTimeout(session.stopFallbackId);

  useVoiceInputStore.getState().reset();
  if (activeSession === session) activeSession = null;

  const transcript = session.finalTranscript.trim();
  insertFinalTranscript(session, transcript);
  void notifyFinishedSession(session, transcript);
}

function collectRecognitionResult(session: VoiceSession, event: SpeechResultEvent) {
  const results = event && event.results ? event.results : [];
  const finalParts: string[] = [];
  const interimParts: string[] = [];
  for (let index = 0; index < results.length; index += 1) {
    const result = results[index];
    const text = result && result[0] && result[0].transcript ? result[0].transcript : '';
    if (!text) continue;
    if (result.isFinal) finalParts.push(text);
    else interimParts.push(text);
  }
  session.finalTranscript = finalParts.join(' ').trim();
  session.interimTranscript = interimParts.join(' ').trim();
  updateLiveTranscript(session);
}

function wireRecognition(session: VoiceSession, recognition: SpeechRecognitionRuntime) {
  session.recognition = recognition;
  let voiceLanguage = 'auto';
  try {
    voiceLanguage = localStorage.getItem('socrates-voice-language') || 'auto';
  } catch (error) {
    reportSwallow(error, 'legacy/voiceInput.ts:331', 'expected');
  }
  recognition.lang =
    voiceLanguage === 'auto'
      ? document.documentElement.lang || navigator.language || 'en-US'
      : voiceLanguage;
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  recognition.onstart = function () {
    if (session.finished || session.stopRequested) return;
    if (session.startedAt === 0) startTimer(session);
    useVoiceInputStore
      .getState()
      .setPhase('listening', copy('voice.listening', 'Listening…', '正在聆听…'));
  };
  recognition.onresult = function (event: SpeechResultEvent) {
    if (!session.finished && !session.discard) collectRecognitionResult(session, event);
  };
  recognition.onspeechstart = function () {
    if (!session.finished) useVoiceInputStore.getState().setSpeaking(true);
  };
  recognition.onspeechend = function () {
    if (!session.finished) useVoiceInputStore.getState().setSpeaking(false);
  };
  recognition.onerror = function (event: { error: string }) {
    if (session.finished) return;
    setSessionError(session, event && event.error);
    // WebViews may not dispatch end after refusing recognition.
    finishSession(session);
  };
  recognition.onend = function () {
    finishSession(session);
  };
}

function startSpeechInput(surface: VoiceSession['surface']) {
  const Recognition = speechRecognitionConstructor();
  if (!Recognition) {
    notify(
      copy(
        'voice.unsupported',
        'Voice input is not supported in this browser.',
        '当前浏览器不支持语音输入。',
      ),
    );
    return;
  }

  const session: VoiceSession = {
    surface,
    timerId: 0,
    stopFallbackId: 0,
    startedAt: 0,
    recognition: null,
    finalTranscript: '',
    interimTranscript: '',
    error: '',
    stopRequested: false,
    stopping: false,
    inserted: false,
    discard: false,
    finished: false,
  };
  activeSession = session;
  useVoiceInputStore.getState().begin(surface, copy('voice.listening', 'Listening…', '正在聆听…'));

  try {
    // The browser recognizer owns the microphone. Starting in this same click
    // preserves user activation and avoids a second capture competing for it.
    const recognition = new Recognition();
    wireRecognition(session, recognition);
    recognition.start();
  } catch (error) {
    const name = error && typeof error === 'object' && 'name' in error ? error.name : '';
    const code =
      name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError'
        ? 'not-allowed'
        : name === 'NotFoundError' || name === 'NotReadableError'
          ? 'audio-capture'
          : 'unknown';
    setSessionError(session, code);
    finishSession(session);
  }
}

function abortAndFinish(session: VoiceSession) {
  try {
    session.recognition?.abort();
  } catch (error) {
    reportSwallow(error, 'composer/voiceInput.abort', 'expected');
  }
  finishSession(session);
}

export function stopSpeechInput() {
  const session = activeSession;
  if (!session) return false;
  if (session.stopping) return true;

  session.stopRequested = true;
  session.stopping = true;
  useVoiceInputStore
    .getState()
    .setPhase('processing', copy('voice.processing', 'Processing voice input…', '正在处理语音…'));
  if (!session.recognition) {
    finishSession(session);
    return true;
  }

  try {
    session.stopFallbackId = setTimeout(() => abortAndFinish(session), 2500);
    session.recognition.stop();
  } catch (_) {
    abortAndFinish(session);
  }
  return true;
}

/* Discard path — abort() drops pending recognition results instead of
   committing them, so nothing reaches the composer. finishSession still
   runs cleanup through the same onend/fallback path as a normal stop.
   A cancel may arrive while a normal stop is already waiting for onend;
   in that case it overrides the pending stop instead of being ignored. */
export function cancelSpeechInput() {
  const session = activeSession;
  if (!session) return false;

  session.discard = true;
  session.stopRequested = true;
  session.stopping = true;
  if (session.stopFallbackId) clearTimeout(session.stopFallbackId);
  if (!session.recognition) {
    finishSession(session);
    return true;
  }

  try {
    session.stopFallbackId = setTimeout(() => finishSession(session), 1500);
    session.recognition.abort();
  } catch (_) {
    finishSession(session);
  }
  return true;
}

export function toggleSpeechInput(surface: string) {
  if (activeSession) {
    /* While the recognizer is flushing its final result the same button is
       the cancel affordance, matching the reference's transcribing state. */
    if (useVoiceInputStore.getState().phase === 'processing') {
      cancelSpeechInput();
    } else {
      stopSpeechInput();
    }
    return;
  }
  const nextSurface = surface === 'chat' ? 'chat' : 'topic';
  startSpeechInput(nextSurface);
}
