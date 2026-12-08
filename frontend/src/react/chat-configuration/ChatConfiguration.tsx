import { shellHost } from '../../ui/shellHosts.ts';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, RefObject, TransitionEvent } from 'react';

import {
  saveChatPreferences,
  type ReasoningEffort,
  type ResponseSpeed,
} from '../../config/chatPreferences';
import { resolveEffectiveEffort } from '../../config/effectiveEffort';
import { isProviderSelectable, setActiveProvider } from '../../config/providerConfig.service.ts';
import { useProviderConfigStore } from '../../config/providerConfig.store';
import {
  effortLabel,
  useStoredReasoningEffort,
  useStoredResponseSpeed,
} from './useChatConfigurationLabels';
import { useLocaleRefresh } from '../rn/WebUiTheme';
import { i18n } from '../../ui/legacyI18n.ts';
import { mountOwnedRoot } from '../lib/boot/ownedRoot';
import { ensureBodyContainer } from '../lib/boot/mountContainer';
import { openSettings } from '../settings/settings.service.ts';
import { closeChatConfiguration, useChatConfigurationSnapshot } from './chatConfiguration.store';
import {
  QuickModelHeader,
  ManageModelsButton,
  ModelInfoPanel,
  ModelPickerPanel,
  PreferenceLinks,
  PreferencePanel,
} from './ChatConfigurationPanels';
import type { ChatConfigurationAnchor, ChatConfigurationSnapshot } from './types';
import type { ProviderConfig } from '../../config/providerConfig.types';
import { hasMobileComposerFocus } from '../../composer/keyboardGeometry.ts';
import { restingRect } from '../lib/restingRect';
import { prefersMinimalSurfaceMotion } from '../../ui/motion/index';
import { composerLifecycleStore } from '../../composer/lifecycle.store';
import { readMenuViewport } from '../lib/menuViewport';

type PopoverView = 'main' | 'effort' | 'speed' | 'info';
type PreferenceView = 'effort' | 'speed';

const POPOVER_GAP = 8;
const POPOVER_EDGE_PHONE = 12;

function popoverWidth(compact: boolean, viewportWidth: number, edge: number): number {
  const widest = compact ? 256 : 396;
  return Math.max(0, Math.min(widest, viewportWidth - 2 * edge));
}

/* Short menus belong beneath the trigger whenever they fit; the maximum
 * scroll height must not be mistaken for the menu's actual needed space. */
function preferredSpace(view: PopoverView, compact: boolean): number {
  if (view !== 'main') return compact ? 108 : 160;
  /* The model list is the body of this panel: it should claim the space a
     desktop viewport can spare instead of opening as a short menu. */
  return compact ? 230 : 390;
}

/* Keep the same trigger edge as the panel changes. Fixed coordinates are
 * bounded by the visual viewport, including when the phone keyboard opens. */
function verticalPlacement(
  overlay: boolean,
  opensAbove: boolean,
  viewportTop: number,
  layoutHeight: number,
  anchorTop: number,
  anchorBottom: number,
  maxHeight: number,
): Pick<CSSProperties, 'top' | 'bottom' | 'maxHeight'> {
  if (overlay) return { top: viewportTop + POPOVER_GAP, bottom: 'auto', maxHeight };
  if (opensAbove) {
    return { top: 'auto', bottom: layoutHeight - anchorTop + POPOVER_GAP, maxHeight };
  }
  return { top: anchorBottom + POPOVER_GAP, bottom: 'auto', maxHeight };
}

function popoverStyle(
  anchor: ChatConfigurationAnchor,
  triggerId: string | null,
  viewport: NonNullable<ReturnType<typeof readMenuViewport>>,
  view: PopoverView,
  compactPresentation: boolean,
): CSSProperties {
  const {
    left: viewportLeft,
    top: viewportTop,
    width: viewportWidth,
    height,
    layoutHeight,
    mobile,
  } = viewport;
  const edge = mobile ? POPOVER_EDGE_PHONE : POPOVER_GAP;
  const width = popoverWidth(compactPresentation, viewportWidth, edge);
  const anchorTop = Math.max(viewportTop, Math.min(anchor.top, viewportTop + height));
  const anchorBottom = Math.max(viewportTop, Math.min(anchor.bottom, viewportTop + height));
  const above = Math.max(0, anchorTop - viewportTop - 2 * POPOVER_GAP);
  const below = Math.max(0, viewportTop + height - anchorBottom - 2 * POPOVER_GAP);
  const composerAnchored = triggerId === 'composerToolsBtn' || triggerId === 'effortTrigger';
  const cap = Math.min(560, height * (mobile ? 0.68 : 0.72));
  const opensAbove = below < preferredSpace(view, compactPresentation) && above > below;
  const space = opensAbove ? above : below;
  const overlay = space < Math.min(cap, 120);
  const idealLeft = composerAnchored ? anchor.right - width : anchor.left;
  const left = Math.max(
    viewportLeft + edge,
    Math.min(idealLeft, viewportLeft + viewportWidth - width - edge),
  );
  const maxHeight = Math.min(cap, overlay ? Math.max(0, height - 2 * POPOVER_GAP) : space);
  return {
    left,
    width,
    ...verticalPlacement(
      overlay,
      opensAbove,
      viewportTop,
      layoutHeight,
      anchorTop,
      anchorBottom,
      maxHeight,
    ),
  };
}

