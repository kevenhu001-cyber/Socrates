import React from 'react';
import { Icon } from '../icons/Icon';
import type { IconName } from '../icons/iconRegistry';
import { MessageOverflow, type OverflowAction } from './MessageOverflow';
import type { ChatMessage } from '../types/domain';
import type { MessageToolbarCallbacks } from './types';
import { useMessageToolbarCallbacks } from './useMessageActions';
import type { MessageContextMenu } from './useMessageContextMenu';
import { i18n } from '../../ui/legacyI18n.ts';
import { Button } from '../ui/v3/button';
import { TOOL_BUTTON, ToolButton } from './ToolButton';
import { Tooltip } from '../ui/Tooltip';
import { useCopyFeedback, type CopyFeedback } from '../ui/useCopyFeedback';

const ShareIcon: IconName = 'chromeShare';
const ThumbsUpIcon: IconName = 'chromeThumbUp';
const ThumbsDownIcon: IconName = 'chromeThumbDown';
const BranchIcon: IconName = 'branch';
const ReExplainIcon: IconName = 'bulb';
const ReadAloudIcon: IconName = 'chromeSpeaker';
const CopyIcon: IconName = 'chromeCopy';
const CheckIcon: IconName = 'chromeCopyCheck';
const EditIcon: IconName = 'chromeEdit';
const TrashIcon: IconName = 'chromeTrash';
const RegenerateIcon: IconName = 'chromeRegenerate';

/* The toolbar glyph: the shared icon set, drawn the way the toolbar's own
 * sheet expects it (18px on the 24px grid, geometric edges). */
const toolbarIcon = (name: IconName) => (
  <Icon name={name} size={18} shapeRendering="geometricPrecision" />
);

interface MessageBranchSwitcherProps {
  currentIndex: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
}

function MessageBranchSwitcher({
  currentIndex,
  total,
  onPrev,
  onNext,
}: MessageBranchSwitcherProps): React.ReactElement {
  return (
    <div
      className="msg-branch-switcher"
      role="group"
      aria-label={i18n('message.branch.navigation', 'Message versions')}
    >
      <Tooltip label={i18n('message.branch.prev', 'Previous version')}>
        <Button
          variant="ghost"
          size="icon-sm"
          className={`${TOOL_BUTTON} msg-branch-btn msg-branch-prev`}
          disabled={currentIndex <= 0}
          onClick={onPrev}
          title={i18n('message.branch.prev', 'Previous version')}
        >
          <Icon name="chevronLeft" size={12} />
        </Button>
      </Tooltip>
      <span className="msg-branch-counter" aria-live="polite">
        {currentIndex + 1} / {total}
      </span>
      <Tooltip label={i18n('message.branch.next', 'Next version')}>
        <Button
          variant="ghost"
          size="icon-sm"
          className={`${TOOL_BUTTON} msg-branch-btn msg-branch-next`}
          disabled={currentIndex >= total - 1}
          onClick={onNext}
          title={i18n('message.branch.next', 'Next version')}
        >
          <Icon name="chevronRight" size={12} />
        </Button>
      </Tooltip>
    </div>
  );
}

interface MessageToolbarProps {
  message: ChatMessage;
  role: 'user' | 'assistant';
  onEdit?: () => void;
  pending?: boolean;
  compactTrigger?: boolean;
  /** True for the newest row in the transcript — the one that keeps its
   *  full action row on touch, where there is no hover to reveal the rest. */
  isLatest?: boolean;
  contextMenu?: MessageContextMenu;
}

interface MessageToolbarActionsProps {
  role: 'user' | 'assistant';
  callbacks: MessageToolbarCallbacks;
  copyState: CopyFeedback;
  liked: boolean;
  onCopy: () => void;
  onThumbsUp: () => void;
  /** Historical rows and compact phone prompts use the overflow menu. */
  compact: boolean;
  contextMenu?: MessageContextMenu;
}

