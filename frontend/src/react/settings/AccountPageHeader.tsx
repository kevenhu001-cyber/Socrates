import type { ReactNode } from 'react';
import { Icon, type IconProps } from '../icons/Icon';
import { Button } from '../ui/v3/button';
import { PageHeader } from '../ui/page/PageHeader';

/** Compatibility adapter: account pages share the PageHeader contract. */
export function AccountPageHeader({
  title,
  titleId,
  eyebrow,
  description,
  backLabel,
  backId,
  backIcon = 'chevronLeft',
  onBack,
  children,
}: Readonly<{
  title: string;
  titleId: string;
  eyebrow?: string;
  description?: ReactNode;
  backLabel: string;
  backId: string;
  backIcon?: IconProps['name'];
  onBack: () => void;
  children?: ReactNode;
}>) {
  return (
    <PageHeader
      variant="account"
      title={title}
      titleId={titleId}
      eyebrow={eyebrow}
      description={description}
      titleTabIndex={-1}
      leading={
        <Button variant="ghost" size="icon-lg" id={backId} aria-label={backLabel} onClick={onBack}>
          <Icon name={backIcon} size={20} />
        </Button>
      }
      actions={children}
    />
  );
}
