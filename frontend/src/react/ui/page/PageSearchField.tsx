import type { KeyboardEventHandler, Ref } from 'react';
import { Icon } from '../../icons/Icon';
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
  inputId,
  clear,
  onKeyDown,
}: {
  label: string;
  query: string;
  onQuery: (value: string) => void;
  className?: string;
  inputRef?: Ref<HTMLInputElement>;
  inputId?: string;
  clear?: { label: string; onClick: () => void };
  /** Keys the field itself must act on, e.g. Enter or ArrowDown into a list. */
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
}) {
  // Keep the clear action outside the input's label. The input already
  // has a programmatic name, including when its placeholder disappears.
  const Frame = clear ? 'div' : Label;
  return (
    <Frame className={cn('ui-page-search', className)} data-clearable={clear ? '' : undefined}>
      <Icon name="search" size={16} />
      <Input
        variant="plain"
        id={inputId}
        ref={inputRef}
        type="search"
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={label}
        aria-label={label}
      />
      {clear && query ? (
        <button
          type="button"
          className="ui-page-search-clear"
          aria-label={clear.label}
          onClick={clear.onClick}
        >
          <Icon name="close" size={16} aria-hidden="true" />
        </button>
      ) : null}
    </Frame>
  );
}
