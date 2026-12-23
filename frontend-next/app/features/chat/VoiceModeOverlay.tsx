import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAui } from '@assistant-ui/react';
import { useLanguage, usePreferences } from '../../lib/language';
import { toast } from '../../ui/toast';
import { ComposerMicIcon, StopIcon, XmarkIcon } from '../../ui/icons';
import {
  speakCloud,
  speakPlatform,
  startRecording,
  transcribe,
  voiceCaptureSupported,
  type RecorderHandle,
} from './voiceEngine';
import styles from './chat.module.css';

/* Realtime voice conversation mode: a half-duplex loop over the same
   session the transcript shows — listen, transcribe, send, wait for the
   answer, speak it, listen again. The heavy lifting (server STT/TTS
   proxies) already exists for dictation and read-aloud; this overlay is
   the orchestration. Half-duplex is deliberate: full barge-in needs
   echo-cancellation tuning the WebAudio stack cannot guarantee across
   devices, so interruption is explicit — tap the mic while it speaks. */

type Phase = 'starting' | 'listening' | 'transcribing' | 'thinking' | 'speaking';

function threadReplyText(aui: ReturnType<typeof useAui>): string {
  const last = aui.thread.getState().messages.at(-1);
  if (!last || last.role !== 'assistant') return '';
  const content = last.content as unknown;
  if (!Array.isArray(content)) return '';
  return content
    .map((part) =>
      part && typeof part === 'object' && (part as { type?: string }).type === 'text'
        ? ((part as { text?: string }).text ?? '')
        : '',
    )
    .join('\n')
    .trim();
}

