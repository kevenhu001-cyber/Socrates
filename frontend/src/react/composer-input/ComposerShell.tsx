import { shellHost } from '../../ui/shellHosts.ts';
import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { NativeControl } from '../ui/NativeControl';
import { WebComposerFrame } from './WebComposerFrame';
import { WebUiTheme } from '../rn/WebUiTheme';
import { i18n } from '../../ui/legacyI18n.ts';
import { ComposerAttachmentChips } from '../attachments/AttachmentChipsRow';
import { useAttachments } from '../attachments/attachments.store';
import { RichComposer } from './RichComposer';
import { useComposerSurface } from './useComposerSurface';
import { readComposerSurface } from '../../composer/controller.ts';
import { composerLifecycleStore } from '../../composer/lifecycle.store.ts';
import { reportSwallow } from '../../util/reportSwallow.ts';
import { useSendGlyphStore } from '../../composer/sendGlyph.store.ts';
import { toggleComposerTools, useComposerToolsSnapshot } from '../composer/composerTools.store';
import { getAppMode, subscribeAppMode } from '../../config/providers.ts';
import { useStore } from 'zustand';
import { useIsChatStreaming } from '../useChatRuntime';
import { VoiceSpectrum } from './VoiceSpectrum';
import {
  useActiveModelLabel,
  useStoredReasoningEffort,
} from '../chat-configuration/useChatConfigurationLabels';
import { effortLabel } from '../chat-configuration/ChatConfigurationPanels';
import { useProviderConfigStore } from '../../config/providerConfig.store.ts';
import {
  openChatConfiguration,
  useChatConfigurationSnapshot,
  useChatConfigurationView,
} from '../chat-configuration/chatConfiguration.bridge';
import { useVoiceInputStore } from '../../composer/voiceInput.store.ts';
import { voiceInputUnavailableReason } from '../../composer/voiceInputAvailability.ts';
import { attachComposerAttachments } from '../../attachments/render.ts';

interface ComposerShellProps {
  placeholder: string;
  onSubmit: () => void;
  onPrimarySubmit: () => void;
  onStop: () => void;
  onEscape: () => void;
}

const FILE_ACCEPT = [
  'image/jpeg,image/png,image/gif,image/webp,image/bmp,image/avif,text/*,application/json,application/xml,application/javascript,application/x-javascript,application/typescript,application/x-typescript,application/yaml,application/x-yaml,application/x-sh,application/sql,application/toml,application/pdf,application/rtf,text/rtf,application/epub+zip,application/msword,application/vnd.ms-excel,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.oasis.opendocument.text,application/vnd.oasis.opendocument.spreadsheet,application/vnd.oasis.opendocument.presentation,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,audio/x-wav,audio/ogg,audio/webm,audio/mp4,audio/x-m4a,audio/aac,audio/flac',
  '.txt,.md,.markdown,.csv,.tsv,.log,.json,.jsonl,.ndjson,.xml,.yaml,.yml,.toml,.ini,.cfg,.conf,.env,.tex,.bib,.py,.pyw,.js,.mjs,.cjs,.ts,.tsx,.jsx,.java,.c,.h,.cpp,.cc,.cxx,.hpp,.hh,.cs,.go,.rs,.rb,.php,.swift,.kt,.kts,.m,.mm,.scala,.sh,.bash,.zsh,.fish,.pl,.pm,.lua,.r,.jl,.sql,.css,.scss,.less,.vue,.svelte,.dart,.ex,.exs,.erl,.hrl,.clj,.cljs,.hs,.ml,.fs,.vb,.ps1,.bat,.cmd,.ipynb,.diff,.patch,.gitignore,.dockerignore,.proto,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.epub,.rtf,.odt,.ods,.odp,.mp4,.webm,.mov,.mp3,.wav,.m4a,.ogg,.flac,.aac',
].join(',');

/* The control rail follows the composer CSS breakpoint (<= 768px is the
   phone rail), not the sidebar's drawer breakpoint. */
