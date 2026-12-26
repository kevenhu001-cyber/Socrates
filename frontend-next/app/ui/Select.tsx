import { ComboBox } from '@heroui/react/combo-box';
import { Description } from '@heroui/react/description';
import { Input } from '@heroui/react/input';
import { Label } from '@heroui/react/label';
import { ListBox } from '@heroui/react/list-box';
import { Select as HeroSelect } from '@heroui/react/select';
import type { ReactNode } from 'react';

type Option = { value: string; label: string; disabled?: boolean };
type Props = {
  label?: ReactNode;
  'aria-label'?: string;
  description?: ReactNode;
  data: readonly (string | Option)[];
  value?: string | null;
  onChange?: (value: string | null) => void;
  allowDeselect?: boolean;
  disabled?: boolean;
  required?: boolean;
  searchable?: boolean;
  className?: string;
  classNames?: { input?: string; section?: string; dropdown?: string };
  variant?: string;
  leftSection?: ReactNode;
  rightSection?: ReactNode;
  renderOption?: (data: { option: Option }) => ReactNode;
};

export function Select({
  label,
  description,
  data,
  value,
  onChange,
  allowDeselect,
  disabled,
  required,
  searchable,
  className,
  classNames,
  variant,
  leftSection,
  rightSection,
  renderOption,
  'aria-label': ariaLabel,
}: Props) {
  const items = data.map((item) =>
    typeof item === 'string' ? { value: item, label: item } : item,
  );
  const options = items.map((item) => (
    <ListBox.Item
      key={item.value}
      id={item.value}
      textValue={item.label}
      isDisabled={item.disabled}
    >
      {renderOption?.({ option: item }) ?? item.label}
      <ListBox.ItemIndicator />
    </ListBox.Item>
  ));
  const fieldLabel = label && <Label>{label}</Label>;
  const help = description && <Description>{description}</Description>;
  const change = (key: string | number | null) => {
    if (key !== null || allowDeselect !== false) onChange?.(key === null ? null : String(key));
  };
  if (searchable) {
    return (
      <ComboBox
        className={className}
        aria-label={ariaLabel}
        selectedKey={value}
        onSelectionChange={change}
        isRequired={required}
        isDisabled={disabled}
      >
        {fieldLabel}
        <ComboBox.InputGroup>
          {leftSection}
          <Input className={classNames?.input} />
          <ComboBox.Trigger />
        </ComboBox.InputGroup>
        <ComboBox.Popover className={classNames?.dropdown}>
          <ListBox>{options}</ListBox>
        </ComboBox.Popover>
        {help}
      </ComboBox>
    );
  }
  return (
    <HeroSelect
      className={className}
      aria-label={ariaLabel}
      value={value}
      onChange={change}
      isRequired={required}
      isDisabled={disabled}
      variant={variant === 'secondary' ? 'secondary' : undefined}
    >
      {fieldLabel}
      <HeroSelect.Trigger className={classNames?.input}>
        {leftSection}
        <HeroSelect.Value />
        {allowDeselect !== false && <HeroSelect.ClearButton />}
        {rightSection ?? <HeroSelect.Indicator />}
      </HeroSelect.Trigger>
      {help}
      <HeroSelect.Popover className={classNames?.dropdown}>
        <ListBox>{options}</ListBox>
      </HeroSelect.Popover>
    </HeroSelect>
  );
}
