import { shellHost } from '../../ui/shellHosts.ts';
import { useEffect, useRef } from 'react';
import { SettingsRow } from '../layout/SettingsRow';
import { Select } from '@openai/apps-sdk-ui/components/Select';

/** A labelled, keyboard-navigable preference; labels remain localized while
 * only the stable option value is persisted by its owning service. */
export function PreferenceSelect({
  id,
  label,
  description,
  value,
  options,
  onValueChange,
}: Readonly<{
  id: string;
  label: string;
  description?: string;
  value: string;
  options: Array<{ value: string; label: string; description?: string }>;
  onValueChange: (value: string) => void;
}>) {
  const triggerRef = useRef<HTMLElement | null>(null);

  const focusTrigger = () => {
    requestAnimationFrame(() => requestAnimationFrame(() => triggerRef.current?.focus()));
  };

  /* The SDK keeps the form value on a hidden input and renders the visible
     trigger without forwarding arbitrary ARIA props to it. Name the trigger
     and expose the style hook the settings CSS expects on the element the
     user actually focuses. */
  useEffect(() => {
    const trigger = shellHost(id)?.closest<HTMLElement>('[role="button"]');
    if (!trigger) return;
    triggerRef.current = trigger;
    trigger.setAttribute('aria-label', label);
    trigger.dataset.slot = 'select-trigger';
    trigger.dataset.settingsId = id;
  }, [id, label]);

  /* The SDK closes the popover back to <body>; restore focus to the trigger
     after Escape so keyboard users keep their place. */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (triggerRef.current?.getAttribute('aria-expanded') === 'true') focusTrigger();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, []);

  return (
    <SettingsRow
      htmlFor={id}
      label={label}
      description={description}
      className="settings-choice"
      control={
        <Select
          id={id}
          options={options}
          value={value}
          onChange={(option) => {
            onValueChange(option.value);
            focusTrigger();
          }}
          variant="outline"
          size="md"
          pill={false}
          optionClassName="settings-select-option"
          listMinWidth={options.some((option) => option.description) ? 240 : 144}
          listMaxWidth={288}
          block={false}
          align="end"
          /* The reference draws a rendered preference as its current value
             followed by one downward chevron; the SDK's default is a stacked
             up/down pair, which reads as a spin control. */
          dropdownIconType="chevronDown"
          triggerClassName="settings-select-control"
        />
      }
    />
  );
}
