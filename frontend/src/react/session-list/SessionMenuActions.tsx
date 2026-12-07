import { Icon } from '../icons/Icon';
import type { RefObject } from 'react';
import type { FoundationMenuItem } from '../menu/FoundationMenu';
import { getLegacyActionsOrNull } from '../legacy/gateway.ts';
import { t } from '../../ui/legacyI18n.ts';
import type { SessionRowMenuProps } from './types';

type SessionMenuActionsProps = Pick<
  SessionRowMenuProps,
  | 'session'
  | 'onClose'
  | 'onRename'
  | 'onTag'
  | 'onPin'
  | 'onArchive'
  | 'onDelete'
  | 'onMoveToProject'
> & { Item: typeof FoundationMenuItem; focusRef: RefObject<HTMLElement | null> };

export function SessionMenuActions({
  session,
  onClose,
  onRename,
  onTag,
  onPin,
  onArchive,
  onDelete,
  onMoveToProject,
  Item,
  focusRef,
}: SessionMenuActionsProps) {
  const share = () => {
    onClose();
    getLegacyActionsOrNull()?.messages.openShareModal(session.id);
  };
  const pinLabel = session.pinned ? 'session.ctxUnpin' : 'session.ctxPin';

  return (
    <>
      <Item
        className="recent-item-menu-row recent-item-share"
        title={t('session.ctxShare')}
        onClick={share}
      >
        <span className="recent-item-action-icon">
          <Icon name="share" size={16} />
        </span>
        <span className="recent-item-action-text">{t('session.ctxShare')}</span>
      </Item>
      <Item
        className="recent-item-menu-row recent-item-rename"
        title={t('session.ctxRename')}
        onClick={onRename}
      >
        <span className="recent-item-action-icon">
          <Icon name="edit" size={16} />
        </span>
        <span className="recent-item-action-text">{t('session.ctxRename')}</span>
      </Item>
      <Item
        className="recent-item-menu-row recent-item-tag-btn"
        title={t('session.editTags')}
        aria-label={t('session.editTags')}
        onClick={onTag}
      >
        <span className="recent-item-action-icon">
          <Icon name="tag" size={16} />
        </span>
        <span className="recent-item-action-text">{t('session.editTags')}</span>
      </Item>
      <div className="recent-item-menu-divider" />
      <Item className="recent-item-menu-row recent-item-pin" title={t(pinLabel)} onClick={onPin}>
        <span className="recent-item-action-icon">
          <Icon name={session.pinned ? 'pinFilled' : 'pin'} size={16} />
        </span>
        <span className="recent-item-action-text">{t(pinLabel)}</span>
      </Item>
      <Item
        className="recent-item-menu-row recent-item-archive"
        data-archive-session="1"
        title={t('session.ctxArchive')}
        aria-label={t('session.ctxArchive')}
        data-i18n-title="session.ctxArchive"
        data-i18n-aria="session.ctxArchive"
        onClick={onArchive}
      >
        <span className="recent-item-action-icon">
          <Icon name="archive" size={16} />
        </span>
        <span className="recent-item-action-text" data-i18n-key="session.ctxArchive">
          {t('session.ctxArchive')}
        </span>
      </Item>
      <Item
        className="recent-item-menu-row recent-item-del"
        title={t('session.ctxDelete')}
        aria-label={t('session.ctxDelete')}
        data-i18n-title="session.ctxDelete"
        data-i18n-aria="session.ctxDelete"
        onClick={onDelete}
      >
        <span className="recent-item-action-icon">
          <Icon name="trash" size={16} />
        </span>
        <span className="recent-item-action-text" data-i18n-key="session.ctxDelete">
          {t('session.ctxDelete')}
        </span>
      </Item>
      <div className="recent-item-menu-divider" />
      <Item
        ref={focusRef}
        closeOnClick={false}
        className="recent-item-menu-row recent-item-project"
        title={t('session.ctxMoveToProject')}
        onClick={onMoveToProject}
      >
        <span className="recent-item-action-icon">
          <Icon name="folder" size={16} />
        </span>
        <span className="recent-item-action-text">{t('session.ctxMoveToProject')}</span>
        <Icon name="chevronRight" size={14} className="recent-item-action-trailing" />
      </Item>
    </>
  );
}
