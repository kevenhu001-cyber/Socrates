import { Expand } from '@openai/apps-sdk-ui/components/Icon';
import type { MouseEvent } from 'react';
import { Button } from '../ui/v3/button';

export interface ArtifactControlProps {
  kind: 'retry' | 'fullscreen' | 'open';
  label: string;
  className: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  title?: string;
  i18nTitle?: string;
  i18nAria?: string;
}

export function ArtifactControl({
  kind,
  label,
  className,
  onClick,
  title,
  i18nTitle,
  i18nAria,
}: ArtifactControlProps) {
  if (kind === 'fullscreen') {
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className={className}
        title={title}
        aria-label={label}
        data-i18n-title={i18nTitle}
        data-i18n-aria={i18nAria}
        onClick={onClick}
      >
        <Expand aria-hidden="true" focusable="false" />
      </Button>
    );
  }

  return (
    <Button
      type="button"
      variant={kind === 'retry' ? 'outline' : 'secondary'}
      size="sm"
      className={className}
      title={title}
      aria-label={kind === 'open' ? label : undefined}
      onClick={onClick}
    >
      {label}
    </Button>
  );
}
