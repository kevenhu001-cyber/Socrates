import { Menu } from '@openai/apps-sdk-ui/components/Menu';
import { Button } from '../ui/v3/button';
import { PageIconButton } from '../ui/page/PageIconAction';
import { Icon } from '../icons/Icon';
import { useTranslation } from './useTranslation';

export type CanvasMode = 'view-original' | 'view-edited' | 'edit';

interface CanvasToolbarProps {
  mode: CanvasMode;
  extensionIcon: string;
  extensionLabel: string;
  hasEdited: boolean;
  isFullscreen?: boolean;
  onToggleEdit: () => void;
  onCopy: () => void;
  onIterate: () => void;
  onFullscreen: () => void;
  onToggleOriginal: () => void;
}

/**
 * Edit / Done / Copy / Iterate / Fullscreen toolbar for
 * the ChatGPT-style canvas block. Always rendered above the body; the
 * Edit/Done label toggles based on the current mode.
 */
export function CanvasToolbar({
  mode,
  extensionIcon,
  extensionLabel,
  hasEdited,
  isFullscreen,
  onToggleEdit,
  onCopy,
  onIterate,
  onFullscreen,
  onToggleOriginal,
}: CanvasToolbarProps) {
  const t = useTranslation();
  const editLabel = mode === 'edit' ? t('composer.canvas.done') : t('composer.canvas.edit');
  return (
    <div className="canvas-block-header">
      <span className="canvas-block-chip">
        <span
          className="canvas-block-chip-icon"
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: extensionIcon }}
        />
        <span className="canvas-block-chip-label">{extensionLabel}</span>
      </span>
      {hasEdited ? (
        <span className="canvas-block-edited-badge">{t('composer.canvas.edited')}</span>
      ) : null}
      <div className="canvas-block-actions">
        <Button
          type="button"
          variant={mode === 'edit' ? 'default' : 'secondary'}
          size="sm"
          aria-pressed={mode === 'edit'}
          data-action="canvas-edit"
          onClick={onToggleEdit}
        >
          {editLabel}
        </Button>
        <Menu modal={false}>
          <Menu.Trigger>
            <PageIconButton aria-label={t('sidebar.nav.more')}>
              <Icon name="more" size={18} />
            </PageIconButton>
          </Menu.Trigger>
          <Menu.Content align="end" minWidth={160}>
            <Menu.Item data-action="canvas-copy" onSelect={onCopy}>
              {t('composer.canvas.copy')}
            </Menu.Item>
            <Menu.Item data-action="canvas-iterate" onSelect={onIterate}>
              {t('composer.canvas.iterate')}
            </Menu.Item>
            <Menu.Separator />
            <Menu.Item
              data-action="canvas-original"
              disabled={mode === 'edit'}
              onSelect={onToggleOriginal}
            >
              {mode === 'view-original'
                ? t('composer.canvas.editedView')
                : t('composer.canvas.original')}
            </Menu.Item>
            <Menu.Item data-action="canvas-fullscreen" onSelect={onFullscreen}>
              {isFullscreen ? t('composer.canvas.exitFullscreen') : t('composer.canvas.fullscreen')}
            </Menu.Item>
          </Menu.Content>
        </Menu>
      </div>
    </div>
  );
}
