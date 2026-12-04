import { shellHost } from '../ui/shellHosts.ts';
import {
  configureMountRegistry,
  runMountRegistry,
  type MountRegistryOptions,
} from './lib/boot/registry';
import { mountRegistryList } from './lib/boot/specs';
import { mountAssistantTurn, releaseAssistantTurns } from './tool-run/mountTurn';
import { registerAssistantTurnRenderer } from '../ui/assistantTurnRenderer.ts';
import { registerSlashPaletteView } from './slash/slashPaletteHost';
import { publishReactChatRuntime } from '../ui/chatRuntimePublisher';
import { mountBasicComposer } from './ui/composerRecovery';
import { showMountRecovery } from './ui/mountRecovery';
import { i18n } from '../ui/legacyI18n.ts';
import { preloadAssistantTurn } from './tool-run/LazyAssistantTurn';
import { reportSwallow } from '../util/reportSwallow.ts';
import { canReloadComposer, reloadWithComposerDrafts } from '../composer/reloadDrafts.ts';
import { isImportLoadError } from '../util/retryImport.ts';
import { registerReactCompatibilityMount } from '../app/reactCompatibilityMount.ts';

const RECOVERY_MESSAGES: Record<string, [string, string]> = {
  'sidebar-nav': ['boot.navigationUnavailable', 'The navigation could not load.'],
  'sidebar-chrome': ['boot.navigationUnavailable', 'The navigation could not load.'],
  'composer-shell': [
    'boot.composerUnavailable',
    'You can keep writing in the basic editor. Retry to restore rich editing.',
  ],
  'top-bar': ['boot.headerUnavailable', 'The conversation controls could not load.'],
  'msg-list': [
    'boot.messagesUnavailable',
    'The conversation could not load. Your messages have not been changed.',
  ],
  /* These surfaces used to fail silently: a lazy chunk that 404s after a
     deploy left the welcome area, the Recents list, the model picker and the
     workflow layer empty with no explanation. Every host now reports. */
  'home-hero': ['boot.homeUnavailable', 'The start screen could not load.'],
  'mobile-home-nav': ['boot.homeUnavailable', 'The start screen could not load.'],
  'session-list': ['boot.recentsUnavailable', 'Your recent chats could not load.'],
  'chat-configuration': [
    'boot.configurationUnavailable',
    'The model and reasoning settings could not load.',
  ],
  'workflow-layer': [
    'boot.workflowUnavailable',
    'This workflow view could not load. Your conversation is unchanged.',
  ],
};

const GENERIC_RECOVERY: [string, string] = [
  'boot.surfaceUnavailable',
  'Part of this page could not load.',
];

const mountOptions: MountRegistryOptions = {
  onFailure: (failure) => {
    const message = RECOVERY_MESSAGES[failure.spec.label] || GENERIC_RECOVERY;
    if (failure.spec.label === 'composer-shell') mountBasicComposer(failure.host);
    /* A failed dynamic import usually means the tab still holds the previous
       build's entry document, so its chunk hashes no longer exist. Retrying
       cannot fix that; re-fetching the entry can, and the handoff below
       keeps whatever the reader had typed. */
    const reload =
      isImportLoadError(failure.error) && canReloadComposer()
        ? {
            run: reloadWithComposerDrafts,
            label: i18n('boot.composerReload', 'Reload page and keep draft'),
            failureMessage: i18n(
              'boot.composerReloadFailed',
              'Could not save the draft for reload. You can keep editing here.',
            ),
          }
        : undefined;
    return showMountRecovery(
      failure,
      i18n(...message),
      i18n('error.retry', 'Try again'),
      message[0],
      reload,
    );
  },
};

export function bootstrapReactCompatibilityRuntime(): void {
  registerAssistantTurnRenderer({ mount: mountAssistantTurn, releaseAll: releaseAssistantTurns });
  /* The slash palette's shell, state and keyboard handling stay in
     `chat/templateSlash.ts`; this installs the view it publishes to. */
  registerSlashPaletteView();
  publishReactChatRuntime({ type: 'state-synced', reason: 'react-bootstrap' });
  for (const id of ['newReplyPill', 'composerInputWrap']) {
    if (!shellHost(id)) throw new Error(`React mount target "#${id}" was not found.`);
  }
  configureMountRegistry(mountRegistryList());
  /* The app shell is hidden until authBoot resolves. Running the full
     registry here used to fetch every lazy overlay plus the TipTap editor
     while an unauthenticated visitor was still looking at the login gate.
     Keep only the lightweight sidebar nav and first-visit consent banner
     hydrated; mount the remaining app surfaces after auth reveals the shell. The
     registry is idempotent, so a second call only mounts hosts that were
     deferred. */
  runMountRegistry(document, {
    ...mountOptions,
    labels: new Set(['sidebar-nav', 'cookie-consent']),
  });
  const runtime = window as Window & {
    __socratesMountReactCompatibility?: () => void;
  };
  const mount = () => {
    runMountRegistry(document, mountOptions);
    warmAssistantTurnOnComposerIntent();
  };
  runtime.__socratesMountReactCompatibility = mount;
  registerReactCompatibilityMount(() => {
    if (document.documentElement.dataset.bootState === 'app') mount();
  });
}

/**
 * RN-13 — the assistant turn renderer left the entry closure. It used to be
 * preloaded on every authenticated idle boot, which added its chunk (tool
 * rows, evidence, visualization states) to readers who only opened the home
 * page. Start that fetch on the first sign of composer intent instead: by
 * the time the first message is sent the chunk is normally already parsed.
 */
function warmAssistantTurnOnComposerIntent(): void {
  const composerOwns = (target: EventTarget | null): boolean =>
    target instanceof Element &&
    target.closest('#composerInputWrap, #composerRoot, #topicComposerSlot, #chatComposerSlot') !==
      null;
  const warm = (): void => {
    for (const type of COMPOSER_INTENT_EVENTS) document.removeEventListener(type, onIntent, true);
    preloadAssistantTurn().catch((error: unknown) =>
      reportSwallow(error, 'react:preload-assistant-turn'),
    );
  };
  const onIntent = (event: Event): void => {
    /* Modifier keys alone (Tab, Ctrl, …) are not intent to write. */
    if (event instanceof KeyboardEvent && MODIFIER_KEYS.has(event.key)) return;
    if (composerOwns(event.target)) warm();
  };
  for (const type of COMPOSER_INTENT_EVENTS) document.addEventListener(type, onIntent, true);
}

const COMPOSER_INTENT_EVENTS = ['pointerdown', 'focusin', 'keydown'] as const;
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'Tab', 'CapsLock', 'Escape']);
