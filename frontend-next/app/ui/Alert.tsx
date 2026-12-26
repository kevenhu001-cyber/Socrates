import { Alert as HeroAlert } from '@heroui/react/alert';
import { CloseButton } from '@heroui/react/close-button';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { useLanguage } from '../lib/language';

type Props = Omit<ComponentPropsWithoutRef<'div'>, 'title' | 'color'> & {
  color?: string;
  title?: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  component?: 'output';
  mb?: number | string;
  withCloseButton?: boolean;
  onClose?: () => void;
};

const statuses = {
  red: 'danger',
  danger: 'danger',
  teal: 'success',
  green: 'success',
  yellow: 'warning',
  orange: 'warning',
  info: 'accent',
  primary: 'accent',
} as const;

export function Alert({
  color,
  title,
  description,
  icon,
  actions,
  component,
  mb,
  withCloseButton,
  onClose,
  children,
  style,
  role,
  ...props
}: Props) {
  const t = useLanguage();
  const status = statuses[color as keyof typeof statuses];
  const content = (
    <>
      <HeroAlert.Indicator>{icon}</HeroAlert.Indicator>
      <HeroAlert.Content>
        {title && <HeroAlert.Title>{title}</HeroAlert.Title>}
        {(description || children) && (
          <HeroAlert.Description<'div'> render={(attributes) => <div {...attributes} />}>
            {description ?? children}
          </HeroAlert.Description>
        )}
      </HeroAlert.Content>
      {actions}
      {withCloseButton && (
        <CloseButton onPress={onClose} aria-label={t({ en: 'Close', zh: '关闭' })} />
      )}
    </>
  );
  const alert = (
    <HeroAlert
      {...props}
      status={status}
      role={role ?? (status === 'danger' ? 'alert' : 'status')}
      style={{ marginBottom: mb, ...style }}
    >
      {content}
    </HeroAlert>
  );
  return component === 'output' ? <output>{alert}</output> : alert;
}
