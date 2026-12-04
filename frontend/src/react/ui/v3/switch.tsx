import type { AriaAttributes } from 'react';
import {
  Switch as AppsSdkSwitch,
  type SwitchProps as AppsSdkSwitchProps,
} from '@openai/apps-sdk-ui/components/Switch';

export type SwitchProps = AppsSdkSwitchProps & AriaAttributes;

export function Switch(props: SwitchProps) {
  return <AppsSdkSwitch data-slot="switch" {...props} />;
}
