import { shellHost } from '../../ui/shellHosts.ts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

import {
  saveChatPreferences,
  type ReasoningEffort,
  type ResponseSpeed,
} from '../../config/chatPreferences';
import { resolveEffectiveEffort } from '../../config/effectiveEffort';
import { isProviderSelectable, setActiveProvider } from '../../config/providerConfig.service.ts';
import { useProviderConfigStore } from '../../config/providerConfig.store';
import { useStoredReasoningEffort, useStoredResponseSpeed } from './useChatConfigurationLabels';
import { useLocaleRefresh } from '../rn/WebUiTheme';
import { i18n } from '../../ui/legacyI18n.ts';
import { mountOwnedRoot } from '../lib/boot/ownedRoot';
import { ensureBodyContainer } from '../lib/boot/mountContainer';
import { openSettings } from '../settings/settings.service.ts';
import { closeChatConfiguration, useChatConfigurationSnapshot } from './chatConfiguration.store';
import {
  ManageModelsButton,
  ModelPickerPanel,
  ResponsePreferences,
} from './ChatConfigurationPanels';
import type { ChatConfigurationAnchor, ChatConfigurationSnapshot } from './types';
import { hasMobileComposerFocus } from '../../composer/keyboardGeometry.ts';
import { restingRect } from '../lib/restingRect';
import { readMenuViewport } from '../lib/menuViewport';

/* Keep the same trigger edge as the panel changes. Fixed coordinates are
 * bounded by the visual viewport, including when the phone keyboard opens. */
function popoverStyle(
  anchor: ChatConfigurationAnchor,
  triggerId: string | null,
  viewport: NonNullable<ReturnType<typeof readMenuViewport>>,
): CSSProperties {
  const { left: x, top: y, width: w, height: h, mobile } = viewport;
  const gap = 8;
  const edge = mobile ? 12 : gap;
  const width = Math.max(0, Math.min(mobile ? 420 : 380, w - 2 * edge));
  const anchorTop = Math.max(y, Math.min(anchor.top, y + h));
  const anchorBottom = Math.max(y, Math.min(anchor.bottom, y + h));
  const above = Math.max(0, anchorTop - y - 2 * gap);
  const below = Math.max(0, y + h - anchorBottom - 2 * gap);
  const composer = triggerId === 'composerToolsBtn' || triggerId === 'effortTrigger';
  const cap = Math.min(520, h * (mobile ? 0.68 : 0.72));
  const opensAbove = composer ? above >= cap || above >= below : below < cap && above > below;
  const space = opensAbove ? above : below;
  const overlay = space < Math.min(cap, 120);
  const idealLeft = composer ? anchor.right - width : anchor.left;
  const left = mobile
    ? x + (w - width) / 2
    : Math.max(x + edge, Math.min(idealLeft, x + w - width - edge));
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
  const [position, setPosition] = useState<CSSProperties | null>(null);
  useLayoutEffect(() => {
    let frame = 0;
    const update = () => {
      const viewport = readMenuViewport();
      if (!viewport) return;
      const trigger = snapshot.triggerId ? shellHost(snapshot.triggerId) : null;
      const composer = trigger?.closest<HTMLElement>('.composer-shell');
      const source = viewport.mobile ? (composer ?? trigger) : trigger;
      const anchor = source?.getClientRects().length ? restingRect(source) : snapshot.anchorRect;
      if (!anchor) return;
      const next = popoverStyle(anchor, snapshot.triggerId, viewport);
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
  }, [snapshot.triggerId, snapshot.anchorRect]);
  useLocaleRefresh();
  const providers = useProviderConfigStore((state) => state.providers).filter(isProviderSelectable);
  const activeId = useProviderConfigStore((state) => state.activeId) ?? '';
  const activeCapabilities = providers.find((provider) => provider.id === activeId)?.capabilities;
  const storedEffort = useStoredReasoningEffort();
  const effort = resolveEffectiveEffort(storedEffort, activeCapabilities);
  const speed = useStoredResponseSpeed();

  const positioned = position !== null;
  useLayoutEffect(() => {
    const menu = popRef.current;
    if (!positioned || !menu) return;
    // Keep the active phone keyboard open while using its composer popover.
    if (hasMobileComposerFocus()) return;
    const effortTarget =
      snapshot.initialView === 'effort'
        ? menu.querySelector<HTMLElement>('[data-chat-config-focus="effort"] [aria-checked="true"]')
        : null;
    const target =
      effortTarget ??
      menu.querySelector<HTMLElement>('[data-chat-config-focus="model"]') ??
      menu.querySelector<HTMLElement>('[data-chat-config-focus="manage"]');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  }, [positioned, snapshot.initialView]);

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
      closeChatConfiguration();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);

  const commitPreferences = (nextEffort: ReasoningEffort, nextSpeed: ResponseSpeed) => {
    saveChatPreferences(nextEffort, nextSpeed);
  };

  const pickModel = (id: string) => {
    if (id && id !== activeId) void setActiveProvider(id);
    closeChatConfiguration();
  };

  const openModelSettings = () => {
    const returnFocus = snapshot.triggerId ? shellHost(snapshot.triggerId) : null;
    closeChatConfiguration(false);
    void openSettings({ section: 'models', returnFocus });
  };

  if (!position) return null;

  return (
    <div
      ref={popRef}
      className="chat-config-pop"
      role="dialog"
      aria-label={i18n('chatconfig.title', 'Chat settings')}
      style={position}
    >
      <div className="chat-config-content">
        <ModelPickerPanel providers={providers} activeId={activeId} onPickModel={pickModel} />
        <ResponsePreferences
          effort={effort}
          speed={speed}
          supportsEffort={activeCapabilities?.supportsEffort !== false}
          supportsInstant={activeCapabilities?.supportsInstant !== false}
          onEffortChange={(value) => commitPreferences(value, speed)}
          onSpeedChange={(value) => commitPreferences(storedEffort, value)}
        />
      </div>
      <ManageModelsButton onClick={openModelSettings} />
    </div>
  );
}

export function mountChatConfiguration(): void {
  const host = ensureBodyContainer('chatConfigurationReactRoot');
  mountOwnedRoot(host, 'chat-configuration', <ChatConfiguration />);
}
