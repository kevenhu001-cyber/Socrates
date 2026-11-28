import {
  Button as AppsSdkButton,
  type ButtonProps as AppsSdkButtonProps,
} from '@openai/apps-sdk-ui/components/Button';

export type ButtonProps = Omit<AppsSdkButtonProps, 'color'> & {
  color?: AppsSdkButtonProps['color'];
};

export function Button({ color = 'secondary', pill = true, ...props }: ButtonProps) {
  return <AppsSdkButton color={color} pill={pill} {...props} />;
}