const PHONE_QUERY = '(max-width: 768px)';
function subscribePhone(listener: () => void): () => void {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
function readPhone(): boolean {
  return window.matchMedia(PHONE_QUERY).matches;
}
function useComposerPhone(): boolean {
  return useSyncExternalStore(subscribePhone, readPhone, () => false);
}

/* On phones, moving from the editor to a control keeps the control in place. */
function useEditorFocus(keepControlsInPlace: boolean): boolean {
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    const host = shellHost('composerInputWrap');
    if (!host) return undefined;
    const isEditor = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest('.rich-composer-editor'));
    // Reconcile when a breakpoint changes while the editor already has focus.
    setFocused(
      (previous) =>
        isEditor(document.activeElement) ||
        (previous && keepControlsInPlace && host.contains(document.activeElement)),
    );
    const onFocusIn = (event: FocusEvent) => {
      if (isEditor(event.target)) setFocused(true);
      else if (!keepControlsInPlace) setFocused(false);
    };
    const onFocusOut = (event: FocusEvent) => {
      if (isEditor(event.relatedTarget)) return;
      if (keepControlsInPlace && host.contains(event.relatedTarget as Node | null)) return;
      setFocused(false);
    };
    host.addEventListener('focusin', onFocusIn);
    host.addEventListener('focusout', onFocusOut);
    return () => {
      host.removeEventListener('focusin', onFocusIn);
      host.removeEventListener('focusout', onFocusOut);
    };
  }, [keepControlsInPlace]);
  return focused;
}

function anchor(id: string): HTMLElement | null {
  return shellHost(id);
}

/** 控件栏图标按钮的已翻译名称（同时用作 aria-label 与 title）。 */
function controlLabels(streaming: boolean): { primaryLabel: string; toolsLabel: string } {
  return {
    primaryLabel: streaming ? i18n('chat.stop', 'Stop generating') : i18n('chat.send', 'Send'),
    toolsLabel: i18n('chrome.addToolsFiles', 'Add tools and files'),
  };
}

/**
 * react-native-web 不转发 `title`，提问框的图标按钮由宿主补上悬停提示，
 * 与 aria-label 用同一份已翻译文案（RN-7 前每个按钮都有 title）。
 */
function useControlTitles(tools: string, voice: string, primary: string): void {
  useLayoutEffect(() => {
    const titles: ReadonlyArray<readonly [string, string]> = [
      ['composerToolsBtn', tools],
      ['composerMicBtn', voice],
      ['composerPrimaryBtn', primary],
    ];
    for (const [id, title] of titles) anchor(id)?.setAttribute('title', title);
  }, [tools, voice, primary]);
}

function useComposerVoiceState() {
  const voicePhaseRaw = useVoiceInputStore((state) => state.phase);
  const voiceSeconds = useVoiceInputStore((state) => state.elapsedSeconds);
  const voiceAnalyser = useVoiceInputStore((state) => state.analyser);
  const voicePhase: 'idle' | 'recording' | 'transcribing' =
    voicePhaseRaw === 'idle'
      ? 'idle'
      : voicePhaseRaw === 'processing'
        ? 'transcribing'
        : 'recording';
  const voiceActive = voicePhase !== 'idle';
  const voiceRecording = voicePhase === 'recording';
  const voiceUnavailable = voiceInputUnavailableReason();
  const voiceLabel =
    voiceUnavailable === 'https'
      ? i18n('voice.requiresHttps', 'Voice input requires HTTPS')
      : voiceUnavailable === 'unsupported'
        ? i18n('voice.unsupported', 'Voice input is not supported in this browser.')
        : voicePhase === 'recording'
          ? i18n('voice.stop', 'Stop voice input')
          : voicePhase === 'transcribing'
            ? i18n('voice.cancel', 'Cancel voice input')
            : i18n('chrome.voiceInput', 'Voice input');
  const voiceTimerLabel =
    voicePhase === 'recording'
      ? i18n('voice.timer', 'Recording {seconds}s').replace('{seconds}', String(voiceSeconds))
      : '';
  return {
    voicePhase,
    voiceActive,
    voiceRecording,
    voiceUnavailable,
    voiceLabel,
    voiceTimerLabel,
    voiceAnalyser,
  };
}

function usePrimaryClickHandler(
  streaming: boolean,
  onStop: () => void,
  onPrimarySubmit: () => void,
) {
  const primaryClickGuard = useRef(false);
  return () => {
    if (streaming) {
      onStop();
      return;
    }
    if (primaryClickGuard.current) return;
    primaryClickGuard.current = true;
    /* Release on a timer, not requestAnimationFrame: rAF pauses in a
       background tab and around mobile keyboard/viewport work, which left the
       guard set and the button ignoring clicks. */
    window.setTimeout(() => {
      primaryClickGuard.current = false;
    }, 150);
    /* A click while an IME candidate window is open must commit the
       composition before the submit path serializes the editor document. */
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.isContentEditable) active.blur();
    onPrimarySubmit();
  };
}

