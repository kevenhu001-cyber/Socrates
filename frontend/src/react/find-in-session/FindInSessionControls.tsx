import { Input as ShadcnInput } from '../ui/v3/input';
import { Button as SurfaceButton } from '../ui/v3/button';
import type { ChangeEventHandler, CompositionEventHandler, KeyboardEventHandler, Ref } from 'react';
import { Icon } from '../icons/Icon';
import { i18n } from '../../ui/legacyI18n.ts';
import { FIND_INPUT_ID } from './findInSession.constants';

interface FindInSessionControlsProps {
  inputRef: Ref<HTMLInputElement>;
  value: string;
  countLabel: string;
  status: string;
  hasMatches: boolean;
  onChange: ChangeEventHandler<HTMLInputElement>;
  onCompositionEnd: CompositionEventHandler<HTMLInputElement>;
  onKeyDown: KeyboardEventHandler<HTMLDivElement>;
  onPrevious: () => void;
  onNext: () => void;
  onClose: () => void;
}

export function FindInSessionControls({
  inputRef,
  value,
  countLabel,
  status,
  hasMatches,
  onChange,
  onCompositionEnd,
  onKeyDown,
  onPrevious,
  onNext,
  onClose,
}: FindInSessionControlsProps) {
  const placeholder = i18n('find.placeholder', 'Find in conversation…');
  const previous = i18n('chrome.previousMatch', 'Previous match');
  const next = i18n('chrome.nextMatch', 'Next match');
  const close = i18n('chrome.closeFind', 'Close find');
  return (
    <div className="find-panel" onKeyDown={onKeyDown}>
      <div className="find-toolbar">
        <div className="find-field">
          <Icon name="search" size={16} />
          <ShadcnInput
            variant="plain"
            ref={inputRef}
            type="text"
            id={FIND_INPUT_ID}
            name="findInput"
            aria-label={i18n('find.title', 'Find in conversation')}
            placeholder={placeholder}
            autoComplete="off"
            spellCheck={false}
            value={value}
            onChange={onChange}
            onCompositionEnd={onCompositionEnd}
          />
          <span className="find-count" id="findCount" aria-live="polite">
            {countLabel}
          </span>
        </div>
        <div className="find-actions">
          <SurfaceButton
            variant="ghost"
            size="icon-xs"
            className="find-nav-btn"
            type="button"
            disabled={!hasMatches}
            onClick={onPrevious}
            title={previous}
            aria-label={previous}
          >
            <Icon name="chevronUp" size={16} />
          </SurfaceButton>
          <SurfaceButton
            variant="ghost"
            size="icon-xs"
            className="find-nav-btn"
            type="button"
            disabled={!hasMatches}
            onClick={onNext}
            title={next}
            aria-label={next}
          >
            <Icon name="chevronDown" size={16} />
          </SurfaceButton>
          <SurfaceButton
            variant="ghost"
            size="icon-xs"
            className="find-close-btn"
            type="button"
            onClick={onClose}
            title={close}
            aria-label={close}
          >
            <Icon name="close" size={16} />
          </SurfaceButton>
        </div>
      </div>
      <div className="find-status" role="status">
        {status}
      </div>
    </div>
  );
}