function sameGeometry(previous: CSSProperties, next: CSSProperties): boolean {
  return Object.keys(next).every(
    (key) => previous[key as keyof CSSProperties] === next[key as keyof CSSProperties],
  );
}

/* At rest, float immediately above the quick chip. Otherwise the popover
 * brackets the trigger it was opened from. */
function resolveAnchor(
  triggerRect: ChatConfigurationAnchor,
  composerRect: ChatConfigurationAnchor | null,
  clearComposer: boolean,
): ChatConfigurationAnchor {
  if (!composerRect || !clearComposer) return triggerRect;
  return {
    left: triggerRect.left,
    right: triggerRect.right,
    top: composerRect.top,
    bottom: composerRect.bottom,
  };
}

function isQuickEffortEntry(snapshot: ChatConfigurationSnapshot): boolean {
  return snapshot.initialView === 'effort' && snapshot.triggerId === 'effortTrigger';
}

function usePopoverPosition(
  snapshot: ChatConfigurationSnapshot,
  view: PopoverView,
  compactPresentation: boolean,
  closing: boolean,
): CSSProperties | null {
  const [position, setPosition] = useState<CSSProperties | null>(null);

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
      if (!triggerRect) return;
      const composerRect = composer?.getClientRects().length ? restingRect(composer) : null;
      // Clear the entire composer while editing or if the soft keyboard
      // compresses the view.
      const imeLikely =
        document.documentElement.dataset.keyboardOpen === 'true' ||
        viewport.layoutHeight - viewport.height >= 80;
      const clearComposer = !compactPresentation || protectDraft || imeLikely;
      const anchor = resolveAnchor(triggerRect, composerRect, clearComposer);
      const next = popoverStyle(anchor, snapshot.triggerId, viewport, view, compactPresentation);
      setPosition((previous) => (previous && sameGeometry(previous, next) ? previous : next));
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

  return position;
}

/* The panel is a roving-focus surface: whichever row the user came from, or
 * the model row on a fresh open, owns focus after it is positioned. */
function resolveInitialFocus(
  menu: HTMLElement,
  view: PopoverView,
  returnPreference: PreferenceView | null,
): HTMLElement | null {
  if (view === 'effort') {
    const effort = menu.querySelector<HTMLElement>('[data-chat-config-focus="effort"]');
    if (effort) return effort;
  }
  if (view === 'speed') {
    const checked = menu.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]');
    if (checked) return checked;
  }
  if (view === 'info') return menu.querySelector<HTMLElement>('.chat-config-back');
  if (view === 'main' && returnPreference) {
    const link = menu.querySelector<HTMLElement>(
      `[data-chat-config-focus="${returnPreference}-link"]`,
    );
    if (link) return link;
  }
  return (
    menu.querySelector<HTMLElement>('[data-chat-config-focus="model"]') ??
    menu.querySelector<HTMLElement>('.chat-config-back') ??
    menu.querySelector<HTMLElement>('[data-chat-config-focus="manage"]')
  );
}

function usePopoverFocus(
  menuRef: RefObject<HTMLDialogElement | null>,
  positioned: boolean,
  view: PopoverView,
  closing: boolean,
  returnPreference: RefObject<PreferenceView | null>,
): void {
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!positioned || !menu || closing) return;
    // Keep the active phone keyboard open while using its composer popover.
    if (hasMobileComposerFocus()) return;
    const target = resolveInitialFocus(menu, view, returnPreference.current);
    if (view === 'main') returnPreference.current = null;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  }, [menuRef, positioned, view, closing, returnPreference]);
}

