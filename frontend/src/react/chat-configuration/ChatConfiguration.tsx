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
  useChatConfigurationSnapshot,
} from './chatConfiguration.bridge';
import { EffortPanel, ModelPickerPanel, SpeedPanel } from './ChatConfigurationPanels';
import type {
  ChatConfigurationAnchor,
  ChatConfigurationSnapshot,
  ChatConfigurationView,
} from './types';
import { hasMobileComposerFocus } from '../../legacy/keyboard/geometry';
import { restingRect } from '../lib/restingRect';

/* Measure the live trigger and the current panel in the same layout pass.
 * Fixed positioning uses layout-viewport coordinates, including the visual
 * viewport offset on mobile when the keyboard or browser chrome moves. */
function popoverStyle(
  anchor: ChatConfigurationAnchor,
  triggerId: string | null,
  menu: HTMLElement,
): CSSProperties {
  const viewport = window.visualViewport;
  const x = viewport?.offsetLeft ?? 0;
  const y = viewport?.offsetTop ?? 0;
  const w = viewport?.width ?? window.innerWidth;
  const h = viewport?.height ?? window.innerHeight;
  const gap = 8;
  const mobile = w <= 768;
  const edge = mobile ? 12 : gap;
  const width = mobile ? Math.max(0, w - 24) : Math.max(0, Math.min(336, w - 2 * gap));
  const above = Math.max(0, anchor.top - y - 2 * gap);
  const below = Math.max(0, y + h - anchor.bottom - 2 * gap);
  const composer = triggerId === 'composerToolsBtn' || triggerId === 'effortTrigger';
  const modelList = menu.querySelector('.chat-config-model-list');
  const clippedModels = modelList ? modelList.scrollHeight - modelList.clientHeight : 0;
  const naturalHeight =
    Math.max(menu.offsetHeight, menu.scrollHeight + menu.offsetHeight - menu.clientHeight) +
    clippedModels;
  const opensAbove = composer
    ? above >= Math.min(naturalHeight, 120) || above >= below
    : below < naturalHeight && above > below;
  const maxHeight = Math.min(420, opensAbove ? above : below);
  const height = Math.min(naturalHeight, maxHeight);
  const left = Math.max(
    x + edge,
    Math.min(composer ? anchor.right - width : anchor.left, x + w - width - edge),
  );
  const top = opensAbove ? anchor.top - gap - height : anchor.bottom + gap;
  return {
    left,
    top: Math.max(y + gap, top),
    bottom: 'auto',
    width,
    maxHeight,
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
  const [position, setPosition] = useState<CSSProperties>({ visibility: 'hidden' });
  useLayoutEffect(() => {
    const menu = popRef.current;
    if (!menu) return;
    let frame = 0;
    const update = () => {
      const trigger = snapshot.triggerId ? document.getElementById(snapshot.triggerId) : null;
      const anchor = trigger?.getClientRects().length ? restingRect(trigger) : snapshot.anchorRect;
      if (!anchor) return;
      const next = popoverStyle(anchor, snapshot.triggerId, menu);
      setPosition((previous) =>
        Object.keys(next).every(
          (key) => previous[key as keyof CSSProperties] === next[key as keyof CSSProperties],
        ) && previous.visibility !== 'hidden'
          ? previous
          : next,
      );
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(menu);
    const trigger = snapshot.triggerId ? document.getElementById(snapshot.triggerId) : null;
    if (trigger) {
      observer.observe(trigger);
      const composer = trigger.closest('#composerInputWrap');
      if (composer) observer.observe(composer);
    }
    update();
    schedule();
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    window.visualViewport?.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('scroll', schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      window.visualViewport?.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('scroll', schedule);
    };
  }, [snapshot.triggerId, snapshot.anchorRect, view]);
  const activeCapabilities = snapshot.providers.find(
    (provider) => provider.id === snapshot.activeId,
  )?.capabilities;
  const [effort, setEffort] = useState<ReasoningEffort>(() =>
    resolveEffectiveEffort(snapshot.effort, activeCapabilities),
  );
  const [speed, setSpeed] = useState<ResponseSpeed>(snapshot.speed);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      // A pointer-opened menu must not take focus away from the active IME.
      // Keyboard-opened menus still receive the normal initial focus.
      if (hasMobileComposerFocus()) return;
      const target = popRef.current?.querySelector<HTMLElement>('[data-initial-focus]');
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [view]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (popRef.current?.contains(target)) return;
      if (target?.closest?.('.effort-trigger, [data-chat-config-trigger]')) return;
      // The outside target owns focus; do not steal it back to the trigger.
      closeChatConfiguration(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (view === 'main') closeChatConfiguration();
      else setView('main');
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [view]);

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
    const returnFocus = snapshot.triggerId ? document.getElementById(snapshot.triggerId) : null;
    closeChatConfiguration(false);
    void openSettings({ section: 'models', returnFocus });
  };

  return (
    <div
      ref={popRef}
      className="chat-config-pop"
      role="dialog"
      aria-label={i18n('chatconfig.title', 'Chat settings')}
      style={position}
    >
      {view === 'main' ? (
        <ModelPickerPanel
          providers={snapshot.providers}
          activeId={snapshot.activeId}
          effort={effort}
          speed={speed}
          onPickModel={pickModel}
          onOpenEffort={() => setView('effort')}
          onOpenSpeed={() => setView('speed')}
          onOpenSettings={openModelSettings}
        />
      ) : null}
      {view === 'effort' ? (
        <EffortPanel
          effort={effort}
          speed={speed}
          supportsInstant={activeCapabilities?.supportsInstant !== false}
          onBack={() => setView('main')}
          onCommit={commitPreferences}
        />
      ) : null}
      {view === 'speed' ? (
        <SpeedPanel
          effort={effort}
          speed={speed}
          onBack={() => setView('main')}
          onCommit={(nextEffort, nextSpeed) => {
            commitPreferences(nextEffort, nextSpeed);
            setView('main');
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