export function VoiceModeOverlay({
  onClose,
  userId,
  draftKey,
}: {
  onClose(): void;
  userId: string;
  draftKey: string;
}) {
  const t = useLanguage();
  const language = usePreferences((state) => state.language);
  const aui = useAui();
  const [phase, setPhase] = useState<Phase>('starting');
  const [level, setLevel] = useState(0);
  const [hint, setHint] = useState('');
  const [exchange, setExchange] = useState<{ user: string; assistant: string }>({
    user: '',
    assistant: '',
  });
  const dead = useRef(false);
  const recorderRef = useRef<RecorderHandle | null>(null);
  const cancelSpeechRef = useRef<(() => void) | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const phaseRef = useRef<Phase>('starting');
  phaseRef.current = phase;

  const setPhaseBoth = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  /* Focus returns to whatever opened the overlay (the composer voice entry)
     when it unmounts — the keyboard contract for any modal dismissal. */
  const returnFocusRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    return () => {
      const back = returnFocusRef.current;
      if (back && document.contains(back)) back.focus();
    };
  }, []);

  /* Modal keyboard contract: initial focus inside the dialog, Tab cycles
     the three controls, Escape exits — the same expectations any aria-modal
     dialog carries. */
  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    const focusables = () =>
      Array.from(
        overlay.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"]'),
      );
    (overlay.querySelector<HTMLElement>('button') ?? overlay).focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (event.shiftKey && (!active || active === first || !overlay.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!active || active === last || !overlay.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  /* The draft key transitions when the first voice turn of a fresh chat
     adopts its session ('new' → the session id) without remounting this
     overlay. The stash follows the key, or a reload would look it up under
     the new key and miss. */
  const stashKeyRef = useRef(`socrates-voice-parked-draft:${userId}:${draftKey}`);
  useEffect(() => {
    const next = `socrates-voice-parked-draft:${userId}:${draftKey}`;
    if (next === stashKeyRef.current) return;
    try {
      const parked = localStorage.getItem(stashKeyRef.current);
      if (parked != null) {
        localStorage.setItem(next, parked);
        localStorage.removeItem(stashKeyRef.current);
      }
    } catch {
      /* empty-catch: intentional — the stash is best-effort */
    }
    stashKeyRef.current = next;
  }, [draftKey, userId]);

  /* The whole loop lives in one procedural effect so cancellation is a
     single flag flip plus per-stage aborts; every stage re-checks liveness
     instead of trusting that a slower stage noticed first. */
  useEffect(() => {
    dead.current = false;
    const controller = new AbortController();
    abortRef.current = controller;
    /* Voice turns overwrite the composer on every send; a draft typed before
       entering voice mode is the user's text, so it is parked and restored
       on exit rather than clobbered. */
    const parkedDraft = aui.composer.getState().text;
    if (parkedDraft) {
      try {
        localStorage.setItem(`socrates-voice-parked-draft:${userId}:${draftKey}`, parkedDraft);
      } catch {
        /* empty-catch: intentional — storage may be full or blocked; the
           in-memory copy still covers the normal exit path */
      }
    }

    const waitForReply = async (priorId: string | undefined): Promise<string> => {
      /* The send below is synchronous in the composer but the thread takes
         a tick to flip running; settle before watching for the end. The new
         answer must be a message created after the send — without the id
         check, a conversation that already ended in an assistant reply would
         read the previous turn's text back as this turn's answer. */
      await new Promise((resolve) => window.setTimeout(resolve, 600));
      for (let elapsed = 0; elapsed < 180_000; elapsed += 300) {
        if (dead.current) return '';
        const state = aui.thread.getState();
        const last = state.messages.at(-1);
        if (
          !state.isRunning &&
          last?.role === 'assistant' &&
          last.id !== priorId &&
          last.status?.type !== 'running' &&
          last.status?.type !== 'incomplete'
        ) {
          return threadReplyText(aui);
        }
        await new Promise((resolve) => window.setTimeout(resolve, 300));
      }
      return '';
    };

    const speak = async (text: string): Promise<void> => {
      const speechAbort = new AbortController();
      const kill = () => speechAbort.abort();
      cancelSpeechRef.current = kill;
      try {
        const cloud = await speakCloud(text, language, speechAbort.signal);
        if (!cloud && !dead.current) {
          /* No voice provider configured: the platform engine takes over.
             It exposes no abort signal, so the cancel callback is stored. */
          await new Promise<void>((resolve) => {
            const cancel = speakPlatform(text, language, resolve);
            cancelSpeechRef.current = () => {
              cancel();
              resolve();
            };
          });
        }
      } finally {
        cancelSpeechRef.current = null;
      }
    };

    const loop = async () => {
      while (!dead.current) {
        setPhaseBoth('listening');
        setHint('');
        let recorder: RecorderHandle;
        try {
          recorder = await startRecording();
        } catch {
          if (!dead.current) {
            toast({
              message: t({
                en: 'Microphone unavailable — check permission and try again.',
                zh: '麦克风不可用——请检查权限后重试。',
              }),
              tone: 'error',
            });
            onClose();
          }
          return;
        }
        if (dead.current) {
          recorder.cancel();
          return;
        }
        recorderRef.current = recorder;
        const blob = await recorder.finished;
        recorderRef.current = null;
        if (dead.current) return;
        if (!blob) continue;

        setPhaseBoth('transcribing');
        let text = '';
        let unavailable = false;
        try {
          text = await transcribe(blob, language, controller.signal);
        } catch (error) {
          /* empty-catch: intentional — an unrecognized take simply re-listens;
             but a missing transcription provider (501/404) means voice mode
             can never send a turn, so it exits instead of looping forever. */
          unavailable = error instanceof Error && /stt_(501|404)/.test(error.message);
        }
        if (dead.current) return;
        if (unavailable) {
          toast({
            message: t({
              en: 'Voice transcription is not configured on this server.',
              zh: '此服务器未配置语音转写。',
            }),
            tone: 'error',
          });
          onClose();
          return;
        }
        if (!text) {
          setHint(t({ en: 'Did not catch that — try again.', zh: '没听清——再说一次。' }));
          continue;
        }
        setExchange((prev) => ({ ...prev, user: text, assistant: '' }));

        setPhaseBoth('thinking');
        aui.composer.setText(text);
        if (!aui.composer.getState().canSend || aui.thread.getState().isSendDisabled) {
          setHint(t({ en: 'Cannot send right now — try again.', zh: '现在无法发送——请重试。' }));
          continue;
        }
        const priorId = aui.thread.getState().messages.at(-1)?.id;
        aui.composer.send();
        const reply = await waitForReply(priorId);
        if (dead.current) return;
        if (!reply) {
          setHint(t({ en: 'No answer came back — try again.', zh: '没有收到回复——请重试。' }));
          continue;
        }
        setExchange((prev) => ({ ...prev, assistant: reply }));

        setPhaseBoth('speaking');
        await speak(reply);
        /* Whether the reply finished or was cut short by the mic tap, the
           loop simply listens again — an interrupted answer is context the
           user already heard partially. */
      }
    };
    void loop();

    return () => {
      dead.current = true;
      controller.abort();
      recorderRef.current?.cancel();
      cancelSpeechRef.current?.();
      if (parkedDraft) {
        aui.composer.setText(parkedDraft);
        try {
          localStorage.removeItem(stashKeyRef.current);
        } catch {
          /* empty-catch: intentional — the stash is best-effort */
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the loop owns the overlay's lifetime
  }, []);

  /* Mic level meter for the waveform: cheap interval rather than rAF so a
     hidden tab does not spin frames. */
  useEffect(() => {
    if (phase !== 'listening') {
      setLevel(0);
      return;
    }
    const id = window.setInterval(() => {
      setLevel(recorderRef.current?.level() ?? 0);
    }, 100);
    return () => window.clearInterval(id);
  }, [phase]);

  const tapMic = () => {
    if (phaseRef.current === 'speaking') {
      /* Interrupt the answer and listen immediately — the barge-in path. */
      cancelSpeechRef.current?.();
    } else if (phaseRef.current === 'listening') {
      recorderRef.current?.stop();
    }
  };

  const close = () => {
    dead.current = true;
    recorderRef.current?.cancel();
    cancelSpeechRef.current?.();
    onClose();
  };

  const statusText = {
    starting: t({ en: 'Starting the microphone…', zh: '正在启动麦克风…' }),
    listening: hint || t({ en: 'Listening — speak, pause to send.', zh: '正在聆听——说话，停顿即发送。' }),
    transcribing: t({ en: 'Transcribing…', zh: '正在识别…' }),
    thinking: t({ en: 'Thinking…', zh: '正在思考…' }),
    speaking: t({ en: 'Speaking — tap the mic to interrupt.', zh: '正在播报——点麦克风可打断。' }),
  }[phase];

  /* Rendered through a portal: the composer footer uses backdrop filtering,
     which makes it the containing block for fixed descendants and would clip
     the overlay to the footer strip. */
  return createPortal(
    <div ref={overlayRef} className={styles.voiceOverlay} role="dialog" aria-modal="true" aria-label={t({ en: 'Voice conversation', zh: '语音对话' })}>
      <button
        type="button"
        className={styles.voiceClose}
        onClick={close}
        aria-label={t({ en: 'Leave voice mode', zh: '退出语音模式' })}
      >
        <XmarkIcon size={20} data-no-autosize />
      </button>

      <div className={styles.voiceTranscript}>
        {exchange.user ? <p className={styles.voiceUserLine}>{exchange.user}</p> : null}
        {exchange.assistant ? (
          <p className={styles.voiceAssistantLine}>{exchange.assistant}</p>
        ) : null}
      </div>

      <div className={styles.voiceStage}>
        <div
          className={`${styles.voiceWave} ${phase === 'listening' ? styles.voiceWaveLive : ''} ${phase === 'speaking' ? styles.voiceWaveSpeaking : ''}`}
          style={{ ['--voice-level' as never]: level }}
          aria-hidden
        >
          {Array.from({ length: 5 }, (_, index) => (
            <span key={index} style={{ ['--voice-bar' as never]: index }} />
          ))}
        </div>
        <button
          type="button"
          className={`${styles.voiceMic} ${phase === 'listening' ? styles.voiceMicLive : ''}`}
          onClick={tapMic}
          aria-label={
            phase === 'speaking'
              ? t({ en: 'Interrupt and speak', zh: '打断并说话' })
              : phase === 'listening'
                ? t({ en: 'Finish speaking now', zh: '说完了' })
                : t({ en: 'Microphone', zh: '麦克风' })
          }
        >
          {phase === 'speaking' ? (
            <StopIcon size={22} data-no-autosize />
          ) : (
            <ComposerMicIcon size={26} data-no-autosize />
          )}
        </button>
        <p className={styles.voiceStatus} aria-live="polite">
          {statusText}
        </p>
      </div>
    </div>,
    document.body,
  );
}

export function voiceModeAvailable(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext !== false && voiceCaptureSupported();
}
