/* first side-effect import, so the in-memory
   localStorage/sessionStorage shim is installed before the app modules
   below it (state/store.ts, i18n/index.ts, providers.js, displayPrefs.js, …)
   evaluate and touch storage. Without this ordering, first-party storage
   calls made during module evaluation can fire one
   "Tracking Prevention blocked access to storage" warning each
   before the shim's IIFE kicks in.

   The guarantee is RELATIVE, not absolute: `batchStorage.js` itself imports
   `legacy/toast.js`, and ES modules evaluate a module's dependencies before the
   module, so anything reaching storage from inside that transitive graph runs
   before the shim is in place. What protects the ordering is the bundler
   honoring declaration order for side-effect-only imports — which is exactly
   what `e2e/storage-bootstrap.spec.mjs` pins (currently exactly one bundled
   storage read escapes the shim). Move this import, add one above it, or let
   a new early import reach storage and that spec fails. Treat the spec as the
   contract, not this comment. */
import { appShellHost, shellHost } from './ui/shellHosts.ts';
import { registerTranscriptShell } from './ui/transcriptHost.ts';
import './batchStorage.ts';
import './vendor/init.ts';
/* Auth boot owns the preflight → reveal sequence. */
import './auth/boot/index.ts';
/* Register page adapters before bootstrap publishes the active destination. */
import './sidebar/navigation.adapters.ts';
import './tutorSocratic.ts';
import './app/legacyBridge.ts';
import './app/errorGuard.ts';
import './render/katexRefresh.js';
import { preloadRenderRuntime } from './render/preloadRuntime.ts';
import { initCookieConsent } from './cookieConsent.ts';
import { initChatComposerReserve } from './chat/turn/scroll.ts';
import { initKeyboardLift } from './composer/keyboardLift.ts';
import { initAndroidBridge } from './native/androidBridge.ts';
import { initTopicFocusAssist } from './chat/topicFocusAssist.ts';
import { installKeyboardShortcuts } from './app/keyboardShortcuts.ts';
import { initSidebarDrag } from './sidebar/sidebarResize.ts';
import { initSidebarChrome } from './sidebar/sidebarChrome.ts';
import { wireScrollPill } from './chat/turn/scrollPill.ts';
import { loadMemories } from './storage/memoryStore.ts';
import { initLinkFavicons } from './ui/linkFavicons.ts';
import { installLayoutStateMirror } from './app/layoutStateMirror.ts';
import { installDiagnosticFlowActions } from './tutor/diagnosticFlow.ts';
import { isInAuthGraceWindow } from './auth/sessionIdentity.ts';
import { handleAuthExpired } from './app/lifecycle/index.ts';
import { installLiveTurnRetryListener } from './chat/liveTurn.ts';
import { initTheme, loadDisplayPrefs } from './displayPrefs.ts';
import { syncWebSearchUI } from './chat/webSearchToggle.ts';
import { bootstrapApp } from './app/bootstrap.ts';
import { installWidgetRuntime } from './app/widgetSetup.ts';
import { loadTonePreset } from './config/tonePresets.ts';
import { installAuthHooks } from './util/api/index.ts';
import { syncAppModeUI, syncSidebarForMode } from './config/providers.ts';

initCookieConsent({ privacyUrl: 'https://topodrive.top/privacy' });
initLinkFavicons();

installLayoutStateMirror();

wireScrollPill();

initSidebarChrome();

initTheme();

loadDisplayPrefs();

initSidebarDrag();

installKeyboardShortcuts();

/* Share one keyboard session between responsive layout and the native bridge. */
const keyboardLift = initKeyboardLift({
  inputs: [shellHost('composerInputWrap')].filter(
    (element): element is HTMLElement => element !== null,
  ),
  container: appShellHost(),
});

if (typeof window !== 'undefined') {
  (window as unknown as { __socratesKeyboard?: typeof keyboardLift }).__socratesKeyboard =
    keyboardLift;
}
initAndroidBridge();
initTopicFocusAssist();

/* Resolve the transcript shell once and share it: scroll setup runs before
   React claims the node, and later readers ask the transcript host owner. */
const initialMsgList = shellHost('msgList');
registerTranscriptShell(initialMsgList);

(function initMsgScrollbar() {
  const ml = initialMsgList;
  if (!ml) return;
  let timer: number | null | undefined = null;
  let ticking = false;
  /* scroll fires per frame while velocityScrollTo drives
     scrollTop (and per wheel tick while the reader scrolls). Coalesce the
     class write + timer reset to one rAF so rapid events share a single DOM
     touch; passive because the handler never cancels the scroll. */
  const raf =
    typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame
      : function (cb: TimerHandler) {
          return setTimeout(cb, 16);
        };
  ml.addEventListener(
    'scroll',
    function () {
      if (ticking) return;
      ticking = true;
      raf(function () {
        ticking = false;
        if (!ml.classList.contains('scrollbar-visible')) ml.classList.add('scrollbar-visible');
        clearTimeout(timer ?? undefined);
        timer = setTimeout(function () {
          ml.classList.remove('scrollbar-visible');
        }, 1500);
      });
    },
    { passive: true },
  );
})();
initChatComposerReserve({ list: initialMsgList });

installDiagnosticFlowActions();

installLiveTurnRetryListener();

installWidgetRuntime();

/* Install auth recovery before bootstrap can start API-backed work. */
installAuthHooks({ on401: handleAuthExpired, isInGraceWindow: isInAuthGraceWindow });

function startApplication(): void {
  bootstrapApp({
    syncWebSearchUI,
    syncAppModeUI,
    syncSidebarForMode,
    loadTonePreset,
    loadMemories,
  });
  // Warm charts only when a visualization tool appears.
  preloadRenderRuntime();
}

/* Browser automation installs its receiver before navigation. Ordinary
 * production visits never load the test-only state/action graph. Keep
 * fixture installation ahead of app bootstrap for deterministic E2E setup. */
if (
  typeof (window as Window & { __installSocratesTestState?: unknown })
    .__installSocratesTestState === 'function'
) {
  void import('./app/testState.ts').then(
    ({ installTestState }) => {
      installTestState();
      startApplication();
    },
    (error: unknown) => {
      console.error('[test-state] failed to initialize', error);
      startApplication();
    },
  );
} else {
  startApplication();
}
