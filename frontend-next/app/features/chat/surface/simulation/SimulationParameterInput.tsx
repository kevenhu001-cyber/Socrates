import { Typography } from '@heroui/react/typography';

import { TextInput } from '../../../../ui/Fields';
import { useState } from 'react';
import type { DemonstrationParameter } from '@socrates/core/demonstration';
import { useLanguage } from '../../../../lib/language';
import { RichText } from '../../RichText';
import { formatSliderValue, sliderPrecision } from './valueFormat';
import styles from './simulationSettings.module.css';

const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

export default function SimulationParameterInput({
  parameter,
  value,
  step,
  onCommit,
}: {
  parameter: DemonstrationParameter;
  value: number;
  step: number;
  onCommit: (value: number) => void;
}) {
  const t = useLanguage();
  const [draft, setDraft] = useState<{ text: string; from: number; invalid: boolean }>();
  const pending = draft?.from === value ? draft : undefined;
  const label = parameter.label || parameter.id;
  const valueChars = Math.max(
    2,
    formatSliderValue(parameter.min, step).length,
    formatSliderValue(parameter.max, step).length,
  );

  const commit = () => {
    if (!pending) return;
    const text = pending.text.trim();
    const next = Number(text);
    if (
      !DECIMAL.test(text) ||
      !Number.isFinite(next) ||
      next < parameter.min ||
      next > parameter.max
    ) {
      setDraft({ ...pending, invalid: true });
      return;
    }
    const clamped = Math.min(Math.max(next, parameter.min), parameter.max);
    const precision = Math.min(15, sliderPrecision(step, parameter.min, parameter.max));
    const normalized = Number(
      (parameter.min + Math.round((clamped - parameter.min) / step) * step).toFixed(precision),
    );
    setDraft(undefined);
    if (normalized !== value) onCommit(normalized);
  };

  return (
    <div className={['flex', styles.inputGroup].filter(Boolean).join(' ')}>
      <TextInput
        classNames={{ root: styles.numberField, input: styles.numberInput }}
        inputMode="decimal"
        aria-label={t({ en: `${label} exact value`, zh: `${label}精确值` })}
        value={pending?.text ?? String(value)}
        autoComplete="off"
        spellCheck={false}
        maxLength={32}
        style={{ inlineSize: `max(2rem, ${valueChars}ch)` }}
        error={
          pending?.invalid &&
          t({
            en: `Enter a number from ${parameter.min} to ${parameter.max}.`,
            zh: `请输入 ${parameter.min} 到 ${parameter.max} 之间的数值。`,
          })
        }
        onChange={(event) =>
          setDraft({ text: event.currentTarget.value, from: value, invalid: false })
        }
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          } else if (event.key === 'Escape' && pending) {
            event.stopPropagation();
            setDraft(undefined);
          }
        }}
      />
      {parameter.unit && (
        <Typography.Paragraph className={styles.inputUnit} size="sm" color="muted">
          <RichText inline text={parameter.unit} />
        </Typography.Paragraph>
      )}
    </div>
  );
}