function toggleVoice(): void {
  const target = readComposerSurface();
  void import('../../composer/voiceInput.ts')
    .then(({ toggleSpeechInput }) => toggleSpeechInput(target))
    .catch((error) => reportSwallow(error, 'react/composer-input.voiceInput'));
}

function buildComposerControls(opts: {
  toolsLabel: string;
  composerTools: { isOpen: boolean; triggerId: string | null };
  phone: boolean;
  voiceLabel: string;
  voicePhase: 'idle' | 'recording' | 'transcribing';
  voiceTimerLabel: string;
  voiceUnavailable: string | null;
  quietEmptyLanding: boolean;
  streaming: boolean;
  primaryLabel: string;
  canSend: boolean;
  sending: boolean;
  handlePrimaryClick: () => void;
  onVoiceToggle: () => void;
}) {
  return {
    tools: {
      label: opts.toolsLabel,
      i18nKey: 'chrome.addToolsFiles',
      expanded: opts.composerTools.isOpen && opts.composerTools.triggerId === 'composerToolsBtn',
      onPress: () => {
        const trigger = anchor('composerToolsBtn');
        if (trigger) toggleComposerTools(trigger, readComposerSurface());
      },
    },
    mic: {
      label: opts.voiceLabel,
      i18nKey: 'chrome.voiceInput',
      listening: opts.voicePhase === 'recording',
      phase: opts.voicePhase,
      timerLabel: opts.voiceTimerLabel,
      showTimer: !opts.phone,
      disabled: opts.voiceUnavailable !== null,
      onPress: opts.onVoiceToggle,
    },
    primary: {
      mode: (opts.streaming ? 'stop' : 'send') as 'stop' | 'send',
      label: opts.primaryLabel,
      ready: opts.canSend,
      sending: opts.sending,
      hideWhenDisabled: opts.quietEmptyLanding,
      onPress: opts.handlePrimaryClick,
    },
  };
}

function useComposerEffortControl(phone: boolean) {
  const effort = useStoredReasoningEffort();
  const model = useActiveModelLabel();
  const supportsEffort = useProviderConfigStore((snapshot) => {
    const active = snapshot.providers.find((provider) => provider.id === snapshot.activeId);
    return active?.capabilities?.supportsEffort !== false;
  });
  const caption = i18n('chatconfig.effort', 'Reasoning effort');
  const compactCaption = i18n('chatconfig.effortCompact', 'Effort');
  const configuration = useChatConfigurationSnapshot();
  const activeView = useChatConfigurationView();
  const expanded = configuration.open && configuration.triggerId === 'effortTrigger';
  const effortSliderOpen = expanded && activeView === 'effort';
  const pillValue = effortSliderOpen
    ? caption
    : supportsEffort
      ? `${compactCaption} · ${effortLabel(effort)}`
      : model || i18n('chatconfig.model', 'Model');
  return phone
    ? {
        visible: true,
        caption,
        value: pillValue,
        level: effort,
        accessibilityLabel: supportsEffort
          ? [caption, effortLabel(effort), model].filter(Boolean).join(' · ')
          : pillValue,
        expanded,
        onPress: () =>
          openChatConfiguration(anchor('effortTrigger'), supportsEffort ? 'effort' : 'main'),
      }
    : undefined;
}

/**
 * React owns the complete composer shell. The stable outer host stays in the
 * document so the landing/chat transition can move it without rebuilding the
 * editor; legacy controllers keep targeting the same ids inside this tree.
 */
