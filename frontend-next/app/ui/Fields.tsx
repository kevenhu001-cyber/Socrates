import { Button } from '@heroui/react/button';
import { Description } from '@heroui/react/description';
import { FieldError } from '@heroui/react/field-error';
import { Input as HeroInput } from '@heroui/react/input';
import { InputGroup } from '@heroui/react/input-group';
import { Label } from '@heroui/react/label';
import { TextArea } from '@heroui/react/textarea';
import { TextField } from '@heroui/react/textfield';
import { useState, type ComponentPropsWithRef, type ReactNode } from 'react';
import { useLanguage } from '../lib/language';
import { PreviewIcon, EyeOffIcon } from './icons';

type FieldDecoration = {
  label?: ReactNode;
  description?: ReactNode;
  error?: ReactNode;
  invalid?: boolean;
  variant?: string;
  classNames?: Partial<
    Record<'root' | 'wrapper' | 'input' | 'label' | 'description' | 'error' | 'section', string>
  >;
};

type InputProps = Omit<ComponentPropsWithRef<'input'>, 'size'> &
  FieldDecoration & {
    leftSection?: ReactNode;
    rightSection?: ReactNode;
    startAdornment?: ReactNode;
    endAdornment?: ReactNode;
    w?: number | string;
    miw?: number | string;
    mb?: number | string;
    flex?: number | string;
  };

export function Input({
  label,
  description,
  error,
  invalid,
  classNames,
  variant,
  leftSection,
  rightSection,
  startAdornment,
  endAdornment,
  w,
  miw,
  mb,
  flex,
  style,
  className,
  disabled,
  required,
  ...props
}: InputProps) {
  const autoFocus =
    props.autoFocus || ('data-autofocus' in props && Boolean(props['data-autofocus']));
  const prefix = startAdornment ?? leftSection;
  const suffix = endAdornment ?? rightSection;
  const inputClass = classNames?.input ?? className;
  const input =
    prefix || suffix ? (
      <InputGroup
        fullWidth
        className={classNames?.wrapper ?? (classNames?.input ? undefined : className)}
      >
        {prefix && <InputGroup.Prefix className={classNames?.section}>{prefix}</InputGroup.Prefix>}
        <InputGroup.Input
          {...props}
          className={classNames?.input}
          disabled={disabled}
          required={required}
          autoFocus={autoFocus}
        />
        {suffix && <InputGroup.Suffix className={classNames?.section}>{suffix}</InputGroup.Suffix>}
      </InputGroup>
    ) : (
      <HeroInput
        {...props}
        fullWidth
        variant={variant === 'secondary' ? 'secondary' : undefined}
        className={inputClass}
        style={
          label || description || error
            ? undefined
            : { width: w, minWidth: miw, marginBottom: mb, flex, ...style }
        }
        disabled={disabled}
        required={required}
        autoFocus={autoFocus}
        aria-invalid={props['aria-invalid'] ?? (invalid || Boolean(error) || undefined)}
      />
    );
  if (!label && !description && !error && !prefix && !suffix) return input;
  return (
    <TextField
      className={classNames?.root ?? (classNames?.input ? className : undefined)}
      style={{ width: w, minWidth: miw, marginBottom: mb, flex, ...style }}
      isDisabled={disabled}
      isRequired={required}
      isInvalid={invalid || Boolean(error) || props['aria-invalid'] === true}
      aria-label={props['aria-label']}
      validationBehavior="aria"
    >
      {label && <Label className={classNames?.label}>{label}</Label>}
      {input}
      {description && <Description className={classNames?.description}>{description}</Description>}
      {error && <FieldError className={classNames?.error}>{error}</FieldError>}
    </TextField>
  );
}

export const TextInput = Input;

export function PasswordInput({ rightSection, ...props }: Omit<InputProps, 'type'>) {
  const [visible, setVisible] = useState(false);
  const t = useLanguage();
  return (
    <Input
      {...props}
      type={visible ? 'text' : 'password'}
      rightSection={
        rightSection ?? (
          <Button
            type="button"
            isIconOnly
            size="sm"
            variant="ghost"
            isDisabled={props.disabled}
            aria-label={
              visible
                ? t({ en: 'Hide password', zh: '隐藏密码' })
                : t({ en: 'Show password', zh: '显示密码' })
            }
            onPress={() => setVisible(!visible)}
          >
            {visible ? <EyeOffIcon /> : <PreviewIcon />}
          </Button>
        )
      }
    />
  );
}

type TextareaProps = ComponentPropsWithRef<'textarea'> &
  FieldDecoration & {
    autosize?: boolean;
    autoResize?: boolean;
    minRows?: number;
    maxRows?: number;
  };

export function Textarea({
  label,
  description,
  error,
  invalid,
  variant,
  classNames,
  className,
  autosize,
  autoResize,
  minRows,
  maxRows,
  style,
  disabled,
  required,
  ...props
}: TextareaProps) {
  const resize = autosize || autoResize;
  const input = (
    <TextArea
      {...props}
      fullWidth
      variant={variant === 'secondary' ? 'secondary' : undefined}
      className={classNames?.input ?? className}
      style={{
        fieldSizing: resize ? 'content' : undefined,
        minBlockSize: resize && minRows ? `calc(${minRows}lh + 1rem)` : undefined,
        maxBlockSize: resize && maxRows ? `calc(${maxRows}lh + 1rem)` : undefined,
        ...style,
      }}
      disabled={disabled}
      required={required}
      aria-invalid={props['aria-invalid'] ?? (invalid || Boolean(error) || undefined)}
    />
  );
  if (!label && !description && !error) return input;
  return (
    <TextField
      className={classNames?.root}
      isDisabled={disabled}
      isRequired={required}
      isInvalid={invalid || Boolean(error)}
      validationBehavior="aria"
    >
      {label && <Label className={classNames?.label}>{label}</Label>}
      {input}
      {description && <Description className={classNames?.description}>{description}</Description>}
      {error && <FieldError className={classNames?.error}>{error}</FieldError>}
    </TextField>
  );
}
