import { shellHost } from '../../ui/shellHosts.ts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

import {
  saveChatPreferences,
  type ReasoningEffort,
  type ResponseSpeed,
} from '../../config/chatPreferences';
import { resolveEffectiveEffort } from '../../config/effectiveEffort';
import { setActiveProvider } from '../../config/providerConfig.service.ts';
import { i18n } from '../../ui/legacyI18n.ts';
import { mountOwnedRoot } from '../lib/boot/ownedRoot';
import { ensureBodyContainer } from '../lib/boot/mountContainer';
import { openSettings } from '../settings/settings.service.ts';
import {
  closeChatConfiguration,
  installChatConfigurationBridge,
  setChatConfigurationView,
  useChatConfigurationSnapshot,
} from './chatConfiguration.bridge';
import {
  EffortPanel,
  ModelPickerPanel,
  ModelSettingsPanel,
  SpeedPanel,
} from './ChatConfigurationPanels';
import type {
  ChatConfigurationAnchor,
  ChatConfigurationSnapshot,
  ChatConfigurationView,
} from './types';
import { hasMobileComposerFocus } from '../../composer/keyboardGeometry.ts';
import { restingRect } from '../lib/restingRect';
import { readMenuViewport } from '../lib/menuViewport';

/* Keep the same trigger edge as the panel changes. Fixed coordinates are
 * bounded by the visual viewport, including when the phone keyboard opens. */
function popoverStyle(
  anchor: ChatConfigurationAnchor,
  triggerId: string | null,
  singleModel: boolean,
): CSSProperties | null {
  const viewport = readMenuViewport();
  if (!viewport) return null;
  const { left: x, top: y, width: w, height: h, mobile } = viewport;
  const gap = 8;
  const edge = mobile ? 12 : gap;
  const width = Math.max(0, Math.min(mobile || singleModel ? 252 : 304, w - 2 * edge));
  const anchorTop = Math.max(y, Math.min(anchor.top, y + h));
  const anchorBottom = Math.max(y, Math.min(anchor.bottom, y + h));
  const above = Math.max(0, anchorTop - y - 2 * gap);
  const below = Math.max(0, y + h - anchorBottom - 2 * gap);
  const composer = triggerId === 'composerToolsBtn' || triggerId === 'effortTrigger';
  const cap = Math.min(360, h * (mobile ? 0.45 : 0.55));
  const opensAbove = composer ? above >= cap || above >= below : below < cap && above > below;
  const space = opensAbove ? above : below;
  const overlay = space < Math.min(cap, 120);
  const idealLeft = composer ? anchor.right - width : anchor.left;
  const left = Math.max(x + edge, Math.min(idealLeft, x + w - width - edge));
  return {
    left,
    top: overlay ? y + gap : opensAbove ? 'auto' : anchorBottom + gap,
    bottom: !overlay && opensAbove ? viewport.layoutHeight - anchorTop + gap : 'auto',
    width,
    maxHeight: Math.min(cap, overlay ? Math.max(0, h - 2 * gap) : space),
  };
}

export function ChatConfiguration() {
  const snapshot = useChatConfigurationSnapshot();
  return snapshot.open ? (
    <ConfigurationPopover key={snapshot.revision} snapshot={snapshot} />
  ) : null;
}

