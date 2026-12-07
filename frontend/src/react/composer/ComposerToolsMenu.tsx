import { shellHost } from '../../ui/shellHosts.ts';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { mountOwnedRoot } from '../lib/boot/ownedRoot';
import type { Root } from 'react-dom/client';

import {
  getActiveTemplateExtensionKey,
  isDeepResearchOn,
  isExtensiveThinkingOn,
  isWebSearchOn,
} from '../legacy/gateway.ts';
import { useComposerPluginSelectionSnapshot } from './useComposerPluginSelection';
import {
  closeComposerTools,
  useComposerToolsDispatch,
  useComposerToolsSnapshot,
} from './composerTools.store';
import { ComposerToolMenuItems } from './ComposerToolMenuItems';
import { i18n } from './composerToolsMenuData';
import { useLocaleRefresh } from '../rn/WebUiTheme';
import { positionComposerToolsMenu } from './composerTools.position';
import type { ComposerMode } from './types';
import { Button } from '../ui/v3/button';
import { Icon } from '../icons/Icon';
import { useMobileViewport } from '../sidebar-chrome/useMobileViewport';
import { hasMobileComposerFocus } from '../../composer/keyboardGeometry.ts';

import { openChatConfiguration } from '../chat-configuration/chatConfiguration.store';
import { toggleIncognito } from '../../app/lifecycle';
import { useIncognito } from '../app-mode/useIncognito';

const MENU_ID = 'composerToolsMenu';

function useComposerToolsPositionEffect(
  menuRef: RefObject<HTMLDivElement | null>,
  isOpen: boolean,
  triggerId: string | null,
  mode: ComposerMode | null,
  selectedPluginCount: number,
) {
  useLayoutEffect(() => {
    const menu = menuRef.current;
    const trigger = triggerId ? shellHost(triggerId) : null;
    if (!isOpen || !menu || !trigger) return undefined;

    let frame = 0;
    const schedulePosition = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        positionComposerToolsMenu(menu, trigger, mode);
      });
    };
    // Measure before the first paint so the menu never flashes at the origin.
    positionComposerToolsMenu(menu, trigger, mode);

    const observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(schedulePosition) : null;
    observer?.observe(menu);
    observer?.observe(trigger);
    const composerFrame =
      trigger.closest('[data-composer-frame]') ?? trigger.closest('.composer-shell');
    if (composerFrame) observer?.observe(composerFrame);
    window.addEventListener('resize', schedulePosition);
    document.addEventListener('scroll', schedulePosition, true);
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', schedulePosition);
    viewport?.addEventListener('scroll', schedulePosition);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', schedulePosition);
      document.removeEventListener('scroll', schedulePosition, true);
      viewport?.removeEventListener('resize', schedulePosition);
      viewport?.removeEventListener('scroll', schedulePosition);
    };
  }, [isOpen, mode, triggerId, selectedPluginCount, menuRef]);
}

function useComposerToolsDismissalEffect(
  menuRef: RefObject<HTMLDivElement | null>,
  isOpen: boolean,
  triggerId: string | null,
  back: (() => void) | null,
) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const dismissFromOutside = (event: MouseEvent | FocusEvent) => {
      // Editing on a phone can intentionally keep the keyboard and composer
      // focus while the tools are open. Pointer dismissal still works there.
      if (event.type === 'focusin' && hasMobileComposerFocus()) return;
      const target =
        event.target instanceof Element
          ? event.target
          : event.target instanceof Node
            ? event.target.parentElement
            : null;
      const trigger = triggerId ? shellHost(triggerId) : null;
      if (target && (menuRef.current?.contains(target) || trigger?.contains(target))) return;
      closeComposerTools();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const trigger = triggerId ? shellHost(triggerId) : null;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (back) back();
        else {
          closeComposerTools();
          if (!hasMobileComposerFocus()) trigger?.focus({ preventScroll: true });
        }
        return;
      }
      const menu = menuRef.current;
      if (
        !menu ||
        !(event.target instanceof Node) ||
        (!menu.contains(event.target) && !trigger?.contains(event.target))
      )
        return;
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const commands: HTMLButtonElement[] = [];
      const navigation: HTMLButtonElement[] = [];
      for (const item of menu.querySelectorAll<HTMLButtonElement>(
        ':is([role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"])' +
          ':not(:disabled, [aria-disabled="true"])',
      )) {
        if (!item.getClientRects().length) continue;
        // Landing on a tool is the common path. Back and Close stay in the
        // same keyboard cycle, after the commands, rather than unreachable.
        (item.closest('.composer-tools-header') ? navigation : commands).push(item);
      }
      const items = [...commands, ...navigation];
      if (!items.length) return;
      event.preventDefault();
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? items.length - 1
            : event.key === 'ArrowDown'
              ? (index + 1) % items.length
              : (index <= 0 ? items.length : index) - 1;
      items[next].focus();
    };
    document.addEventListener('click', dismissFromOutside);
    document.addEventListener('focusin', dismissFromOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('click', dismissFromOutside);
      document.removeEventListener('focusin', dismissFromOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [back, isOpen, triggerId, menuRef]);
}

