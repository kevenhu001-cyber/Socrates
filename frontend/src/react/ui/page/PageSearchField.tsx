import type { Ref } from 'react';
import { Icon } from '../../../legacy/Icon';
import { Input } from '../v3/input';
import { Label } from '../v3/form';
import { cn } from 'cn';

/** PageSearchField — the shared page search control (42px pill). */
export function PageSearchField({
  label,
  query,
  onQuery,
  className,
  inputRef,
}: {
  label: string;
  query: string;
  onQuery: (value: string) => void;
  className?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  return (
    <Label className={cn('ui-page-search', className)}>
      <Icon name="search" size={16} />
      <Input
        ref={inputRef}
        type="search"
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        placeholder={label}
        aria-label={label}
      />
    </Label>
  );
}
