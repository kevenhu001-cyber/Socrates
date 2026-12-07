import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Check, Copy, Warning } from '@openai/apps-sdk-ui/components/Icon';
import { useId, type ReactNode } from 'react';
import { MathText } from '../rn/useInlineMath';
import { copyText } from '../ui/clipboard';
import { useCopyFeedback } from '../ui/useCopyFeedback';
import { i18n } from '../../ui/legacyI18n.ts';

export type IntelligentDisplayMode = 'inline' | 'compact' | 'carousel' | 'fullscreen' | 'pip';

/** Interactive results stay embedded in the answer. */
export function IntelligentSurface({
  children,
  title,
  description,
  eyebrow,
  copyValue,
}: {
  children: ReactNode;
  title?: string;
  description?: string;
  eyebrow?: string;
  copyValue?: string;
  displayMode?: IntelligentDisplayMode;
}) {
  const titleId = useId();
  const { state: copyState, copy } = useCopyFeedback(
    async () => (copyValue ? copyText(copyValue) : false),
    copyValue,
  );
  const copyLabel = i18n('intui.copy', 'Copy content');
  const copyFeedback =
    copyState === 'copied'
      ? i18n('intui.copied', 'Copied')
      : copyState === 'failed'
        ? i18n('intui.copyFailed', 'Copy failed')
        : '';
  const CopyGlyph = copyState === 'copied' ? Check : copyState === 'failed' ? Warning : Copy;

  const showHeader = Boolean(title || description || copyValue);
  return (
    <section
      className="intui-surface-shell"
      data-display-mode="inline"
      data-has-title={Boolean(title)}
      aria-labelledby={title ? titleId : undefined}
      aria-label={title ? undefined : i18n('intui.surface', 'Interactive result')}
    >
      {showHeader ? (
        <header
          className={`intui-surface-header${!title && !description ? ' is-actions-only' : ''}`}
        >
          <div className="intui-surface-heading">
            {eyebrow && title ? (
              <div className="intui-surface-eyebrow">
                <MathText text={eyebrow} />
              </div>
            ) : null}
            {title ? (
              <h3 id={titleId} className="intui-panel-title intui-surface-title">
                <MathText text={title} />
              </h3>
            ) : null}
            {description ? (
              <div className="intui-panel-description intui-surface-description">
                <MathText text={description} />
              </div>
            ) : null}
          </div>
          {copyValue ? (
            <div className="intui-surface-actions">
              <Button
                type="button"
                data-slot="button"
                className="intui-surface-copy"
                color={copyState === 'failed' ? 'danger' : 'secondary'}
                variant="ghost"
                size="md"
                iconSize="sm"
                pill
                uniform
                aria-label={copyLabel}
                title={copyFeedback || copyLabel}
                onClick={copy}
              >
                <CopyGlyph aria-hidden="true" focusable="false" />
              </Button>
              <span className="sr-only" role="status">
                {copyFeedback}
              </span>
            </div>
          ) : null}
        </header>
      ) : null}
      <div className="intui-surface-document">{children}</div>
    </section>
  );
}