function ConfigurationPopover({ snapshot }: { snapshot: ChatConfigurationSnapshot }) {
  const popRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<ChatConfigurationView>(snapshot.initialView);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const [openedSettings, setOpenedSettings] = useState(false);
  const singleModel = snapshot.providers.length === 1;
  const settingsParent = openedSettings ? 'settings' : 'main';
  const back = () => {
    if (view === 'settings') {
      setOpenedSettings(false);
      setView('main');
    } else {
      setView(settingsParent);
    }
  };
  useLayoutEffect(() => {
    let frame = 0;
    const update = () => {
      const trigger = snapshot.triggerId ? shellHost(snapshot.triggerId) : null;
      const anchor = trigger?.getClientRects().length ? restingRect(trigger) : snapshot.anchorRect;
      if (!anchor) return;
      const next = popoverStyle(anchor, snapshot.triggerId, singleModel);
      if (!next) return;
      setPosition((previous) =>
        previous &&
        Object.keys(next).every(
          (key) => previous[key as keyof CSSProperties] === next[key as keyof CSSProperties],
        )
          ? previous
          : next,
      );
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    const trigger = snapshot.triggerId ? shellHost(snapshot.triggerId) : null;
    if (trigger) {
      observer?.observe(trigger);
      const composer = trigger.closest('#composerInputWrap');
      if (composer) observer?.observe(composer);
    }
    update();
    schedule();
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    window.visualViewport?.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('scroll', schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      window.visualViewport?.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('scroll', schedule);
    };
  }, [snapshot.triggerId, snapshot.anchorRect, singleModel]);
  const activeCapabilities = snapshot.providers.find(
    (provider) => provider.id === snapshot.activeId,
  )?.capabilities;
  const [effort, setEffort] = useState<ReasoningEffort>(() =>
    resolveEffectiveEffort(snapshot.effort, activeCapabilities),
  );
  const [speed, setSpeed] = useState<ResponseSpeed>(snapshot.speed);

  const positioned = position !== null;
  useLayoutEffect(() => {
    setChatConfigurationView(view);
    const menu = popRef.current;
    if (!positioned || !menu) return;
    menu.scrollTop = 0;
    // Keep the active phone keyboard open while using its composer popover.
    if (hasMobileComposerFocus()) return;
    const target = menu.querySelector<HTMLElement>('[data-initial-focus]');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  }, [positioned, view]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (popRef.current?.contains(target)) return;
      if (target?.closest?.('.effort-trigger, [data-chat-config-trigger]')) return;
      // The outside target owns focus; do not steal it back to the trigger.
      closeChatConfiguration(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      if (view === 'main' || (view === snapshot.initialView && !openedSettings)) {
        closeChatConfiguration();
      } else if (view === 'settings') {
        setOpenedSettings(false);
        setView('main');
      } else {
        setView(settingsParent);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [openedSettings, settingsParent, snapshot.initialView, view]);

  const commitPreferences = (nextEffort: ReasoningEffort, nextSpeed: ResponseSpeed) => {
    setEffort(nextEffort);
    setSpeed(nextSpeed);
    saveChatPreferences(nextEffort, nextSpeed);
  };

  const pickModel = (id: string) => {
    if (id && id !== snapshot.activeId) void setActiveProvider(id);
    closeChatConfiguration();
  };

  const openModelSettings = () => {
    const returnFocus = snapshot.triggerId ? shellHost(snapshot.triggerId) : null;
    closeChatConfiguration(false);
    void openSettings({ section: 'models', returnFocus });
  };

  const compact = snapshot.triggerId === 'effortTrigger';

  if (!position) return null;

  return (
    <div
      ref={popRef}
      className={`chat-config-pop${view === 'main' ? ' chat-config-picker' : ''}${compact || singleModel ? ' chat-config-compact' : ''}`}
      role="dialog"
      aria-label={i18n('chatconfig.title', 'Chat settings')}
      style={position}
    >
      {view === 'main' ? (
        <ModelPickerPanel
          providers={snapshot.providers}
          activeId={snapshot.activeId}
          compact={compact}
          onPickModel={pickModel}
          onOpenSettings={() => {
            setOpenedSettings(true);
            setView('settings');
          }}
        />
      ) : null}
      {view === 'settings' ? (
        <ModelSettingsPanel
          effort={effort}
          speed={speed}
          showEffort={activeCapabilities?.supportsEffort !== false}
          onBack={back}
          onOpenEffort={() => setView('effort')}
          onOpenSpeed={() => setView('speed')}
          onManageModels={openModelSettings}
        />
      ) : null}
      {view === 'effort' ? (
        <EffortPanel
          effort={effort}
          speed={speed}
          compact={compact}
          supportsInstant={activeCapabilities?.supportsInstant !== false}
          onBack={back}
          backToSettings={settingsParent === 'settings'}
          onCommit={commitPreferences}
        />
      ) : null}
      {view === 'speed' ? (
        <SpeedPanel
          effort={effort}
          speed={speed}
          onBack={back}
          backToSettings={settingsParent === 'settings'}
          onCommit={(nextEffort, nextSpeed) => {
            commitPreferences(nextEffort, nextSpeed);
            setView(settingsParent);
          }}
        />
      ) : null}
    </div>
  );
}

export function mountChatConfiguration(): void {
  const host = ensureBodyContainer('chatConfigurationReactRoot');
  mountOwnedRoot(host, 'chat-configuration', <ChatConfiguration />, installChatConfigurationBridge);
}
