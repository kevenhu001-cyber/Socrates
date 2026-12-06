import type { ReactNode } from 'react';
import { ComposerPluginItems } from './ComposerPluginItems';
import { MenuItem, MobileToolRow } from './ComposerToolItems';
import {
  ADDON_GROUP,
  i18n,
  menuCopy,
  MOBILE_MEDIA_ACTIONS,
  MOBILE_THINKING_SPEC,
  TOOL_GROUPS,
  toolDefinitions,
  workflowGlyph,
  type MenuItemSpec,
} from './composerToolsMenuData';
import type { ComposerToolsAction } from './types';
import { Button } from '../ui/v3/button';
import { Icon } from '../icons/Icon';
import { useMobileViewport } from '../sidebar-chrome/useMobileViewport.ts';

const DESKTOP_PRIMARY_TOOLS = ['upload', 'webSearch', 'createImage', 'deepResearch'];

const MOBILE_MEDIA_BY_ACTION = new Map(MOBILE_MEDIA_ACTIONS.map((item) => [item.action, item]));

function MoreTools({ onMore, phone = false }: { onMore: () => void; phone?: boolean }) {
  return (
    <Button
      type="button"
      variant="surface"
      size="surface"
      className={`composer-tools-item composer-tools-more${phone ? ' composer-tools-row-item' : ''}`}
      role="menuitem"
      onClick={(event) => {
        event.stopPropagation();
        onMore();
      }}
    >
      <span
        className={phone ? 'composer-tools-icon composer-tools-row-icon' : 'composer-tools-icon'}
      >
        <Icon name="more" size={18} />
      </span>
      <span className={phone ? 'composer-tools-row-title' : 'composer-tools-title'}>
        {i18n('composer.tools.headingHint', 'More tools')}
      </span>
      <Icon
        name="chevronRight"
        size={16}
        className={phone ? 'composer-tools-row-arrow' : undefined}
      />
    </Button>
  );
}

function ToolsGroup({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <div className="composer-tools-group" role="group" aria-label={label}>
      <div className="composer-tools-section-label" aria-hidden="true">
        {label}
      </div>
      {children}
    </div>
  );
}

function MobileToolsMenu({
  mobileTool,
  renderMobileItem,
  onPick,
  isOpen,
  mode,
  more,
  onMore,
}: Readonly<{
  mobileTool: (key: string) => ReactNode;
  renderMobileItem: (spec: MenuItemSpec) => ReactNode;
  onPick: (action: ComposerToolsAction) => void;
  isOpen: boolean;
  mode: 'topic' | 'chat' | null;
  more: boolean;
  onMore: () => void;
}>) {
  const mobileMediaRow = (action: 'photos' | 'upload' | 'camera') => {
    const item = MOBILE_MEDIA_BY_ACTION.get(action);
    if (!item) return null;
    return (
      <MobileToolRow
        key={item.action}
        action={item.action}
        iconName={item.iconName}
        title={i18n(item.labelKey, item.label)}
        onPick={onPick}
      />
    );
  };
  if (!more) {
    return (
      <div className="composer-tools-mobile-items">
        <div className="composer-tools-group">
          {mobileMediaRow('photos')}
          {mobileMediaRow('upload')}
          <MobileToolRow
            action="libraryAttachment"
            iconName="document"
            title={i18n('composer.tools.library', 'Add from library')}
            subtitle={i18n('composer.tools.library.desc', 'Search your saved files')}
            onPick={onPick}
          />
          {mobileTool('createImage')}
          {mobileTool('webSearch')}
          <MobileToolRow
            action="projectChat"
            iconName="folder"
            title={i18n('composer.tools.projectChat', 'Chat in a project')}
            subtitle={i18n(
              'composer.tools.projectChat.desc',
              'Choose where to start the conversation',
            )}
            onPick={onPick}
          />
          {mobileTool('deepResearch')}
          {mobileMediaRow('camera')}
          <MoreTools phone onMore={onMore} />
        </div>
      </div>
    );
  }
  return (
    <div className="composer-tools-mobile-items">
      {TOOL_GROUPS.map((group) => (
        <ToolsGroup key={group.key} label={i18n(group.labelKey, group.label)}>
          {group.actions.map(mobileTool)}
        </ToolsGroup>
      ))}
      {renderMobileItem(MOBILE_THINKING_SPEC)}
      <ToolsGroup label={i18n(ADDON_GROUP.labelKey, ADDON_GROUP.label)}>
        {mobileTool('skills')}
        <MobileToolRow
          action="managePlugins"
          iconName="plug"
          title={i18n('composer.tools.plugins', 'Plugins')}
          subtitle={i18n(
            'composer.tools.plugins.desc',
            'Connect apps and databases to take action',
          )}
          onPick={onPick}
        />
        <ComposerPluginItems isOpen={isOpen} mode={mode} onPick={onPick} />
      </ToolsGroup>
    </div>
  );
}

export function ComposerToolMenuItems({
  activeKey,
  onPick,
  isOpen,
  mode,
  more,
  onMore,
}: {
  activeKey: string | null;
  onPick: (action: ComposerToolsAction) => void;
  isOpen: boolean;
  mode: 'topic' | 'chat' | null;
  more: boolean;
  onMore: () => void;
}) {
  const isPhone = useMobileViewport();
  const definitions = toolDefinitions();
  const findTool = (key: string) => definitions.find((spec) => spec.key === key);
  const findTools = (actions: ReadonlyArray<string>) =>
    actions.map(findTool).filter((spec): spec is MenuItemSpec => Boolean(spec));
  const renderDesktopItem = (spec: MenuItemSpec) => (
    <MenuItem key={spec.key} spec={spec} active={spec.key === activeKey} onPick={onPick} />
  );
  const renderMobileItem = (spec: MenuItemSpec) => {
    const { label, description } = menuCopy(spec);
    return (
      <MobileToolRow
        key={spec.key}
        action={spec.key as ComposerToolsAction}
        iconName={workflowGlyph(spec.key)}
        title={label}
        subtitle={description || undefined}
        active={spec.key === activeKey}
        isToggle={spec.kind === 'toggle'}
        onPick={onPick}
      />
    );
  };
  if (isPhone) {
    return (
      <MobileToolsMenu
        mobileTool={(key) => {
          const spec = findTool(key);
          return spec ? renderMobileItem(spec) : null;
        }}
        renderMobileItem={renderMobileItem}
        onPick={onPick}
        isOpen={isOpen}
        mode={mode}
        more={more}
        onMore={onMore}
      />
    );
  }

  return (
    <div className="composer-tools-desktop-items">
      {more ? (
        <>
          {TOOL_GROUPS.map((group) => (
            <ToolsGroup key={group.key} label={i18n(group.labelKey, group.label)}>
              {findTools(group.actions).map(renderDesktopItem)}
            </ToolsGroup>
          ))}
          <ToolsGroup label={i18n(ADDON_GROUP.labelKey, ADDON_GROUP.label)}>
            {findTools(['skills']).map(renderDesktopItem)}
            <ComposerPluginItems isOpen={isOpen} mode={mode} onPick={onPick} />
          </ToolsGroup>
        </>
      ) : (
        <>
          {findTools(DESKTOP_PRIMARY_TOOLS).map(renderDesktopItem)}
          <MoreTools onMore={onMore} />
        </>
      )}
    </div>
  );
}
