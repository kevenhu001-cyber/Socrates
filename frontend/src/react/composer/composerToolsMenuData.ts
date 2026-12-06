import { t as _t } from '../../ui/legacyI18n.ts';
import { registry } from '../../extensions/registry';
import { extensiveThinkingExtension } from '../../extensions/modules/extensiveThinking';
import type { ExtensionDefinition } from '../../extensions/types';

import type { IconName } from '../icons/iconRegistry';

export type MenuItemSpec = ExtensionDefinition;

/** Built-in workflows share the same React glyph on both menu layouts.
 * Extension text and execution remain owned by the registry. */
const WORKFLOW_GLYPHS: ReadonlyMap<string, IconName> = new Map<string, IconName>([
  ['upload', 'paperclip'],
  ['webSearch', 'webSearch'],
  ['explore', 'compass'],
  ['deepResearch', 'research'],
  ['write', 'edit'],
  ['analyze', 'analyze'],
  ['createImage', 'image'],
  ['createSite', 'site'],
  ['exam', 'exam'],
  ['skills', 'skills'],
  ['studyOutline', 'document'],
  ['extensiveThinking', 'thinking'],
]);

export function workflowGlyph(key: string): IconName {
  return WORKFLOW_GLYPHS.get(key) ?? 'document';
}

export const MOBILE_MEDIA_ACTIONS: ReadonlyArray<{
  action: 'camera' | 'photos' | 'upload' | 'wechatFiles';
  labelKey: string;
  label: string;
  iconName: 'camera' | 'image' | 'paperclip' | 'wechat';
}> = [
  {
    action: 'camera',
    labelKey: 'composer.tools.camera',
    label: '拍照',
    iconName: 'camera',
  },
  {
    action: 'photos',
    labelKey: 'composer.tools.photos',
    label: '照片',
    iconName: 'image',
  },
  {
    action: 'upload',
    labelKey: 'composer.tools.files',
    label: '文件',
    iconName: 'paperclip',
  },
  {
    action: 'wechatFiles',
    labelKey: 'composer.tools.wechatFiles',
    label: '微信文件',
    iconName: 'wechat',
  },
];

// Share the curated order across phone and desktop. Registry definitions
// stay available to existing commands even when their menu entry is redundant.
export const TOOL_GROUPS = [
  {
    key: 'learn',
    labelKey: 'composer.tools.group.learn',
    label: 'Study',
    actions: ['studyOutline', 'exam'],
  },
  {
    key: 'create',
    labelKey: 'composer.tools.group.create',
    label: 'Create & analyze',
    actions: ['write', 'analyze', 'createSite'],
  },
] as const;

export const ADDON_GROUP = {
  key: 'addons',
  labelKey: 'composer.tools.group.addons',
  label: 'Extensions',
} as const;

export const MOBILE_THINKING_SPEC: MenuItemSpec = {
  ...extensiveThinkingExtension,
  nameKey: 'composer.tools.thinkDeeper',
  nameFallback: 'Think deeper',
};

export function toolDefinitions(): MenuItemSpec[] {
  return registry.byPlacement('tools');
}

export function i18n(key: string, fallback: string): string {
  const value = _t(key);
  return value !== key ? value : fallback;
}

export function menuCopy(spec: MenuItemSpec): { label: string; description: string } {
  const label = i18n(spec.nameKey, spec.nameFallback);
  const description = spec.descriptionKey
    ? i18n(spec.descriptionKey, spec.descriptionFallback ?? '')
    : '';
  return { label, description };
}
