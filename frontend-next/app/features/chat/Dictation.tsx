import { Button } from '@openai/apps-sdk-ui/components/Button';
import { createPortal } from 'react-dom';
import { toast } from '../../ui/toast';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useLanguage, usePreferences } from '../../lib/language';
import { MicIcon, StopIcon, VoiceIcon } from '../../ui/icons';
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
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: SpeechEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type RecognitionCtor = new () => RecognitionLike;

function recognitionConstructor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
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
  const [recording, setRecording] = useState(false);
  const [denied, setDenied] = useState(false);
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const baseRef = useRef('');
  const finalRef = useRef('');
  const [Ctor] = useState(recognitionConstructor);

  useEffect(() => () => recognitionRef.current?.abort(), []);

  if (!Ctor && !header) return <span className={styles.dictationSlot} aria-hidden />;

  function stop() {
    recognitionRef.current?.stop();
  }

  function start() {
    if (!Ctor || denied) {
      toast({ message: denied ? label : t({ en: 'This browser does not support dictation.', zh: '当前浏览器不支持听写，请使用键盘语音输入。' }) });
      return;
    }
    const root = composer.current;
    const textarea = root?.querySelector('textarea');
    baseRef.current = textarea instanceof HTMLTextAreaElement ? textarea.value.trim() : '';
    if (baseRef.current) baseRef.current += ' ';
    finalRef.current = '';
    const recognition = new Ctor();
    recognition.lang = recognitionLang;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      let final = '';
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result[0].transcript;
        if (result.isFinal) final += transcript;
        else interim += transcript;
      }
      if (final) finalRef.current += final;
      const combined = `${finalRef.current} ${interim}`.trim();
      setComposerText(root, (baseRef.current + combined).trim());
    };
    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed' || event.error === 'unsupported') {
        setDenied(true);
      }
      setRecording(false);
    };
    recognition.onend = () => setRecording(false);
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setRecording(true);
    } catch {
      setRecording(false);
    }
  }

  const label = denied
    ? t({ en: 'Dictation unavailable. Check microphone permissions.', zh: '语音输入不可用，请检查麦克风权限。' })
    : recording
      ? t({ en: 'Stop dictation', zh: '停止听写' })
      : t({ en: 'Dictate', zh: '语音输入' });
  const toggle = recording ? stop : start;
  return <>
    {header && createPortal(
      <Button data-voice variant="ghost" color="secondary" size="lg" uniform pill aria-pressed={recording}
        aria-label={recording ? label : t({ en: 'Voice input', zh: '语音听写' })} onClick={toggle}>
        {recording ? <StopIcon /> : <VoiceIcon size={24} data-no-autosize />}
      </Button>, header)}
    <Button variant="ghost" color="secondary" size="md" iconSize="sm" uniform pill disabled={denied && !header} selected={recording}
      className={`${styles.dictationButton} ${recording ? styles.dictationRecording : ''}`}
      aria-pressed={recording} aria-label={label} title={label}
      onClick={toggle}>
      {recording ? <StopIcon /> : <MicIcon />}
    </Button>
  </>;
}
