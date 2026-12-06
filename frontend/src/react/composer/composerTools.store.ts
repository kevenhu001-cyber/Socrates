/** React hooks and action routing for the composer tools menu. */

import { shellHost } from '../../ui/shellHosts.ts';
import {
  getComposerToolsSnapshot as readComposerToolsSnapshot,
  publishComposerToolsState,
  useComposerToolsState,
} from './composerTools.state';
import { openChatConfiguration } from '../chat-configuration/chatConfiguration.store';
import { getLegacyActions } from '../legacy/gateway.ts';
import { t as legacyT } from '../../ui/legacyI18n.ts';
import { loadPluginCatalog, normalisePluginId } from '../../composer/pluginCatalog.ts';
import { reportSwallow } from '../../util/reportSwallow.ts';
import { i18n } from './composerToolsMenuData';
import type { ComposerMode, ComposerToolsAction, ComposerToolsSnapshot } from './types';

export function getComposerToolsSnapshot(): ComposerToolsSnapshot {
  return readComposerToolsSnapshot();
}

export function closeComposerTools(): void {
  const snapshot = getComposerToolsSnapshot();
  if (!snapshot.isOpen) return;
  publishComposerToolsState({ isOpen: false, mode: null, triggerId: null });
}

export function toggleComposerTools(trigger: HTMLElement, mode: string): void {
  const snapshot = getComposerToolsSnapshot();
  if (snapshot.isOpen && snapshot.triggerId === trigger.id) {
    closeComposerTools();
    return;
  }
  publishComposerToolsState({
    isOpen: true,
    mode: mode === 'topic' ? 'topic' : 'chat',
    triggerId: trigger.id,
  });
}

export function useComposerToolsSnapshot(): ComposerToolsSnapshot {
  return useComposerToolsState();
}

export function useIsComposerToolsOpen(): boolean {
  return useComposerToolsState((snapshot) => snapshot.isOpen);
}

function openMobileAttachmentPicker(
  mode: ComposerMode | null,
  kind: 'camera' | 'photos' | 'upload' | 'wechatFiles',
): void {
  const composer = getLegacyActions().composer;
  if (kind !== 'upload' && kind !== 'wechatFiles' && composer.openMediaPicker) {
    composer.openMediaPicker(kind);
    return;
  }
  composer.openAttachmentPicker();
}

type LegacyActionContext = ReturnType<typeof getLegacyActions>;
type ComposerActionHandler = (actions: LegacyActionContext) => void;

const COMPOSER_ACTION_HANDLERS: Partial<Record<ComposerToolsAction, ComposerActionHandler>> = {
  webSearch: ({ composer }) => composer.toggleWebSearch?.(),
  write: ({ composer }) => composer.composeAction(),
  research: ({ composer }) => composer.researchAction(),
  explore: ({ composer }) => composer.exploreAction?.(),
  deepResearch: ({ composer }) => composer.deepResearchAction(),
  extensiveThinking: ({ composer }) => composer.toggleExtensionByKey('extensiveThinking'),
  analyze: ({ composer }) => composer.analyzeAction(),
  createSite: ({ composer }) => composer.toggleExtensionByKey('createSite'),
  exam: ({ composer }) => composer.toggleExtensionByKey('exam'),
  studyOutline: ({ composer }) => composer.toggleExtensionByKey('studyOutline'),
  skills: ({ navigation }) => navigation.openPromptTemplatesModal(),
  managePlugins: ({ navigation }) => navigation.openNav('plugins'),
};

function isMobileAttachmentAction(
  action: ComposerToolsAction,
): action is 'camera' | 'photos' | 'upload' | 'wechatFiles' {
  return (
    action === 'camera' || action === 'photos' || action === 'upload' || action === 'wechatFiles'
  );
}

function startImageCreation(actions: LegacyActionContext): void {
  const showPlugins = (): void => {
    actions.navigation.openNav('plugins');
    showImageConnectionRequired();
  };
  void loadPluginCatalog(true)
    .then((plugins) => {
      const jimeng = plugins.find((plugin) => normalisePluginId(plugin.id).includes('jimengai'));
      if (jimeng?.connectionStatus === 'connected') {
        actions.composer.toggleExtensionByKey('createImage');
        return;
      }
      showPlugins();
    })
    .catch(showPlugins);
}

function showImageConnectionRequired(): void {
  const key = 'composer.createImage.connectRequired';
  const value = legacyT(key);
  getLegacyActions().messages.showToast?.(
    value !== key ? value : 'Connect Jimeng AI in Plugins to create an image.',
  );
}

function dispatchAction(action: ComposerToolsAction, mode: ComposerMode | null): void {
  if (isMobileAttachmentAction(action)) {
    openMobileAttachmentPicker(mode, action);
    return;
  }
  const actions = getLegacyActions();
  if (action === 'createImage') {
    startImageCreation(actions);
    return;
  }
  COMPOSER_ACTION_HANDLERS[action]?.(actions);
}

export function useComposerToolsDispatch(): {
  pick: (action: ComposerToolsAction) => void;
} {
  return {
    pick: (action: ComposerToolsAction) => {
      const snap = getComposerToolsSnapshot();
      /* Close before opening a native picker. Its synthetic input click must
         never leave the menu open behind the camera or file chooser. */
      closeComposerTools();
      if (action === 'libraryAttachment' || action === 'projectChat') {
        const revision = getComposerToolsSnapshot().revision;
        void import('./ComposerContextPicker')
          .then(({ openComposerContextPicker }) => {
            if (getComposerToolsSnapshot().revision !== revision) return;
            const trigger = snap.triggerId ? shellHost(snap.triggerId) : null;
            if (trigger?.getClientRects().length) openComposerContextPicker(action, trigger);
          })
          .catch((error) => {
            reportSwallow(error, 'composer.tools.contextPicker');
            getLegacyActions().messages.showToast?.(
              i18n('composer.context.loadFailed', 'Could not load items'),
            );
          });
        return;
      }
      if (action === 'model' || action === 'reasoningEffort') {
        const trigger = snap.triggerId ? shellHost(snap.triggerId) : null;
        if (trigger) {
          openChatConfiguration(trigger, action === 'reasoningEffort' ? 'effort' : 'main');
        }
        return;
      }
      dispatchAction(action, snap.mode);
    },
  };
}
