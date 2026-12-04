import { shellHost } from '../../ui/shellHosts.ts';
import {
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Button } from '../ui/v3/button';
import { Icon } from '../icons/Icon';
import { i18n } from '../../ui/legacyI18n.ts';
import { mountOwnedRoot } from '../lib/boot/ownedRoot';
import { useExamStore, useSessionStore, useUiStore } from '../../store/index.ts';
import {
  openChatConfiguration,
  useChatConfigurationSnapshot,
} from '../chat-configuration/chatConfiguration.bridge';
import {
  useActiveModelLabel,
  useStoredReasoningEffort,
} from '../chat-configuration/useChatConfigurationLabels';
import { effortLabel } from '../chat-configuration/ChatConfigurationPanels';
import { toggleSidebar } from '../../sidebar/sidebar.service.ts';
import { startNewChat, toggleIncognito } from '../../app/lifecycle/index.ts';
import { toggleAppMode } from '../../app/lifecycle/mode.ts';
import { openFindInSession } from '../find-in-session/findInSession.actions.ts';
import { openShareModal } from '../../share/share.ts';
import { useAppMode } from '../app-mode/useAppMode.ts';
import { useIncognito } from '../app-mode/useIncognito.ts';
import { useSidebarStore } from '../../sidebar/sidebar.store.ts';
import { useMobileViewport } from '../sidebar-chrome/useMobileViewport.ts';
import { WebUiTheme } from '../rn/WebUiTheme';
import {
  TopBarAction,
  TopBarModelSwitcher,
  TopBarModeSwitch,
  TopBarPracticeProgress,
  TopBarStageProgress,
} from '@socrates/ui/shell';
import { getActiveSocraticStage, stageName, SOCRATIC_STAGES } from '../../tutor/socraticStages.ts';
import { useConversationActive } from './useConversationActive.ts';
import { useTopbarState } from './topbarStore.ts';
import { useVoiceInputStore } from '../../composer/voiceInput.store';
import { voiceInputUnavailableReason } from '../../composer/voiceInputAvailability';
import { toggleSpeechInput } from '../../composer/voiceInput';
import { DeferredMenu } from '../menu/DeferredMenu';

/**
 * TopBar — the header chrome. RN-7: the controls are the shared React
 * Native shell parts (packages/ui/src/shell), drawn in the marketing site's
 * chrome language; this host keeps the web layout groups (`.top-bar-left`,
 * `.top-mode-switch`, `.top-bar-right`) that the shell's page-level CSS
 * places and hides per surface, and renders everything from stores:
 *
 *   share / find      topbarStore (published by legacy/share.impl.ts)
 *   tutor stage       app mode + the session's user-turn count
 *   practice          session store
 *   mode switch       app mode, hidden while a conversation runs
 *
 * Ids are the shell contract (`#topModelSwitcher`, `#findBtn`, `#shareBtn`,
 * `#topModeChat`, `#topModeTutor`, …) and stay on the interactive elements.
 * The sidebar toggle, the exam title and the plugin tabs stay web nodes:
 * the sidebar and workspace surfaces own them.
 */

const CHROME_BUTTON = 'active:not-aria-[haspopup]:translate-y-0';

function t(key: string, fallback: string): string {
  return i18n(key, fallback);
}

function subscribeReducedMotion(listener: () => void): () => void {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
function readReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, readReducedMotion, () => false);
}

function subscribeNarrow(listener: () => void): () => void {
  const query = window.matchMedia('(max-width: 359px)');
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
/** Phones under 360px leave only ~76px beside the centred mode track. */
function useNarrowPhone(): boolean {
  return useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia('(max-width: 359px)').matches,
    () => false,
  );
}

function anchor(id: string): HTMLElement | null {
  return shellHost(id);
}

/* ── Left: sidebar toggle · model switcher · tutor pill · exam title ───── */