export function ComposerShell({
  placeholder,
  onSubmit,
  onPrimarySubmit,
  onStop,
  onEscape,
}: ComposerShellProps) {
  const [languageRevision, refreshLanguage] = useReducer((value: number) => value + 1, 0);
  const composerTools = useComposerToolsSnapshot();
  const surface = useComposerSurface();
  const hasDraft = useStore(composerLifecycleStore, (state) =>
    Boolean(state.drafts[surface].trim()),
  );
  const attachments = useAttachments();
  const streaming = useIsChatStreaming();
  const sending = useSendGlyphStore((state) => state.isSending);
  const {
    voicePhase,
    voiceActive,
    voiceRecording,
    voiceUnavailable,
    voiceLabel,
    voiceTimerLabel,
    voiceAnalyser,
  } = useComposerVoiceState();
  const phone = useComposerPhone();
  const focused = useEditorFocus(phone);
  // The phone reference keeps the editor above its controls even when empty.
  const expanded = phone || focused || hasDraft || attachments.length > 0 || voiceActive;
  const effortControl = useComposerEffortControl(phone);
  /* Dictation owns the microphone while it runs; the primary stays a send
     control and cannot submit a half-transcribed turn. */
  const canSend = !voiceActive && (hasDraft || attachments.length > 0);
  const primaryEnabled = streaming || canSend;
  const quietMobileHome =
    phone && surface !== 'chat' && !focused && !hasDraft &&
    attachments.length === 0 && !streaming && !voiceActive;
  const { primaryLabel, toolsLabel } = controlLabels(streaming);
  const appMode = useSyncExternalStore(subscribeAppMode, getAppMode, () => 'chat');
  const composerLabel =
    appMode === 'tutor'
      ? surface === 'chat'
        ? i18n('tutor.chatPlaceholder', 'Ask a question, or try a problem')
        : i18n('tutor.inputPlaceholder', 'What would you like to explore?')
      : surface === 'chat'
        ? i18n('chat.placeholder', 'Ask Socrates')
        : i18n('topic.inputPlaceholder', placeholder);
  const handlePrimaryClick = usePrimaryClickHandler(streaming, onStop, onPrimarySubmit);
  const onVoiceToggle = () => {
    toggleVoice();
  };

  useEffect(() => {
    const onLanguageChange = () => refreshLanguage();
    document.addEventListener('socrates:langchange', onLanguageChange);
    return () => document.removeEventListener('socrates:langchange', onLanguageChange);
  }, []);

  useLayoutEffect(() => {
    const host = shellHost('composerInputWrap');
    if (!host) return;
    host.classList.toggle('voice-recording-active', voiceRecording);
    if (voiceRecording) host.setAttribute('data-voice-recording', 'true');
    else host.removeAttribute('data-voice-recording');
  }, [voiceRecording]);

  useControlTitles(toolsLabel, voiceLabel, primaryLabel);

  /* `setChatStopState` force-enables the stop button before React's streaming
     snapshot commits. Mirror the committed enabled state after every render so
     that write can never leave the disc enabled with nothing to submit. */
  useLayoutEffect(() => {
    const button = anchor('composerPrimaryBtn') as HTMLButtonElement | null;
    if (button) button.disabled = !(primaryEnabled || button.dataset.stop === '1');
  });

  /* Two older contracts still read the DOM classes: CSS keys the filled disc
     off `.active`, and the shell keys `#composerInputWrap.has-text` off having
     something to send (draft *or* attachment). RN Web renders its own
     className, so the web shell mirrors both from the committed tree. */
  useLayoutEffect(() => {
    anchor('composerPrimaryBtn')?.classList.toggle('active', canSend);
    anchor('composerInputWrap')?.classList.toggle('has-text', canSend);
  }, [canSend]);

  useEffect(() => {
    /* The composer owns its attachment nodes: bind on mount, release on
       unmount. A remount re-binds to the new nodes, so no document lookup and
       no readiness event are needed. */
    const input = anchor('composerAttachInput') as HTMLInputElement | null;
    const wrap = anchor('composerInputWrap');
    if (!input || !wrap) return;
    return attachComposerAttachments({ input, wrap });
  }, []);

  void languageRevision;

  return (
    <>
      {/* One Web layout owns both rows; the editor and controls never remount
          on a viewport change. Shared controls retain their real behavior. */}
      <WebUiTheme>
        <WebComposerFrame
          quietMobileHome={quietMobileHome}
          focused={focused}
          expanded={expanded}
          compact={phone}
          topVisible={attachments.length > 0}
          top={
            <div
              className={attachments.length ? 'attachment-chips' : 'attachment-chips hidden'}
              id="composerAttachmentChips"
            >
              <ComposerAttachmentChips />
            </div>
          }
          body={
            <div id="composerRoot" className="composer-editor-root" aria-label={composerLabel}>
              {phone && voiceRecording ? <VoiceSpectrum analyser={voiceAnalyser} /> : null}
              <RichComposer placeholder={placeholder} onSubmit={onSubmit} onEscape={onEscape} />
            </div>
          }
          hidden={
            <NativeControl
              type="file"
              id="composerAttachInput"
              multiple
              accept={FILE_ACCEPT}
              hidden
            />
          }
          controls={{
            ...buildComposerControls({
              toolsLabel,
              composerTools,
              phone,
              voiceLabel,
              voicePhase,
              voiceTimerLabel,
              voiceUnavailable,
              quietEmptyLanding: phone && surface !== 'chat' && !canSend && !streaming,
              streaming,
              primaryLabel,
              canSend,
              sending,
              handlePrimaryClick,
              onVoiceToggle,
            }),
            effort: quietMobileHome ? undefined : effortControl,
          }}
        />
      </WebUiTheme>
    </>
  );
}
