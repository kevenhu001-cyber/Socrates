import { Checkbox as HeroCheckbox } from '@heroui/react/checkbox';
import { CheckboxGroup } from '@heroui/react/checkbox-group';
import { Description } from '@heroui/react/description';
import { Label } from '@heroui/react/label';
import { Radio as HeroRadio } from '@heroui/react/radio';
import { RadioGroup as HeroRadioGroup } from '@heroui/react/radio-group';
import { Switch as HeroSwitch } from '@heroui/react/switch';
import { ToggleButton } from '@heroui/react/toggle-button';
import { ToggleButtonGroup } from '@heroui/react/toggle-button-group';
import type { ComponentProps, HTMLAttributes, ReactNode } from 'react';

type SwitchProps = Omit<ComponentProps<typeof HeroSwitch>, 'children' | 'onChange'> & {
  checked?: boolean;
  disabled?: boolean;
  label?: ReactNode;
  description?: ReactNode;
  onCheckedChange?: (value: boolean) => void;
  onChange?: (event: { currentTarget: { checked: boolean }; target: { checked: boolean } }) => void;
};

export function Switch({
  checked,
  disabled,
  label,
  description,
  id,
  onCheckedChange,
  onChange,
  ...props
}: SwitchProps) {
  return (
    <HeroSwitch
      {...props}
      id={id}
      isSelected={checked}
      isDisabled={disabled}
      onChange={(value) => {
        onCheckedChange?.(value);
        onChange?.({ currentTarget: { checked: value }, target: { checked: value } });
      }}
    >
      <HeroSwitch.Content
        aria-label={props['aria-label']}
        aria-describedby={props['aria-describedby']}
      >
        <HeroSwitch.Control>
          <HeroSwitch.Thumb />
        </HeroSwitch.Control>
        {label}
      </HeroSwitch.Content>
      {description && <Description>{description}</Description>}
    </HeroSwitch>
  );
}

type CheckboxProps = Omit<ComponentProps<typeof HeroCheckbox>, 'children' | 'onChange'> & {
  checked?: boolean;
  disabled?: boolean;
  indeterminate?: boolean;
  label?: ReactNode;
  onCheckedChange?: (value: boolean) => void;
  onChange?: (event: { currentTarget: { checked: boolean }; target: { checked: boolean } }) => void;
};

function CheckboxField({
  checked,
  disabled,
  indeterminate,
  label,
  onCheckedChange,
  onChange,
  ...props
}: CheckboxProps) {
  return (
    <HeroCheckbox
      {...props}
      isSelected={checked}
      isDisabled={disabled}
      isIndeterminate={indeterminate}
      onChange={(value) => {
        onCheckedChange?.(value);
        onChange?.({ currentTarget: { checked: value }, target: { checked: value } });
      }}
    >
      <HeroCheckbox.Content>
        <HeroCheckbox.Control>
          <HeroCheckbox.Indicator />
        </HeroCheckbox.Control>
        {label}
      </HeroCheckbox.Content>
    </HeroCheckbox>
  );
}

function CheckboxList({
  label,
  description,
  children,
  ...props
}: Omit<ComponentProps<typeof CheckboxGroup>, 'children'> & {
  label?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <CheckboxGroup {...props}>
      {label && <Label>{label}</Label>}
      {description && <Description>{description}</Description>}
      {children}
    </CheckboxGroup>
  );
}

export const Checkbox = Object.assign(CheckboxField, { Group: CheckboxList });

function RadioField({
  label,
  description,
  disabled,
  children,
  ...props
}: Omit<ComponentProps<typeof HeroRadio>, 'children'> & {
  label?: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <HeroRadio {...props} isDisabled={disabled}>
      <HeroRadio.Content>
        <HeroRadio.Control>
          <HeroRadio.Indicator />
        </HeroRadio.Control>
        {label ?? children}
      </HeroRadio.Content>
      {description && <Description>{description}</Description>}
    </HeroRadio>
  );
}

function RadioList({
  label,
  disabled,
  direction,
  children,
  ...props
}: Omit<ComponentProps<typeof HeroRadioGroup>, 'children'> & {
  label?: ReactNode;
  disabled?: boolean;
  direction?: 'row' | 'column' | 'col';
  children: ReactNode;
}) {
  return (
    <HeroRadioGroup
      {...props}
      isDisabled={disabled}
      orientation={direction === 'row' ? 'horizontal' : 'vertical'}
    >
      {label && <Label>{label}</Label>}
      {children}
    </HeroRadioGroup>
  );
}

export const Radio = Object.assign(RadioField, { Group: RadioList });
export const RadioGroup = Object.assign(RadioList, { Item: RadioField });

function Segments<T extends string>({
  value,
  onChange,
  block,
  disabled,
  size,
  ...props
}: Omit<HTMLAttributes<HTMLDivElement>, 'onChange'> & {
  value: T;
  onChange?: (value: T) => void;
  block?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md' | 'lg';
}) {
  return (
    <ToggleButtonGroup
      {...props}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[value]}
      onSelectionChange={(keys) => {
        const next = keys.values().next().value;
        if (typeof next === 'string') onChange?.(next as T);
      }}
      fullWidth={block}
      isDisabled={disabled}
      size={size}
    />
  );
}

function Segment({
  value,
  ...props
}: Omit<ComponentProps<typeof ToggleButton>, 'id'> & { value: string }) {
  return <ToggleButton {...props} id={value} />;
}

export const SegmentedControl = Object.assign(Segments, { Option: Segment });