function ComposerToolsMenu() {
  useLocaleRefresh();
  const snapshot = useComposerToolsSnapshot();
  const { pick } = useComposerToolsDispatch();
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [moreRevision, setMoreRevision] = useState<number | null>(null);
  const [paneMotionRevision, setPaneMotionRevision] = useState<number | null>(null);
  const pendingFocus = useRef<string | null>(null);
  const phone = useMobileViewport();
  const incognito = useIncognito();
  const more =
    moreRevision === snapshot.revision ||
    (!snapshot.isOpen && moreRevision === snapshot.revision - 1);
  const heading = more
    ? i18n('composer.tools.headingHint', 'More tools')
    : i18n('composer.tools.heading', 'Add to chat');
  const selectionSnapshot = useComposerPluginSelectionSnapshot();
  const selectedPluginCount = snapshot.mode ? selectionSnapshot[snapshot.mode].length : 0;
  const activeKey =
    getActiveTemplateExtensionKey() ??
    (isWebSearchOn() ? 'webSearch' : null) ??
    (isDeepResearchOn() ? 'deepResearch' : null) ??
    (isExtensiveThinkingOn() ? 'extensiveThinking' : null);

  useComposerToolsPositionEffect(
    menuRef,
    snapshot.isOpen,
    snapshot.triggerId,
    snapshot.mode,
    selectedPluginCount,
  );

  const showMain = useCallback(() => {
    pendingFocus.current = '.composer-tools-more';
    setMoreRevision(null);
    setPaneMotionRevision(snapshot.revision);
  }, [snapshot.revision]);
  const showMore = () => {
    pendingFocus.current = '.composer-tools-back';
    setMoreRevision(snapshot.revision);
    setPaneMotionRevision(snapshot.revision);
  };
  const closeAndRestore = () => {
    closeComposerTools();
    if (!hasMobileComposerFocus() && snapshot.triggerId) {
      shellHost(snapshot.triggerId)?.focus({ preventScroll: true });
    }
  };
  useComposerToolsDismissalEffect(
    menuRef,
    snapshot.isOpen,
    snapshot.triggerId,
    more ? showMain : null,
  );

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu || !snapshot.isOpen) return;
    menu.scrollTop = 0;
    const trigger = snapshot.triggerId ? shellHost(snapshot.triggerId) : null;
    const target =
      pendingFocus.current ??
      (trigger?.matches(':focus-visible')
        ? phone
          ? '.composer-tools-row-item'
          : '.composer-tools-close'
        : null);
    pendingFocus.current = null;
    if (target && !hasMobileComposerFocus()) {
      menu.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
    }
  }, [more, phone, snapshot.isOpen, snapshot.triggerId]);

  return (
    <>
      <div
        className={`composer-tools-backdrop${snapshot.isOpen ? ' is-open' : ''}`}
        onClick={closeComposerTools}
        aria-hidden="true"
      />
      <div
        id={MENU_ID}
        ref={menuRef}
        className={`composer-tools-menu${snapshot.isOpen ? '' : ' hidden'}`}
        role="menu"
        aria-label={heading}
        aria-hidden={!snapshot.isOpen}
        inert={!snapshot.isOpen}
        data-mode={snapshot.mode ?? undefined}
      >
        <div
          key={more ? 'more' : 'main'}
          className="composer-tools-view"
          data-pane-transition={
            phone && paneMotionRevision === snapshot.revision
              ? more
                ? 'forward'
                : 'back'
              : undefined
          }
        >
          {!phone || more ? (
            <div className="composer-tools-header">
              {more ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="composer-tools-back"
                  role="menuitem"
                  aria-label={i18n('composer.tools.back', 'Back to tools')}
                  onClick={(event) => {
                    event.stopPropagation();
                    showMain();
                  }}
                >
                  <Icon name="chevronLeft" size={16} />
                </Button>
              ) : null}
              <span>{heading}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="composer-tools-close"
                role="menuitem"
                aria-label={i18n('common.close', 'Close')}
                onClick={closeAndRestore}
              >
                <Icon name="close" size={16} />
              </Button>
            </div>
          ) : null}
          {phone && snapshot.mode === 'topic' && more ? (
            <div className="composer-tools-group">
              <Button
                type="button"
                variant="surface"
                size="surface"
                className="composer-tools-item composer-tools-row-item"
                role="menuitem"
                onClick={(event) => {
                  event.stopPropagation();
                  closeComposerTools();
                  openChatConfiguration(shellHost('composerToolsBtn'));
                }}
              >
                <span className="composer-tools-icon composer-tools-row-icon">
                  <Icon name="analyze" size={18} />
                </span>
                <span className="composer-tools-row-title">
                  {i18n('topbar.modelSwitcher', 'Model and reasoning')}
                </span>
              </Button>
              <Button
                type="button"
                variant="surface"
                size="surface"
                className="composer-tools-item composer-tools-row-item"
                role="menuitemcheckbox"
                aria-checked={incognito}
                onClick={(event) => {
                  event.stopPropagation();
                  closeComposerTools();
                  void toggleIncognito();
                }}
              >
                <span className="composer-tools-icon composer-tools-row-icon">
                  <Icon name="archive" size={18} />
                </span>
                <span className="composer-tools-row-title">
                  {i18n('sidebar.nav.incognito', 'Incognito chat')}
                </span>
                {incognito ? <Icon name="check" className="composer-tools-check" /> : null}
              </Button>
            </div>
          ) : null}
          <ComposerToolMenuItems
            activeKey={activeKey}
            onPick={pick}
            isOpen={snapshot.isOpen}
            mode={snapshot.mode}
            more={more}
            onMore={showMore}
          />
        </div>
      </div>
    </>
  );
}

export interface ComposerToolsHandle {
  root: Root;
  destroy: () => void;
}

export function hydrateComposerToolsMenu(host: HTMLElement): ComposerToolsHandle {
  return mountOwnedRoot(host, 'composer-tools-menu', <ComposerToolsMenu />);
}