function buildOverflowActions(
  role: 'user' | 'assistant' | 'system',
  callbacks: MessageToolbarCallbacks,
  copyLabel: string,
  copied: boolean,
  onCopy: () => void,
  onThumbsUp: () => void,
): { primaryActions: OverflowAction[]; secondaryActions: OverflowAction[] } {
  const primaryActions: OverflowAction[] =
    role === 'user'
      ? [
          { label: copyLabel, icon: copied ? CheckIcon : CopyIcon, onClick: onCopy },
          {
            label: i18n('message.edit', 'Edit message'),
            icon: EditIcon,
            onClick: () => callbacks.onEdit?.(),
          },
        ]
      : [
          { label: copyLabel, icon: copied ? CheckIcon : CopyIcon, onClick: onCopy },
          {
            label: i18n('message.regenerate', 'Regenerate response'),
            icon: RegenerateIcon,
            onClick: () => callbacks.onRegenerate?.(),
          },
          { label: i18n('message.helpful', 'Helpful'), icon: ThumbsUpIcon, onClick: onThumbsUp },
          {
            label: i18n('message.notHelpful', 'Not helpful'),
            icon: ThumbsDownIcon,
            onClick: () => callbacks.onThumbsDown?.(),
          },
        ];

  const secondaryActions: OverflowAction[] = [
    {
      label: i18n('message.share', 'Share conversation'),
      icon: ShareIcon,
      onClick: () => callbacks.onShare?.(),
    },
    {
      label: i18n('message.branch', 'Branch from here'),
      icon: BranchIcon,
      onClick: () => callbacks.onBranch?.(),
    },
    {
      label: i18n('message.readAloud', 'Read aloud'),
      icon: ReadAloudIcon,
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => callbacks.onReadAloud?.(event),
    },
    {
      label: i18n('message.reExplain', 'Re-explain from a different angle'),
      icon: ReExplainIcon,
      onClick: () => callbacks.onReExplain?.(),
    },
  ].filter((action) => {
    if (action.icon === ShareIcon) return Boolean(callbacks.onShare);
    if (action.icon === BranchIcon) return Boolean(callbacks.onBranch);
    if (action.icon === ReadAloudIcon) return Boolean(callbacks.onReadAloud);
    return Boolean(callbacks.onReExplain);
  });

  return { primaryActions, secondaryActions };
}

function MessageToolbarActions({
  role,
  callbacks,
  copyState,
  liked,
  onCopy,
  onThumbsUp,
  compact,
  contextMenu,
}: MessageToolbarActionsProps): React.ReactElement {
  const copied = copyState === 'copied';
  const copyLabel = copied
    ? i18n('message.copied', 'Copied')
    : copyState === 'failed'
      ? i18n('clipboard.failed', 'Copy failed')
      : i18n('message.copy', 'Copy');
  const { primaryActions, secondaryActions } = buildOverflowActions(
    role,
    callbacks,
    copyLabel,
    copied,
    onCopy,
    onThumbsUp,
  );

  if (compact)
    return (
      <MessageOverflow
        actions={[
          ...primaryActions,
          ...secondaryActions,
          {
            label: i18n('message.delete', 'Delete message'),
            icon: TrashIcon,
            onClick: () => callbacks.onDelete?.(),
            destructive: true,
          },
        ]}
        contextMenu={contextMenu}
      />
    );

  return (
    <>
      <ToolButton
        label={copyLabel}
        onClick={onCopy}
        className={
          copied ? 'active is-copied' : copyState === 'failed' ? 'is-copy-failed' : undefined
        }
      >
        {toolbarIcon(copied ? CheckIcon : CopyIcon)}
      </ToolButton>
      {role === 'user' && (
        <>
          <ToolButton
            label={i18n('message.share', 'Share conversation')}
            onClick={() => callbacks.onShare?.()}
          >
            {toolbarIcon('chromeShare')}
          </ToolButton>
          <ToolButton
            label={i18n('message.edit', 'Edit message')}
            onClick={() => callbacks.onEdit?.()}
          >
            {toolbarIcon('chromeEdit')}
          </ToolButton>
          <ToolButton
            label={i18n('message.delete', 'Delete message')}
            onClick={() => callbacks.onDelete?.()}
            className="msg-toolbar-desktop-only"
          >
            {toolbarIcon('chromeTrash')}
          </ToolButton>
        </>
      )}
      {role === 'assistant' && (
        <>
          <ToolButton
            label={i18n('message.readAloud', 'Read aloud')}
            onClick={(event: React.MouseEvent<HTMLButtonElement>) => callbacks.onReadAloud?.(event)}
          >
            {toolbarIcon('chromeSpeaker')}
          </ToolButton>
          <span className="msg-toolbar-feedback">
            <ToolButton
              label={i18n('message.helpful', 'Helpful')}
              aria-pressed={liked}
              onClick={onThumbsUp}
              className={liked ? 'active' : undefined}
            >
              {toolbarIcon(liked ? 'thumbsUpFilled' : ThumbsUpIcon)}
            </ToolButton>
            <ToolButton
              label={i18n('message.notHelpful', 'Not helpful')}
              onClick={() => callbacks.onThumbsDown?.()}
            >
              {toolbarIcon('chromeThumbDown')}
            </ToolButton>
          </span>
          <ToolButton
            label={i18n('message.regenerate', 'Regenerate response')}
            onClick={() => callbacks.onRegenerate?.()}
          >
            {toolbarIcon('chromeRegenerate')}
          </ToolButton>
          <MessageOverflow
            actions={secondaryActions.filter((action) => action.icon !== ReadAloudIcon)}
          />
        </>
      )}
    </>
  );
}

