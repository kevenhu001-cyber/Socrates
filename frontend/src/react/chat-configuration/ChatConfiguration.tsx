import { shellHost } from '../../ui/shellHosts.ts';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  QuickModelHeader,
  ManageModelsButton,
  ModelPickerPanel,
  PreferenceLinks,
  PreferencePanel,
} from './ChatConfigurationPanels';
import type { ChatConfigurationAnchor, ChatConfigurationSnapshot } from './types';
import { hasMobileComposerFocus } from '../../composer/keyboardGeometry.ts';
import { restingRect } from '../lib/restingRect';
import { prefersMinimalSurfaceMotion } from '../../ui/motion/index';
import { composerLifecycleStore } from '../../composer/lifecycle.store';
import { readMenuViewport } from '../lib/menuViewport';

/* Keep the same trigger edge as the panel changes. Fixed coordinates are
 * bounded by the visual viewport, including when the phone keyboard opens. */
function popoverStyle(
  anchor: ChatConfigurationAnchor,
  triggerId: string | null,
  viewport: NonNullable<ReturnType<typeof readMenuViewport>>,
  view: 'main' | 'effort' | 'speed',
  compactPresentation: boolean,
): CSSProperties {
  const { left: x, top: y, width: w, height: h, mobile } = viewport;
  const gap = 8;
  const edge = mobile ? 12 : gap;
  const width = Math.max(0, Math.min(compactPresentation ? 248 : 344, w - 2 * edge));
  const anchorTop = Math.max(y, Math.min(anchor.top, y + h));
  const anchorBottom = Math.max(y, Math.min(anchor.bottom, y + h));
  const above = Math.max(0, anchorTop - y - 2 * gap);
  const below = Math.max(0, y + h - anchorBottom - 2 * gap);
  const composer = triggerId === 'composerToolsBtn' || triggerId === 'effortTrigger';
  const cap = Math.min(520, h * (mobile ? 0.68 : 0.72));
  // Short menus belong beneath the trigger whenever they fit; the maximum
  // scroll height must not be mistaken for the menu's actual needed space.
  const preferredSpace =
    view === 'main' ? (compactPresentation ? 176 : 300) : compactPresentation ? 108 : 160;
  const opensAbove = below < preferredSpace && above > below;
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

function isQuickEffortEntry(snapshot: ChatConfigurationSnapshot): boolean {
  return snapshot.initialView === 'effort' && snapshot.triggerId === 'effortTrigger';
}

export function ChatConfiguration() {
  const snapshot = useChatConfigurationSnapshot();
  const [previousQuick, setPreviousQuick] = useState<ChatConfigurationSnapshot | null>(null);
  useLayoutEffect(() => {
    if (snapshot.open) {
      setPreviousQuick(isQuickEffortEntry(snapshot) ? snapshot : null);
    } else if (prefersMinimalSurfaceMotion()) {
      setPreviousQuick(null);
    }
  }, [snapshot]);

  useEffect(() => {
    if (snapshot.open || !previousQuick) return;
    // Transition ends first. The timeout also releases hidden or detached nodes.
    const timeout = window.setTimeout(() => setPreviousQuick(null), 180);
    return () => window.clearTimeout(timeout);
  }, [snapshot.open, previousQuick]);

  const visible = snapshot.open ? snapshot : previousQuick;
  if (!visible) return null;
  return (
    <ConfigurationPopover
      key={visible.revision}
      snapshot={visible}
      closing={!snapshot.open}
      onExit={() => setPreviousQuick(null)}
    />
  );
}

function ConfigurationPopover({
  snapshot,
  closing,
  onExit,
}: {
  snapshot: ChatConfigurationSnapshot;
  closing: boolean;
  onExit: () => void;
}) {
  const popRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const [view, setView] = useState<'main' | 'effort' | 'speed'>(snapshot.initialView);
  const quickEntry = isQuickEffortEntry(snapshot);
  const quickEffort = quickEntry && view === 'effort';
  const compactPresentation = quickEntry || snapshot.compactModels === true;
  const quickModels = compactPresentation && view === 'main';
  const returnPreference = useRef<'effort' | 'speed' | null>(null);
  const backToModels = useCallback(() => {
    if (view !== 'main' && !quickEffort) returnPreference.current = view;
    setView('main');
  }, [view, quickEffort]);
  useLayoutEffect(() => {
    if (closing) return;
    const { drafts } = composerLifecycleStore.getState();
    // Freeze this decision across focus changes inside the popover.
    const protectDraft = hasMobileComposerFocus() || Boolean(drafts.topic.trim());
    let frame = 0;
    const update = () => {
      const viewport = readMenuViewport();
      if (!viewport) return;
      const trigger = snapshot.triggerId ? shellHost(snapshot.triggerId) : null;
      const composer = trigger?.closest<HTMLElement>('.composer-shell');
      const triggerRect = trigger?.getClientRects().length
        ? restingRect(trigger)
        : snapshot.anchorRect;
      const composerRect = composer?.getClientRects().length ? restingRect(composer) : null;
      // At rest, float immediately above the quick chip. Clear the entire
      // composer while editing or if the soft keyboard compresses the view.
      const imeLikely =
        document.documentElement.dataset.keyboardOpen === 'true' ||
        viewport.layoutHeight - viewport.height >= 80;
      const clearComposer = !compactPresentation || protectDraft || imeLikely;
      const anchor =
        triggerRect && composerRect && clearComposer
          ? {
              left: triggerRect.left,
              right: triggerRect.right,
              top: composerRect.top,
              bottom: composerRect.bottom,
            }
          : triggerRect;
      if (!anchor) return;
      const next = popoverStyle(anchor, snapshot.triggerId, viewport, view, compactPresentation);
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
  }, [snapshot.triggerId, snapshot.anchorRect, view, compactPresentation, closing]);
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
    if (!positioned || !menu || closing) return;
    // Keep the active phone keyboard open while using its composer popover.
    if (hasMobileComposerFocus()) return;
    const detailTarget =
      view === 'effort'
        ? menu.querySelector<HTMLElement>('[data-chat-config-focus="effort"]')
        : view === 'speed'
          ? menu.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
          : null;
    const preferenceTarget =
      view === 'main' && returnPreference.current
        ? menu.querySelector<HTMLElement>(
            `[data-chat-config-focus="${returnPreference.current}-link"]`,
          )
        : null;
    if (view === 'main') returnPreference.current = null;
    const target =
      preferenceTarget ??
      detailTarget ??
      menu.querySelector<HTMLElement>('[data-chat-config-focus="model"]') ??
      menu.querySelector<HTMLElement>('.chat-config-back') ??
      menu.querySelector<HTMLElement>('[data-chat-config-focus="manage"]');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  }, [positioned, view, closing]);

  useEffect(() => {
    if (closing) return;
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
      if (view !== 'main' && !quickEffort) backToModels();
      else closeChatConfiguration();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [view, quickEffort, backToModels, closing]);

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

  if (!position || (closing && (!quickEffort || prefersMinimalSurfaceMotion()))) return null;

  return (
    <div
      ref={popRef}
      className="chat-config-pop"
      data-effort-quick={quickEffort ? 'true' : undefined}
      data-models-quick={quickModels ? 'true' : undefined}
      data-effort-exit={closing ? '' : undefined}
      aria-hidden={closing || undefined}
      inert={closing}
      onTransitionEnd={(event) => {
        if (closing && event.target === event.currentTarget && event.propertyName === 'opacity') {
          onExit();
        }
      }}
      role="dialog"
      aria-label={i18n('chatconfig.title', 'Chat settings')}
      style={position}
    >
      {view === 'main' ? (
        <>
          <div className="chat-config-content">
            {quickModels ? (
              <QuickModelHeader
                onBack={quickEntry ? () => setView('effort') : undefined}
                onManage={openModelSettings}
              />
            ) : null}
            <ModelPickerPanel
              providers={providers}
              activeId={activeId}
              onPickModel={pickModel}
              compact={quickModels}
            />
            {quickModels ? null : (
              <>
                <p className="chat-config-section-label">
                  {i18n('chatconfig.responseSettings', 'Response settings')}
                </p>
                <PreferenceLinks
                  effort={effort}
                  speed={speed}
                  supportsEffort={activeCapabilities?.supportsEffort !== false}
                  onEffort={() => setView('effort')}
                  onSpeed={() => setView('speed')}
                />
              </>
            )}
          </div>
          {quickModels ? null : <ManageModelsButton onClick={openModelSettings} />}
        </>
      ) : (
        <PreferencePanel
          view={view}
          effort={effort}
          speed={speed}
          supportsInstant={activeCapabilities?.supportsInstant !== false}
          quickEffort={quickEffort}
          onBack={backToModels}
          onEffortChange={(value) => commitPreferences(value, speed)}
          onSpeedChange={(value) => commitPreferences(storedEffort, value)}
        />
      )}
    </div>
  );
}

export function mountChatConfiguration(): void {
  const host = ensureBodyContainer('chatConfigurationReactRoot');
  mountOwnedRoot(host, 'chat-configuration', <ChatConfiguration />);
}
