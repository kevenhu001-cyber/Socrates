import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { TagInput, type Tag } from '@openai/apps-sdk-ui/components/TagInput';
import { Button } from '../ui/v3/button';
import { Label } from '../ui/v3/form';
import './TagEditorPopover.css';

export interface TagEditorLabels {
  title: string;
  field: string;
  placeholder: string;
  suggested: string;
  cancel: string;
  save: string;
  saving: string;
  saveFailed: string;
  remove: string;
}

export interface TagEditorPopoverProps {
  tags: readonly string[];
  knownTags: readonly string[];
  labels: TagEditorLabels;
  onSave: (tags: string[]) => Promise<void>;
  onClose: () => void;
}

const MAX_TAG_LENGTH = 30;
const MAX_TAGS = 12;
const DELIMITERS = [',', '，'];
const CHIP = '[data-tag]';
const REMOVE = '[data-tag] [role="button"]';
const CHIP_NAV_KEYS = ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Backspace'];

function needsLiteralChipLookup(value: string): boolean {
  // The SDK interpolates the selected text into an attribute selector.
  // Existing names with punctuation still work through their remove action.
  return ['"', '\\', '\n', '\r', '\f'].some((character) => value.includes(character));
}

function validTag(value: string): Tag {
  return { value, valid: true };
}

function normalizeDraft(proposed: Tag[], current: Tag[]): Tag[] {
  const existing = new Set(current.map(({ value }) => value));
  const names = new Set<string>();
  for (const { value } of proposed) {
    // Preserve existing names exactly; only split/limit newly entered text.
    const parts = existing.has(value)
      ? [value]
      : value
          .split(/[,，]/)
          .map((part) => Array.from(part.trim()).slice(0, MAX_TAG_LENGTH).join(''));
    for (const part of parts) {
      if (part) names.add(part);
      if (names.size === MAX_TAGS) return Array.from(names, validTag);
    }
  }
  return Array.from(names, validTag);
}

interface SessionTagFieldProps {
  field: RefObject<HTMLDivElement | null>;
  composition: RefObject<boolean>;
  draft: Tag[];
  busy: boolean;
  labels: Pick<TagEditorLabels, 'field' | 'placeholder' | 'remove'>;
  update: (next: Tag[]) => void;
  append: (value: string) => void;
}

function SessionTagField({
  field,
  composition,
  draft,
  busy,
  labels,
  update,
  append,
}: SessionTagFieldProps) {
  const inputId = useId();
  const restoreAfterRemove = useRef(false);
  useLayoutEffect(() => {
    // v0.2 TagInput does not expose chip label/keyboard customization. Give
    // its real remove actions localized names and the standard Tab sequence.
    field.current?.querySelectorAll<HTMLElement>(REMOVE).forEach((remove) => {
      const name = remove.closest<HTMLElement>(CHIP)?.dataset.tag;
      if (!name) return;
      remove.tabIndex = busy ? -1 : 0;
      remove.setAttribute('aria-label', `${labels.remove}: ${name}`);
      remove.setAttribute('aria-disabled', String(busy));
    });
    if (restoreAfterRemove.current) {
      restoreAfterRemove.current = false;
      field.current?.querySelector('input')?.focus({ preventScroll: true });
    }
  }, [busy, draft, field, labels.remove]);

  function handleFieldKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (composition.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
      // Let the operating system finish the candidate without the SDK adding
      // a partial tag or the app dismissing the editor on Escape.
      event.stopPropagation();
      return;
    }
    const remove = (event.target instanceof Element ? event.target : null)?.closest<HTMLElement>(
      REMOVE,
    );
    if (remove && ['Enter', ' ', 'Backspace', 'Delete'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      if (!busy) {
        restoreAfterRemove.current = true;
        remove.click();
      }
      return;
    }
    // Tab must navigate out of the field; draft changes on blur are local.
    if (
      event.key === 'Tab' ||
      (CHIP_NAV_KEYS.includes(event.key) &&
        draft.some(({ value }) => needsLiteralChipLookup(value)))
    ) {
      event.stopPropagation();
    }
  }

  return (
    <div
      ref={field}
      className="tag-editor-field"
      onCompositionStartCapture={() => {
        composition.current = true;
      }}
      onCompositionEndCapture={() => {
        composition.current = false;
      }}
      onKeyDownCapture={handleFieldKeys}
      onClickCapture={(event) => {
        if (!(event.target instanceof Element)) return;
        const chip = event.target.closest<HTMLElement>(CHIP);
        const name = chip?.dataset.tag;
        if (!chip || !name || !needsLiteralChipLookup(name)) return;
        event.stopPropagation();
        if (busy) return;
        if (event.target.closest(REMOVE)) {
          restoreAfterRemove.current = true;
          update(draft.filter(({ value }) => value !== name));
        } else {
          chip.querySelector<HTMLElement>(REMOVE)?.focus();
        }
      }}
      onPasteCapture={(event) => {
        if (busy || composition.current || !(event.target instanceof HTMLInputElement)) return;
        const text = event.clipboardData.getData('text/plain');
        if (!DELIMITERS.some((delimiter) => text.includes(delimiter))) return;
        // Process all entries once; repeated SDK callbacks during one
        // paste use the same pre-paste controlled value.
        event.preventDefault();
        event.stopPropagation();
        append(text);
      }}
    >
      <Label htmlFor={inputId} className="sr-only">
        {labels.field}
      </Label>
      <TagInput
        id={inputId}
        size="2xl"
        autoFocus
        delimiters={DELIMITERS}
        maxTags={MAX_TAGS}
        disabled={busy}
        placeholder={labels.placeholder}
        value={draft}
        onChange={update}
      />
    </div>
  );
}

