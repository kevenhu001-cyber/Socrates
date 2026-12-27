import { Button as HeroButton } from '@heroui/react/button';
import { Spinner } from '@heroui/react/spinner';
import { buttonVariants } from '@heroui/styles';
import type { ComponentProps, ComponentPropsWithRef, ReactNode } from 'react';
import { Link } from 'react-router';
import '../heroui-controls.css';

type Appearance = {
  color?: string;
  variant?: string;
  size?: string | number;
  block?: boolean;
  fullWidth?: boolean;
};

function appearance({ color, variant, size, block, fullWidth }: Appearance) {
  const quiet = variant === 'ghost' || variant === 'subtle';
  const secondary =
    color === 'secondary' ||
    color === 'gray' ||
    variant === 'light' ||
    (variant === 'soft' && color !== 'primary');
  const danger = color === 'red' || color === 'danger';
  return {
    variant:
      variant === 'tertiary' ||
      variant === 'danger-soft' ||
      variant === 'danger' ||
      variant === 'secondary'
        ? variant
        : danger
          ? quiet || secondary
            ? 'danger-soft'
            : 'danger'
          : quiet
            ? 'ghost'
            : variant === 'outline'
              ? 'outline'
              : secondary
                ? 'secondary'
                : 'primary',
    size:
      size === 'xs' || size === 'compact-xs' || size === 'compact-sm' || size === 'sm'
        ? 'sm'
        : size === 'lg' || size === 'xl' || size === '2xl'
          ? 'lg'
          : 'md',
    fullWidth: fullWidth ?? block,
  } as const;
}

export type ButtonProps = Omit<
  ComponentProps<typeof HeroButton>,
  | 'variant'
  | 'size'
  | 'children'
  | 'className'
  | 'style'
  | 'onMouseDown'
  | 'onClickCapture'
  | 'onClick'
> &
  Appearance & {
    children?: ReactNode;
    className?: string;
    style?: React.CSSProperties;
    'aria-description'?: string;
    disabled?: boolean;
    title?: string;
    inert?: boolean;
    onMouseDown?: React.MouseEventHandler<HTMLButtonElement>;
    onClickCapture?: React.MouseEventHandler<HTMLButtonElement>;
    onClick?: React.MouseEventHandler<HTMLButtonElement>;
    loading?: boolean;
    leftSection?: ReactNode;
    rightSection?: ReactNode;
    component?: typeof Link;
    to?: ComponentProps<typeof Link>['to'];
    uniform?: boolean;
    selected?: boolean;
    mb?: string | number;
    w?: string | number;
  };

export function Button({
  color,
  variant,
  size,
  block,
  fullWidth,
  loading,
  disabled,
  children,
  leftSection,
  rightSection,
  uniform,
  component,
  to,
  selected,
  mb,
  w,
  className,
  style,
  onClick,
  value,
  title,
  'aria-description': description,
  ...props
}: ButtonProps) {
  const variants = appearance({ color, variant, size, block, fullWidth });
  if (component && to != null) {
    return (
      <Link to={to} className={buttonVariants({ ...variants, className })}>
        {children}
      </Link>
    );
  }
  return (
    <HeroButton
      {...props}
      {...variants}
      className={className}
      style={{ marginBottom: mb, width: w, ...style }}
      isDisabled={disabled ?? props.isDisabled}
      isPending={loading ?? props.isPending}
      isIconOnly={uniform ?? props.isIconOnly}
      value={value === undefined ? undefined : String(value)}
      render={
        description || title
          ? (attributes) => <button {...attributes} aria-description={description} title={title} />
          : undefined
      }
      aria-pressed={props['aria-pressed'] ?? selected}
      onClick={
        onClick ? (event) => onClick(event as React.MouseEvent<HTMLButtonElement>) : undefined
      }
    >
      {(loading ?? props.isPending) ? <Spinner size="sm" color="current" /> : leftSection}
      {children}
      {rightSection}
    </HeroButton>
  );
}

type ButtonLinkProps = Omit<ComponentPropsWithRef<'a'>, 'color'> &
  Appearance & {
    as?: typeof Link;
    to?: ComponentProps<typeof Link>['to'];
    state?: ComponentProps<typeof Link>['state'];
  };

export function ButtonLink({
  color,
  variant,
  size,
  block,
  fullWidth,
  as,
  to,
  state,
  className,
  ...props
}: ButtonLinkProps) {
  const classes = buttonVariants({
    ...appearance({ color, variant, size, block, fullWidth }),
    className,
  });
  if (as && to != null) {
    return <Link {...props} className={classes} to={to} state={state} />;
  }
  return <a {...props} className={classes} />;
}
