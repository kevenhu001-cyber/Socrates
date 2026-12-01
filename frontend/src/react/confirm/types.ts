export type { ConfirmSnapshot } from '../../state/confirmState.ts';

declare global {
  interface Window {
    closeConfirm?: (resolveWith?: boolean) => void;
  }
}
