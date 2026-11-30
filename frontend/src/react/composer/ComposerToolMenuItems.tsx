import { ComposerPluginItems } from './ComposerPluginItems';
import { MenuItem, MobileToolRow } from './ComposerToolItems';
import {
  i18n,
  menuCopy,
  MOBILE_GROUP_ORDER,
  MOBILE_THINKING_SPEC,
  MOBILE_MEDIA_ACTIONS,
  TOOL_GROUPS,
  toolDefinitions,
  workflowGlyph,
  type MenuItemSpec,
} from './composerToolsMenuData';
import {
  useActiveModelLabel,
  useStoredReasoningEffort,
} from '../chat-configuration/useChatConfigurationLabels';
import { effortLabel } from '../chat-configuration/ChatConfigurationPanels';
import type { ComposerToolsAction } from './types';
import { Button } from '../ui/v3/button';
import { Icon } from '../../legacy/Icon';

const PRIMARY_TOOLS = ['webSearch', 'createImage', 'deepResearch'];
const DESKTOP_PRIMARY_TOOLS = ['upload', ...PRIMARY_TOOLS];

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
  const effort = useStoredReasoningEffort();
  const modelLabel = useActiveModelLabel();
  const definitions = toolDefinitions();
  const findTools = (actions: ReadonlyArray<string>) =>
    actions
      .map((key) => definitions.find((spec) => spec.key === key))
      .filter((spec): spec is MenuItemSpec => Boolean(spec));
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
        subtitle={more ? description : undefined}
        active={spec.key === activeKey}
        isToggle={spec.kind === 'toggle'}
        onPick={onPick}
      />
    );
  };
  const desktopGroups = more
    ? TOOL_GROUPS.map((group) => ({
        ...group,
        tools: findTools(group.actions.filter((action) => !DESKTOP_PRIMARY_TOOLS.includes(action))),
      })).filter((group) => group.tools.length)
    : [];
  const mobileMore = more
    ? [
        ...findTools(
          MOBILE_GROUP_ORDER.flatMap((group) => group.actions).filter(
            (action) => action !== 'upload' && !PRIMARY_TOOLS.includes(action),
          ),
        ),
        MOBILE_THINKING_SPEC,
      ]
    : [];

  return (
    <>
      <div className="composer-tools-desktop-items">
        {more
          ? desktopGroups.map((group) => {
              const label = i18n(group.labelKey, group.label);
              return (
                <div
                  className="composer-tools-group"
                  role="group"
                  aria-label={label}
                  key={group.key}
                >
                  <div className="composer-tools-section-label" aria-hidden="true">
                    {label}
                  </div>
                  {group.tools.map(renderDesktopItem)}
                </div>
              );
            })
          : findTools(DESKTOP_PRIMARY_TOOLS).map(renderDesktopItem)}
      </div>
      <div className="composer-tools-mobile-items">
        {more ? (
          <div className="composer-tools-mobile-list">
            {mobileMore.map(renderMobileItem)}
            <MobileToolRow
              action="model"
              iconName="model"
              title={i18n('chatconfig.model', 'Model')}
              rightText={modelLabel}
              onPick={onPick}
            />
            <MobileToolRow
              action="reasoningEffort"
              iconName="analyze"
              title={i18n('chatconfig.effort', 'Reasoning effort')}
              rightText={effortLabel(effort)}
              onPick={onPick}
            />
          </div>
        ) : (
          <>
            <div
              className="composer-tools-media"
              role="group"
              aria-label={i18n('composer.tools.group.context', 'Add context')}
            >
              {MOBILE_MEDIA_ACTIONS.map((item) => (
                <MobileToolRow
                  key={item.action}
                  action={item.action}
                  iconName={item.iconName}
                  title={i18n(item.labelKey, item.label)}
                  onPick={onPick}
                />
              ))}
            </div>
            <div className="composer-tools-mobile-list">
              {findTools(PRIMARY_TOOLS).map(renderMobileItem)}
              <MobileToolRow
                action="managePlugins"
                iconName="plug"
                title={i18n('composer.tools.plugins', 'Plugins')}
                onPick={onPick}
              />
            </div>
          </>
        )}
      </div>
      {more ? (
        <ComposerPluginItems isOpen={isOpen} mode={mode} onPick={onPick} />
      ) : (
        <Button
          type="button"
          variant="surface"
          size="surface"
          className="composer-tools-item composer-tools-more"
          role="menuitem"
          onClick={(event) => {
            event.stopPropagation();
            onMore();
          }}
        >
          <span className="composer-tools-icon">
            <Icon name="more" size={18} />
          </span>
          <span className="composer-tools-title">
            {i18n('composer.tools.headingHint', 'More tools')}
          </span>
          <Icon name="chevronRight" size={16} />
        </Button>
      )}
    </>
  );
}
