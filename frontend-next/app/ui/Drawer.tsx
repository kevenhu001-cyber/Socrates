import { Drawer as HeroDrawer } from '@heroui/react/drawer';
import type { ComponentProps, CSSProperties, ReactNode } from 'react';
import { useLanguage } from '../lib/language';

type Props = {
  opened: boolean;
  onClose: () => void;
  position: 'left' | 'right' | 'bottom' | 'top';
  size?: string;
  title?: ReactNode;
  withCloseButton?: boolean;
  closeButtonProps?: ComponentProps<typeof HeroDrawer.CloseTrigger>;
  closeOnEscape?: boolean;
  padding?: number;
  classNames?: { overlay?: string; content?: string; body?: string; close?: string };
  contentStyle?: CSSProperties;
  'aria-label'?: string;
  'data-workspace-drawer'?: boolean;
  children: ReactNode;
};

export function Drawer({
  opened,
  onClose,
  position,
  size,
  title,
  withCloseButton = true,
  closeButtonProps,
  closeOnEscape = true,
  padding,
  classNames,
  contentStyle,
  'aria-label': label,
  'data-workspace-drawer': workspace,
  children,
}: Props) {
  const t = useLanguage();
  const edge = position === 'left' || position === 'right';
  const dimension = size === 'lg' ? '32rem' : size;
  return (
    <HeroDrawer.Backdrop
      isOpen={opened}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      isKeyboardDismissDisabled={!closeOnEscape}
      className={classNames?.overlay}
    >
      <HeroDrawer.Content placement={position}>
        <HeroDrawer.Dialog
          aria-label={label}
          data-workspace-drawer={workspace || undefined}
          className={classNames?.content}
          style={{
            width: edge ? dimension : undefined,
            maxHeight: edge ? undefined : dimension,
            padding,
            ...contentStyle,
          }}
        >
          {withCloseButton && (
            <HeroDrawer.CloseTrigger
              className={classNames?.close}
              aria-label={t({ en: 'Close', zh: '关闭' })}
              {...closeButtonProps}
            />
          )}
          {title && (
            <HeroDrawer.Header>
              <HeroDrawer.Heading>{title}</HeroDrawer.Heading>
            </HeroDrawer.Header>
          )}
          <HeroDrawer.Body className={classNames?.body} style={{ padding }}>
            {children}
          </HeroDrawer.Body>
        </HeroDrawer.Dialog>
      </HeroDrawer.Content>
    </HeroDrawer.Backdrop>
  );
}