export function TagEditorPopover({
  tags,
  knownTags,
  labels,
  onSave,
  onClose,
}: TagEditorPopoverProps) {
  const titleId = useId();
  const field = useRef<HTMLDivElement>(null);
  const composition = useRef(false);
  const saving = useRef(false);
  const saveButton = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState(() => Array.from(new Set(tags), validTag));
  // The SDK flushes its pending text on blur/outside press, which can occur
  // immediately before a suggestion or Save is clicked.
  const latest = useRef(draft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useLayoutEffect(() => {
    if (error && document.activeElement === document.body) {
      saveButton.current?.focus({ preventScroll: true });
    }
  }, [error]);

  const update = (proposed: Tag[]) => {
    if (saving.current) return;
    const next = normalizeDraft(proposed, latest.current);
    latest.current = next;
    setDraft(next);
    setError(false);
  };
  const append = (value: string) => update([...latest.current, validTag(value)]);

  async function save() {
    if (saving.current || composition.current) return;
    // Explicit Save also includes pending text on platforms where tapping a
    // button does not move focus out of the input before the click.
    const pending = field.current?.querySelector('input')?.value.trim();
    if (pending) append(pending);
    saving.current = true;
    setBusy(true);
    setError(false);
    try {
      await onSave(latest.current.map(({ value }) => value));
    } catch {
      saving.current = false;
      setBusy(false);
      setError(true);
      return;
    }
    onClose();
  }

  const suggestions =
    draft.length < MAX_TAGS
      ? knownTags.filter((tag) => !draft.some(({ value }) => value === tag)).slice(0, MAX_TAGS)
      : [];

  return (
    <div
      className="flex min-w-0 flex-col gap-3"
      role="dialog"
      aria-labelledby={titleId}
      onMouseDownCapture={(event) => {
        const button = (event.target instanceof Element ? event.target : null)?.closest('button');
        const active = document.activeElement;
        if (
          button &&
          active instanceof HTMLInputElement &&
          active.value.trim() &&
          field.current?.contains(active)
        ) {
          // SDK treats outside mousedown and blur as additions. Keep the
          // action under the pointer until click; Save takes the pending text.
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <div id={titleId} className="text-sm font-medium text-foreground">
        {labels.title}
      </div>

      <SessionTagField
        field={field}
        composition={composition}
        draft={draft}
        busy={busy}
        labels={labels}
        update={update}
        append={append}
      />

      {suggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="w-full text-xs font-medium text-muted-foreground">
            {labels.suggested}
          </span>
          {suggestions.map((tag) => (
            <Button
              key={tag}
              variant="outline"
              size="sm"
              className="max-w-full"
              title={tag}
              disabled={busy}
              onClick={() => append(tag)}
            >
              <span className="truncate">{tag}</span>
            </Button>
          ))}
        </div>
      )}

      {error && (
        <Alert color="danger" variant="soft" description={labels.saveFailed} indicator={false} />
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" size="touch" disabled={busy} onClick={onClose}>
          {labels.cancel}
        </Button>
        <Button ref={saveButton} size="touch" loading={busy} onClick={() => void save()}>
          {busy ? labels.saving : labels.save}
        </Button>
      </div>
    </div>
  );
}