function SidebarToggle() {
  const isOpen = useSidebarStore((snapshot) => snapshot.isOpen);
  const isMobile = useMobileViewport();
  const labelKey = isMobile
    ? isOpen
      ? 'chrome.collapseSidebar'
      : 'chrome.expandSidebar'
    : isOpen
      ? 'chrome.closeSidebar'
      : 'chrome.openSidebar';
  const titleKey = isMobile
    ? isOpen
      ? 'chrome.collapseSidebarKbd'
      : 'chrome.expandSidebarKbd'
    : isOpen
      ? 'chrome.closeSidebarKbd'
      : 'chrome.openSidebarKbd';
  const label = t(
    labelKey,
    isMobile
      ? isOpen
        ? 'Collapse sidebar'
        : 'Expand sidebar'
      : isOpen
        ? 'Close sidebar'
        : 'Open sidebar',
  );
  const title = t(titleKey, `${label}${isMobile ? '' : ' (⌘B)'}`);
  return (
    <Button
      variant="ghost"
      className={`toggle-sidebar cg-circle-btn ${CHROME_BUTTON}`}
      id="sidebarOpenBtn"
      title={title}
      aria-label={label}
      data-i18n-title={titleKey}
      data-i18n-aria={labelKey}
      aria-controls="sidebar"
      aria-expanded={isOpen}
      style={{ display: isMobile ? (isOpen ? 'none' : undefined) : 'none' }}
      onClick={() => toggleSidebar()}
    >
      <Icon name="panel" className="sidebar-standard-glyph" size={20} />
      <Icon name="menuCompact" className="mobile-home-menu-glyph" size={24} />
      <span className="mobile-sidebar-status" aria-hidden="true" />
    </Button>
  );
}

/**
 * The top-left model switcher opens the shared chat-configuration popover
 * (model · reasoning effort · speed). The visible model name is part of the
 * accessible name (WCAG 2.5.3). On phones, the composer effort pill opens
 * the configuration popover.
 */
function ModelSwitcher({
  phone,
  conversationActive,
}: {
  phone: boolean;
  conversationActive: boolean;
}) {
  const snapshot = useChatConfigurationSnapshot();
  const modelLabel = useActiveModelLabel();
  const effort = useStoredReasoningEffort();
  const purpose = t('topbar.modelSwitcher', 'Model and reasoning');
  const visibleLabel = ['Socrates', modelLabel].filter(Boolean).join(' ');
  const narrow = useNarrowPhone();
  return (
    <TopBarModelSwitcher
      narrow={phone && narrow}
      brand="Socrates"
      model={modelLabel}
      accessibilityLabel={`${visibleLabel} — ${purpose}${modelLabel ? '' : ` · ${effortLabel(effort)}`}`}
      expanded={snapshot.open && snapshot.triggerId === 'topModelSwitcher'}
      compact={phone}
      visible={!phone || !conversationActive}
      onPress={() => {
        const trigger = anchor('topModelSwitcher');
        if (trigger) openChatConfiguration(trigger);
      }}
    />
  );
}

/** Practice progress belongs to a tutor conversation (it was a `tutor-only` chip). */
function PracticeProgress({
  phone,
  conversationActive,
}: {
  phone: boolean;
  conversationActive: boolean;
}) {
  const mode = useAppMode();
  const phase = useSessionStore((snapshot) => snapshot.practicePhase);
  const attempts = useSessionStore((snapshot) => snapshot.practiceAttempts);
  if (!phase || mode !== 'tutor' || phone || !conversationActive) return null;
  const phaseLabel =
    phase === 'foundation'
      ? i18n('tutor.practiceFoundation', '基础')
      : i18n('tutor.practiceTransfer', '变式');
  return (
    <TopBarPracticeProgress
      phase={phaseLabel}
      attempts={i18n('tutor.practiceAttempts', '{n} attempt(s)').replace(
        '{n}',
        String(attempts || 0),
      )}
    />
  );
}

/** Tutor stage, derived from the session (no DOM writes). Phones leave it to the conversation. */
function StageProgress({
  phone,
  conversationActive,
}: {
  phone: boolean;
  conversationActive: boolean;
}) {
  const mode = useAppMode();
  const teachingStage = useSessionStore((snapshot) => snapshot.teachingStage);
  if (mode !== 'tutor' || phone || !conversationActive) return null;
  const stage = getActiveSocraticStage(teachingStage);
  const total = SOCRATIC_STAGES.length;
  return (
    <TopBarStageProgress
      stage={stageName(t(stage.labelKey, stage.defaultLabel))}
      step={stage.step}
      total={total}
      progressLabel={t('tutor.mastery.progress', 'Step {n} of {total}')
        .replace('{n}', String(stage.step))
        .replace('{total}', String(total))}
      title={t('tutor.mastery.title', 'Socratic Stage')}
    />
  );
}

function ExamTitle() {
  const isInView = useUiStore((snapshot) => snapshot._examInView);
  const topic = useExamStore((snapshot) => snapshot.examTopic);
  const submitted = useExamStore((snapshot) => snapshot.examSubmitted);
  const mode = useExamStore((snapshot) => snapshot.examViewMode);
  const localeRevision = useExamStore((snapshot) => snapshot.examLocaleRevision);
  const label = submitted
    ? `${i18n('exam.results', 'Exam Results: {topic}').replace('{topic}', '')}${topic}`
    : mode === 'cancelled'
      ? i18n('exam.cancelledTitle', 'Cancelled')
      : mode === 'form' || mode === 'provider-required'
        ? i18n('exam.generate', 'Generate Exam')
        : topic || i18n('exam.generate', 'Generate Exam');
  return (
    <span
      className={`exam-title-bar${isInView ? '' : ' hidden'}`}
      id="examTitleBar"
      data-exam-only="true"
      data-locale-revision={localeRevision}
    >
      {label}
    </span>
  );
}

