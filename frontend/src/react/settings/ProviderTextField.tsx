import { Input } from '../ui/v3/input';
import { Field, FieldDescription, FieldError, FieldLabel } from '../ui/v3/form';
interface ProviderTextFieldProps {
  id: string;
  field: 'label' | 'key' | 'model';
  label: string;
  placeholder: string;
  value?: string;
  defaultValue?: string;
  error?: string;
  description?: string;
  type?: 'text' | 'password';
  autoComplete?: string;
  inputRef?: (element: HTMLInputElement | null) => void;
  onChange: (value: string) => void;
}

export function ProviderTextField({
  id,
  field,
  label,
  placeholder,
  value,
  error,
  description,
  type = 'text',
  autoComplete,
  inputRef,
  onChange,
  defaultValue,
}: ProviderTextFieldProps) {
  const inputId = `provider-${id}-${field}`;
  const descriptionId = `${inputId}-description`;
  return (
    <Field data-invalid={Boolean(error)}>
      <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
      <Input
        id={inputId}
        ref={inputRef}
        data-field={field}
        type={type}
        autoComplete={autoComplete}
        aria-invalid={Boolean(error)}
        aria-describedby={error || description ? descriptionId : undefined}
        placeholder={placeholder}
        {...(value === undefined ? { defaultValue } : { value })}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? (
        <FieldError id={descriptionId}>{error}</FieldError>
      ) : description ? (
        <FieldDescription id={descriptionId}>{description}</FieldDescription>
      ) : null}
    </Field>
  );
}