function MessageToolbar({
  message,
  role,
  onEdit,
  pending = false,
  compactTrigger = false,
  isLatest,
  contextMenu,
}: MessageToolbarProps): React.ReactElement | null {
  const legacyCallbacks = useMessageToolbarCallbacks(message);
  const callbacks = onEdit ? { ...legacyCallbacks, onEdit } : legacyCallbacks;
  const { state: copyState, copy: handleCopy } = useCopyFeedback(callbacks.onCopy);
  const [liked, setLiked] = React.useState(false);
  const [, refreshLanguage] = React.useReducer((revision: number) => revision + 1, 0);
  React.useEffect(() => {
    document.addEventListener('socrates:langchange', refreshLanguage);
    return () => document.removeEventListener('socrates:langchange', refreshLanguage);
  }, []);
  const id =
    typeof message.id === 'string'
      ? message.id
      : typeof message.clientId === 'string'
        ? message.clientId
        : '';

  const handleThumbsUp = () => {
    callbacks.onThumbsUp?.();
    setLiked((prev) => !prev);
  };

  // Reserve the same toolbar geometry during playback without mounting any
  // actionable controls. Completion reveals actions without growing the row.
  if (pending) {
    return (
      <div
        className="msg-toolbar"
        data-role={role}
        data-message-id={id}
        aria-hidden="true"
        inert
        style={{ visibility: 'hidden', opacity: 0 }}
      />
    );
  }

  const branchInfo = message.branchInfo;
  const hasBranches = !!(
    branchInfo &&
    Array.isArray(branchInfo.variants) &&
    branchInfo.variants.length > 1
  );
  const compact = compactTrigger || Boolean(contextMenu);

  return (
    <div
      className={contextMenu ? 'msg-context-actions' : 'msg-toolbar'}
      data-role={role}
      data-message-id={id}
      data-compact={compact ? 'true' : undefined}
      style={!contextMenu && role === 'assistant' && isLatest ? { opacity: 1 } : undefined}
    >
      {hasBranches && callbacks.onSwitchBranch && (!contextMenu || isLatest === false) && (
        <MessageBranchSwitcher
          currentIndex={branchInfo.currentIndex}
          total={branchInfo.variants.length}
          onPrev={() => callbacks.onSwitchBranch?.(branchInfo.currentIndex - 1)}
          onNext={() => callbacks.onSwitchBranch?.(branchInfo.currentIndex + 1)}
        />
      )}
      <MessageToolbarActions
        role={role}
        callbacks={callbacks}
        copyState={copyState}
        liked={liked}
        onCopy={handleCopy}
        onThumbsUp={handleThumbsUp}
        compact={compact}
        contextMenu={contextMenu}
      />
    </div>
  );
}

export { MessageToolbar };