function usePopoverDismiss(
  menuRef: RefObject<HTMLDialogElement | null>,
  view: PopoverView,
  quickEffort: boolean,
  backToModels: () => void,
  closing: boolean,
): void {
  useEffect(() => {
    if (closing) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (menuRef.current?.contains(target)) return;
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
  }, [menuRef, view, quickEffort, backToModels, closing]);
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

/** The read-only state every popover view renders from. */
interface PopoverModel {
  providers: ReadonlyArray<ProviderConfig>;
  activeId: string;
  activeProvider: ProviderConfig | null;
  /** The active model's effort, stated on its row like LobeHub's secondary text. */
  activeMeta: string | undefined;
  supportsEffort: boolean;
  supportsInstant: boolean;
  effort: ReasoningEffort;
  speed: ResponseSpeed;
}

interface PopoverActions {
  onPickModel: (id: string) => void;
  onManage: () => void;
  onView: (view: PopoverView) => void;
  onBack: () => void;
  onEffortChange: (effort: ReasoningEffort) => void;
  onSpeedChange: (speed: ResponseSpeed) => void;
}

/* The main view: the model list plus the two preference entry points. The
 * compact quick-picker shows the list alone. */
function MainSurface({
  model,
  actions,
  quickEntry,
  quickModels,
}: Readonly<{
  model: PopoverModel;
  actions: PopoverActions;
  quickEntry: boolean;
  quickModels: boolean;
}>) {
  return (
    <>
      <div className="chat-config-content">
        {quickModels ? (
          <QuickModelHeader
            onBack={quickEntry ? () => actions.onView('effort') : undefined}
            onManage={actions.onManage}
          />
        ) : null}
        <ModelPickerPanel
          providers={model.providers}
          activeId={model.activeId}
          activeMeta={model.activeMeta}
          onPickModel={actions.onPickModel}
          compact={quickModels}
        />
        {quickModels ? null : (
          <>
            <p className="chat-config-section-label">
              {i18n('chatconfig.responseSettings', 'Response settings')}
            </p>
            <PreferenceLinks
              effort={model.effort}
              speed={model.speed}
              supportsEffort={model.supportsEffort}
              onEffort={() => actions.onView('effort')}
              onSpeed={() => actions.onView('speed')}
              onInfo={model.activeProvider ? () => actions.onView('info') : undefined}
            />
          </>
        )}
      </div>
      {quickModels ? null : <ManageModelsButton onClick={actions.onManage} />}
    </>
  );
}

/* One surface per view. `info` only exists while a provider is active, so an
 * unreachable info view renders nothing rather than an empty frame. */
function PopoverSurface({
  view,
  model,
  actions,
  quickEntry,
  quickModels,
  quickEffort,
}: Readonly<{
  view: PopoverView;
  model: PopoverModel;
  actions: PopoverActions;
  quickEntry: boolean;
  quickModels: boolean;
  quickEffort: boolean;
}>) {
  if (view === 'main') {
    return (
      <MainSurface
        model={model}
        actions={actions}
        quickEntry={quickEntry}
        quickModels={quickModels}
      />
    );
  }
  if (view === 'info') {
    const { activeProvider } = model;
    return activeProvider ? (
      <ModelInfoPanel provider={activeProvider} onBack={actions.onBack} />
    ) : null;
  }
  return (
    <PreferencePanel
      view={view}
      effort={model.effort}
      speed={model.speed}
      supportsInstant={model.supportsInstant}
      quickEffort={quickEffort}
      onBack={actions.onBack}
      onEffortChange={actions.onEffortChange}
      onSpeedChange={actions.onSpeedChange}
    />
  );
}

interface PopoverLayout {
  quickEntry: boolean;
  quickEffort: boolean;
  compactPresentation: boolean;
  quickModels: boolean;
}

/* Which surface the popover paints first, and whether it opens compact. */
function popoverLayout(snapshot: ChatConfigurationSnapshot, view: PopoverView): PopoverLayout {
  const quickEntry = isQuickEffortEntry(snapshot);
  const quickEffort = quickEntry && view === 'effort';
  const compactPresentation = quickEntry || snapshot.compactModels === true;
  return {
    quickEntry,
    quickEffort,
    compactPresentation,
    quickModels: compactPresentation && view === 'main',
  };
}

/* A closing quick-effort popover keeps its frame until the opacity transition
 * ends; minimal-motion users get an immediate unmount. */
function canExitAnimated(quickEffort: boolean, closing: boolean): boolean {
  if (!closing) return true;
  return quickEffort && !prefersMinimalSurfaceMotion();
}

function isExitTransitionEnd(closing: boolean, event: TransitionEvent<HTMLDialogElement>): boolean {
  if (!closing || event.target !== event.currentTarget) return false;
  return event.propertyName === 'opacity';
}

/* Returning to the model list restores focus to the preference row the user
 * came from, never to one they never opened. */
function preferenceReturnTarget(view: PopoverView, quickEffort: boolean): PreferenceView | null {
  if (quickEffort) return null;
  if (view === 'effort' || view === 'speed') return view;
  return null;
}

function ConfigurationPopover({
  snapshot,
  closing,
  onExit,
}: Readonly<{
  snapshot: ChatConfigurationSnapshot;
  closing: boolean;
  onExit: () => void;
}>) {
  const popRef = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<PopoverView>(snapshot.initialView);
  const { quickEntry, quickEffort, compactPresentation, quickModels } = popoverLayout(
    snapshot,
    view,
  );
  const returnPreference = useRef<PreferenceView | null>(null);
  const position = usePopoverPosition(snapshot, view, compactPresentation, closing);
  const backToModels = useCallback(() => {
    returnPreference.current = preferenceReturnTarget(view, quickEffort);
    setView('main');
  }, [view, quickEffort]);
  usePopoverFocus(popRef, position !== null, view, closing, returnPreference);
  usePopoverDismiss(popRef, view, quickEffort, backToModels, closing);
  useLocaleRefresh();
  const providers = useProviderConfigStore((state) => state.providers).filter(isProviderSelectable);
  const activeId = useProviderConfigStore((state) => state.activeId) ?? '';
  const activeProvider = providers.find((provider) => provider.id === activeId) ?? null;
  const activeCapabilities = activeProvider?.capabilities;
  const storedEffort = useStoredReasoningEffort();
  const effort = resolveEffectiveEffort(storedEffort, activeCapabilities);
  const speed = useStoredResponseSpeed();
  const supportsEffort = activeCapabilities?.supportsEffort !== false;
  const supportsInstant = activeCapabilities?.supportsInstant !== false;

  const commitPreferences = (nextEffort: ReasoningEffort, nextSpeed: ResponseSpeed) => {
    saveChatPreferences(nextEffort, nextSpeed);
  };

  const pickModel = (id: string) => {
    // `void` is this repository's marker for an intentionally detached promise.
    if (id && id !== activeId) void setActiveProvider(id); // NOSONAR (S3735)
    closeChatConfiguration();
  };

  const openModelSettings = () => {
    const returnFocus = snapshot.triggerId ? shellHost(snapshot.triggerId) : null;
    closeChatConfiguration(false);
    void openSettings({ section: 'models', returnFocus }); // NOSONAR (S3735)
  };

  if (!position) return null;
  if (!canExitAnimated(quickEffort, closing)) return null;

  const model: PopoverModel = {
    providers,
    activeId,
    activeProvider,
    activeMeta: supportsEffort ? effortLabel(effort) : undefined,
    supportsEffort,
    supportsInstant,
    effort,
    speed,
  };
  const actions: PopoverActions = {
    onPickModel: pickModel,
    onManage: openModelSettings,
    onView: setView,
    onBack: backToModels,
    onEffortChange: (value) => commitPreferences(value, speed),
    onSpeedChange: (value) => commitPreferences(storedEffort, value),
  };

  return (
    <dialog
      ref={popRef}
      open
      className="chat-config-pop"
      data-effort-quick={quickEffort ? 'true' : undefined}
      data-models-quick={quickModels ? 'true' : undefined}
      data-effort-exit={closing ? '' : undefined}
      aria-hidden={closing || undefined}
      inert={closing}
      onTransitionEnd={(event) => {
        if (isExitTransitionEnd(closing, event)) onExit();
      }}
      aria-label={i18n('chatconfig.title', 'Chat settings')}
      style={position}
    >
      <PopoverSurface
        view={view}
        model={model}
        actions={actions}
        quickEntry={quickEntry}
        quickModels={quickModels}
        quickEffort={quickEffort}
      />
    </dialog>
  );
}

export function mountChatConfiguration(): void {
  const host = ensureBodyContainer('chatConfigurationReactRoot');
  mountOwnedRoot(host, 'chat-configuration', <ChatConfiguration />);
}
