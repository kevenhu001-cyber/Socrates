import { Button as HeroButton } from '@heroui/react/button';
import { useEffect, useRef, useState } from 'react';
import { useAccount } from '../auth/session';
import { useLanguage, usePreferences } from '../../lib/language';
import { StopIcon, WaveformIcon } from '../../ui/icons';
import {
  speakCloud,
  speakPlatform,
  startRecording,
  stopVoicePlayback,
  transcribe,
  voiceCaptureSupported,
  type RecorderHandle,
} from './voiceEngine';
import styles from './chat.module.css';

type VoicePhase = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking';

/* Hands-free voice conversation: listen → transcribe → send → wait → speak →
   listen again. The engine half lives in voiceEngine.ts (MediaRecorder with
   silence detection, /api/v2/stt, cloud TTS with platform fallback); this
   component owns only the loop and its visible state. */
export function VoiceModeButton({
  disabled,
  prominent,
  running,
  lastAssistantText,
  onSend,
}: Readonly<{
  disabled: boolean;
  prominent: boolean;
  running: boolean;
  lastAssistantText: () => string;
  onSend: (text: string) => void;
}>) {
  const t = useLanguage();
  const language = usePreferences((state) => state.language);
  const voiceLanguage = useAccount().data?.preferences?.voiceLanguage;
  const sttLang =
    voiceLanguage === 'zh-CN' || voiceLanguage === 'en-US'
      ? voiceLanguage
      : language === 'zh'
        ? 'zh-CN'
        : 'en-US';
  const synthLang = sttLang === 'zh-CN' ? 'zh' : 'en';

  const [supported, setSupported] = useState(false);
  const [active, setActive] = useState(false);
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const activeRef = useRef(false);
  const recorderRef = useRef<RecorderHandle | null>(null);
  const pendingReply = useRef<((text: string) => void) | null>(null);
  const sawRunning = useRef(false);
  const lastTextRef = useRef(lastAssistantText);
  lastTextRef.current = lastAssistantText;
  const onSendRef = useRef(onSend);
  onSendRef.current = onSend;
  const langRef = useRef(sttLang);
  langRef.current = sttLang;
  const synthRef = useRef(synthLang);
  synthRef.current = synthLang;

  useEffect(() => {
    setSupported(voiceCaptureSupported());
  }, []);

  /* Once the sent turn settles, hand the reply text back to the waiting loop. */
  useEffect(() => {
    if (phase !== 'thinking') {
      sawRunning.current = false;
      return;
    }
    if (running) {
      sawRunning.current = true;
      return;
    }
    if (!sawRunning.current) return;
    const resolve = pendingReply.current;
    pendingReply.current = null;
    if (!resolve) return;
    const timer = window.setTimeout(() => resolve(lastTextRef.current()), 60);
    return () => window.clearTimeout(timer);
  }, [phase, running]);

  useEffect(() => {
    if (!active) return;
    activeRef.current = true;
    const controller = new AbortController();
    let cancelled = false;

    const speak = async (text: string) => {
      const spoken = await speakCloud(text, synthRef.current, controller.signal).catch(() => false);
      if (spoken || cancelled || controller.signal.aborted) return;
      await new Promise<void>((resolve) => {
        const stop = speakPlatform(text, synthRef.current, resolve);
        controller.signal.addEventListener(
          'abort',
          () => {
            stop();
            resolve();
          },
          { once: true },
        );
      });
    };

    void (async () => {
      while (!cancelled && activeRef.current) {
        try {
          setPhase('listening');
          const recorder = await startRecording();
          if (cancelled || !activeRef.current) {
            recorder.cancel();
            break;
          }
          recorderRef.current = recorder;
          const blob = await recorder.finished;
          recorderRef.current = null;
          if (cancelled || !activeRef.current) break;
          if (!blob) continue;
          setPhase('transcribing');
          const text = await transcribe(blob, langRef.current, controller.signal);
          if (cancelled || !activeRef.current) break;
          if (!text) continue;
          setPhase('thinking');
          onSendRef.current(text);
          const reply = await new Promise<string>((resolve) => {
            pendingReply.current = resolve;
          });
          if (cancelled || !activeRef.current) break;
          if (reply) {
            setPhase('speaking');
            await speak(reply);
          }
          if (cancelled || !activeRef.current) break;
        } catch {
          break;
        }
      }
      if (!cancelled) setPhase('idle');
    })();

    return () => {
      cancelled = true;
      activeRef.current = false;
      controller.abort();
      recorderRef.current?.cancel();
      recorderRef.current = null;
      pendingReply.current?.('');
      pendingReply.current = null;
      stopVoicePlayback();
    };
  }, [active]);

  /* Leaving the voice loop while a turn is live must not cancel the turn; it
     only stops listening and speaking. */
  const toggle = () => {
    if (active) {
      setActive(false);
      setPhase('idle');
      return;
    }
    if (disabled || running) return;
    setActive(true);
  };

  if (!supported) return null;

  const statusLabel =
    phase === 'listening'
      ? t({ en: 'Listening…', zh: '正在聆听…' })
      : phase === 'transcribing'
        ? t({ en: 'Transcribing…', zh: '正在转写…' })
        : phase === 'thinking'
          ? t({ en: 'Thinking…', zh: '思考中…' })
          : phase === 'speaking'
            ? t({ en: 'Speaking…', zh: '正在朗读…' })
            : '';

  return (
    <div className={styles.voiceMode} data-active={active || undefined} data-phase={phase}>
      <HeroButton
        variant={active ? 'secondary' : prominent ? 'primary' : 'ghost'}
        isIconOnly
        className={styles.voiceModeButton}
        aria-label={
          active
            ? t({ en: 'Stop voice conversation', zh: '结束语音对话' })
            : t({ en: 'Start voice conversation', zh: '开始语音对话' })
        }
        aria-pressed={active}
        isDisabled={disabled || (!active && running)}
        onPress={toggle}
      >
        {active ? <StopIcon size={16} aria-hidden /> : <WaveformIcon size={16} aria-hidden />}
      </HeroButton>
      <span className={styles.voiceModeStatus} role="status" aria-live="polite">
        {statusLabel}
      </span>
    </div>
  );
}