/**
 * Phone conversation header, after the reference: drawer · new chat ·
 * title. The title is the session's own (its saved title, else its topic);
 * desktop keeps the model lockup in this slot instead.
 */
function ConversationTitle({
  phone,
  conversationActive,
}: {
  phone: boolean;
  conversationActive: boolean;
}) {
  const title = useSessionStore((snapshot) => snapshot.sessionTitle || snapshot.topic);
  if (!phone || !conversationActive || !title) return null;
  return (
    <span className="top-conversation-title" id="topConversationTitle" title={title}>
      {title}
    </span>
  );
}

function TopBarLeft({
  phone,
  conversationActive,
}: {
  phone: boolean;
  conversationActive: boolean;
}) {
  return (
    <div className="top-bar-left">
      <SidebarToggle />
      <WebUiTheme>
        <span className="mobile-newchat-btn" data-topbar-slot="new-chat">
          <TopBarAction
            id="mobileNewChatBtn"
            icon="compose"
            label={t('sidebar.nav.new', 'New chat')}
            touch
            /* Reference: the compose glyph is a size smaller than the drawer glyph. */
            iconSize={18}
            visible={phone && conversationActive}
            onPress={() => {
              void startNewChat();
            }}
          />
        </span>
        <span className="top-model-slot" data-topbar-slot="model">
          <ModelSwitcher phone={phone} conversationActive={conversationActive} />
        </span>
        <PracticeProgress phone={phone} conversationActive={conversationActive} />
        <StageProgress phone={phone} conversationActive={conversationActive} />
      </WebUiTheme>
      <ExamTitle />
    </div>
  );
}

/* ── Center: the 聊天 / 辅导 segmented control ─────────────────────────── */

/**
 * The 聊天 / 辅导 segmented control, centred in the header by its web
 * wrapper (`.top-mode-switch`). Selecting a mode mid-conversation asks for
 * confirmation first (app/lifecycle/mode.ts); the control is hidden while a
 * conversation runs. Arrow keys move between the two tabs.
 */
function ModeSwitch({
  phone,
  conversationActive,
}: {
  phone: boolean;
  conversationActive: boolean;
}) {
  const mode = useAppMode();
  const reducedMotion = useReducedMotion();
  const narrow = useNarrowPhone();
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const options = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
    const index = options.findIndex((option) => option.contains(event.target as Node));
    if (index < 0) return;
    event.preventDefault();
    const next =
      options[(index + (event.key === 'ArrowRight' ? 1 : options.length - 1)) % options.length];
    next?.focus();
    const targetMode = next?.dataset.mode;
    if (targetMode) void toggleAppMode(targetMode);
  };
  return (
    <div
      className="top-mode-switch"
      data-active={mode}
      hidden={conversationActive}
      style={conversationActive ? { display: 'none' } : undefined}
      onKeyDown={onKeyDown}
    >
      <WebUiTheme>
        <TopBarModeSwitch
          value={mode}
          options={[
            { id: 'topModeChat', mode: 'chat', label: t('tutor.modeChat', '聊天') },
            { id: 'topModeTutor', mode: 'tutor', label: t('tutor.modeTutor', '辅导') },
          ]}
          accessibilityLabel={t('chrome.sessionMode', 'Session mode')}
          visible={!conversationActive}
          compact={phone}
          narrow={phone && narrow}
          reducedMotion={reducedMotion}
          thumbShadow="var(--ui-elevation-raised)"
          onSelect={(next) => {
            void toggleAppMode(next);
          }}
        />
      </WebUiTheme>
    </div>
  );
}

/* ── Right: incognito (phone home) · find · share ─────────────────────── */

/**
 * 2026-11-26 reference: the phone home header carries the temporary-chat
 * (glasses) button on the right, opposite the drawer. It drives the same
 * incognito state as the 更多 menu item and is a pressed toggle; inside a
 * conversation the slot belongs to find / share instead.
 */
function IncognitoAction({ visible, touch }: { visible: boolean; touch: boolean }) {
  const on = useIncognito();
  return (
    <TopBarAction
      id="homeIncognitoBtn"
      icon="incognito"
      label={t('sidebar.nav.incognito', 'Incognito chat')}
      pressed={on}
      touch={touch}
      visible={visible}
      onPress={() => {
        void toggleIncognito();
      }}
    />
  );
}

