import { useId, useRef, useState, type ReactNode } from 'react';
import { TextInput } from '../../../ui/Fields';
import { NumberInput } from '../../../ui/NumberInput';
import { useEscapeToClose } from '../../../lib/useEscapeToClose';
import { useLanguage } from '../../../lib/language';
import { RichText } from '../RichText';
import { sliderPrecision } from './simulation/valueFormat';
import styles from '../chat.module.css';

const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

export default function SurfaceNumberInput({
  label,
  unit,
  min,
  max,
  value,
  step,
  onCommit,
}: {
  label: string;
  unit?: string;
  min: number;
  max: number;
  value: number;
  /** Omit for continuous simulation parameters. Their step only governs dragging. */
  step?: number;
  onCommit: (value: number) => void;
}) {
  const t = useLanguage();
  const errorId = useId();
  const field = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{ text: string; from: number; invalid: boolean }>();
  const pending = draft?.from === value ? draft : undefined;
  useEscapeToClose(field, Boolean(pending), () => setDraft(undefined));
  if (draft && !pending) setDraft(undefined);
  // Reserve the digits the slider can produce, without a form-sized gutter.
  // Continuous parameters can also have a more precise, hand-entered value.
  const places = step ? sliderPrecision(step, min, max) : 0;
  const digits = String(Math.trunc(Math.max(Math.abs(min), Math.abs(max)))).length;
  const valueChars = Math.max(
    step ? 3 : 4,
    String(value).length,
    digits + (min < 0 ? 1 : 0) + (places ? places + 1 : 0),
  );

  const commit = () => {
    if (!pending) return;
    const text = pending.text.trim();
    const next = Number(text);
    if (!DECIMAL.test(text) || !Number.isFinite(next) || next < min || next > max) {
      setDraft({ ...pending, invalid: true });
      return;
    }
    let result = next;
    if (step) {
      const precision = Math.min(15, sliderPrecision(step, min, max));
      const ticks = Math.round((next - min) / step);
      const snapped = Number((min + ticks * step).toFixed(precision));
      result = Math.min(max, Math.max(min, snapped));
    }
    setDraft(undefined);
    if (result !== value) onCommit(result);
  };

  return (
    <div className={styles.surfaceNumber} ref={field}>
      <TextInput
        variant="secondary"
        className={styles.surfaceNumberInput}
        inputMode="decimal"
        aria-label={t({ en: `${label} exact value`, zh: `${label}精确值` })}
        value={pending?.text ?? String(value)}
        autoComplete="off"
        spellCheck={false}
        maxLength={32}
        style={{ inlineSize: `calc(${Math.min(valueChars, 12)}ch + 0.875rem)` }}
        onFocus={(event) => event.currentTarget.select()}
        aria-invalid={pending?.invalid || undefined}
        aria-describedby={pending?.invalid ? errorId : undefined}
        onChange={(event) =>
          setDraft({ text: event.currentTarget.value, from: value, invalid: false })
        }
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          }
        }}
      />
      {unit && (
        <span className={styles.surfaceNumberUnit}>
          <RichText inline text={unit} />
        </span>
      )}
      {pending?.invalid && (
        <span role="alert" id={errorId} className={styles.surfaceNumberError}>
          {t({
            en: `Enter a number from ${min} to ${max}.`,
            zh: `请输入 ${min} 到 ${max} 之间的数值。`,
          })}
        </span>
      )}
    </div>
  );
}

/** Standalone number with local +/- controls. Keep an empty draft local so
 * clearing the field never publishes NaN to linked views. */
export function SurfaceStepper({
  value,
  onChange,
  ...props
}: Readonly<{
  'aria-label': string;
  label?: ReactNode;
  value: number | string;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
}>) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <NumberInput
      {...props}
      aria-label={props.label ? undefined : props['aria-label']}
      className={styles.surfaceStepper}
      variant="secondary"
      value={draft ?? value}
      onChange={(next) => {
        if (typeof next === 'number' && Number.isFinite(next)) {
          setDraft(null);
          onChange(next);
        } else {
          setDraft(String(next));
        }
      }}
      onBlur={() => setDraft(null)}
    />
  );
}
