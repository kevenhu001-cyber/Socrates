// Convenience exports for feature-local code. Cold-path consumers should import
// only the leaf module they need, keeping unrelated controls out of boot.
export { Button, type ButtonProps } from './button';
export { Badge, type BadgeProps } from './badge';
export { Input, type InputProps } from './input';
export { Textarea, type TextareaProps } from './textarea';
export { Switch, type SwitchProps } from './switch';
export { Checkbox, type CheckboxProps } from './checkbox';

export { AppsSDKUIProvider } from '@openai/apps-sdk-ui/components/AppsSDKUIProvider';
export { Alert, type AlertProps } from '@openai/apps-sdk-ui/components/Alert';
export { Avatar, type AvatarProps } from '@openai/apps-sdk-ui/components/Avatar';
export {
  ButtonLink,
  CopyButton,
  type CopyButtonProps,
} from '@openai/apps-sdk-ui/components/Button';
export { EmptyMessage } from '@openai/apps-sdk-ui/components/EmptyMessage';
export {
  CircularProgress,
  LoadingDots,
  LoadingIndicator,
  type CircularProgressProps,
  type LoadingDotsProps,
  type LoadingIndicatorProps,
} from '@openai/apps-sdk-ui/components/Indicator';
export { Menu } from '@openai/apps-sdk-ui/components/Menu';
export { Popover } from '@openai/apps-sdk-ui/components/Popover';
export { RadioGroup, type RadioGroupProps } from '@openai/apps-sdk-ui/components/RadioGroup';
export {
  SegmentedControl,
  type SegmentedControlProps,
} from '@openai/apps-sdk-ui/components/SegmentedControl';
export { Select, type SelectProps } from '@openai/apps-sdk-ui/components/Select';
export { Slider, type SliderProps } from '@openai/apps-sdk-ui/components/Slider';
export { Tooltip, type TooltipProps } from '@openai/apps-sdk-ui/components/Tooltip';
