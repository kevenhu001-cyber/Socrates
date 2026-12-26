import { Toast, toast as notify } from '@heroui/react/toast';

export interface ToastInput {
  message: string;
  action?: { label: string; onClick: () => void };
  tone?: 'default' | 'error';
}

export function toast({ message, action, tone }: ToastInput) {
  const id = notify(message, {
    variant: tone === 'error' ? 'danger' : 'default',
    timeout: 5000,
    actionProps: action
      ? {
          children: action.label,
          variant: 'tertiary',
          onPress: () => {
            action.onClick();
            notify.close(id);
          },
        }
      : undefined,
  });
  return id;
}

export function Toaster() {
  return <Toast.Provider />;
}