function PhoneConversationMenu({ sharedView }: { sharedView: boolean }) {
  const [open, setOpen] = useState(false);
  const actionOwnsFocus = useRef(false);
  const label = t('message.moreActions', 'More actions');
  const run = (action: () => void) => {
    actionOwnsFocus.current = true;
    setOpen(false);
    anchor('mobileConversationMore')?.focus({ preventScroll: true });
    // Search needs the original tap to raise the keyboard on mobile Safari.
    action();
  };
  return (
    <DeferredMenu
      className="top-conversation-menu"
      open={open}
      onOpenChange={(next) => {
        if (next) actionOwnsFocus.current = false;
        setOpen(next);
      }}
      finalFocus={() => !actionOwnsFocus.current}
      label={label}
      trigger={
        <Button
          id="mobileConversationMore"
          variant="ghost"
          className="top-conversation-more"
          aria-label={label}
          title={label}
        >
          <Icon name="more" size={20} />
        </Button>
      }
    >
      {({ FoundationMenuItem }) => (
        <>
          <FoundationMenuItem className="ui-choice-row" onClick={() => run(openFindInSession)}>
            <Icon name="search" size={20} />
            {t('find.title', 'Find in conversation')}
          </FoundationMenuItem>
          {!sharedView && (
            <FoundationMenuItem
              className="ui-choice-row"
              onClick={() => run(() => openShareModal())}
            >
              <Icon name="share" size={20} />
              {t('chrome.shareConversation', 'Share this conversation')}
            </FoundationMenuItem>
          )}
        </>
      )}
    </DeferredMenu>
  );
}

function HomeDictationAction() {
  const phase = useVoiceInputStore((state) => state.phase);
  const reason = voiceInputUnavailableReason();
  const label = reason === 'unsupported'
    ? t('voice.unsupported', 'Voice input is not supported in this browser.')
    : reason === 'https'
      ? t('voice.requiresHttps', 'Voice input requires HTTPS')
      : phase === 'processing'
        ? t('voice.processing', 'Processing voice input…')
        : phase === 'idle'
          ? t('chrome.voiceInput', 'Voice input')
          : t('voice.stop', 'Stop voice input');
  return (
    <Button type="button" variant="ghost" className="mobile-home-voice" aria-label={label}
      title={label} aria-pressed={phase !== 'idle'} disabled={reason !== null || phase === 'processing'}
      onClick={() => toggleSpeechInput('topic')}>
      <Icon name="audioWaves" size={24} />
    </Button>
  );
}

function TopBarRight({
  phone,
  conversationActive,
}: {
  phone: boolean;
  conversationActive: boolean;
}) {
  const { conversationActions, sharedView } = useTopbarState();
  return (
    <div className="top-bar-right">
      <WebUiTheme>
        <IncognitoAction visible={!phone && !conversationActive && !sharedView} touch={phone} />
        {phone && !conversationActive && !sharedView ? <HomeDictationAction /> : null}
        {phone && conversationActions ? <PhoneConversationMenu sharedView={sharedView} /> : null}
        <TopBarAction
          id="findBtn"
          icon="search"
          label={t('find.title', 'Find in conversation')}
          touch={phone}
          visible={!phone && conversationActions}
          onPress={openFindInSession}
        />
        <TopBarAction
          id="shareBtn"
          icon="share"
          label={t('chrome.shareConversation', 'Share this conversation')}
          caption={t('sidebar.share', 'Share')}
          touch={phone}
          visible={!phone && conversationActions && !sharedView}
          onPress={() => openShareModal()}
        />
      </WebUiTheme>
    </div>
  );
}

/* The host `<div class="top-bar" id="topBar">` already carries the bar
   layout, so the tree renders its children into it rather than nesting a
   second `.top-bar` (which would become one opaque flex item and collapse
   the left/right groups to zero width). */
export function TopBar() {
  const phone = useMobileViewport();
  const conversationActive = useConversationActive();
  return (
    <>
      <TopBarLeft phone={phone} conversationActive={conversationActive} />
      <ModeSwitch phone={phone} conversationActive={conversationActive} />
      <ConversationTitle phone={phone} conversationActive={conversationActive} />
      <TopBarRight phone={phone} conversationActive={conversationActive} />
    </>
  );
}

export function mountTopBar(): boolean {
  const host = shellHost('topBar');
  if (!host) return false;
  mountOwnedRoot(host, 'top-bar', <TopBar />);
  return true;
}
