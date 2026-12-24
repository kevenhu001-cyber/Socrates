import { Group, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import type { DemonstrationParameter } from '@socrates/core/demonstration';
import { useLanguage } from '../../../../lib/language';
import { RichText } from '../../RichText';
import styles from './simulationSettings.module.css';

const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

export default function SimulationParameterInput({
  parameter,
  value,
  onCommit,
}: {
  parameter: DemonstrationParameter;
  value: number;
  onCommit: (value: number) => void;
}) {
  const t = useLanguage();
  const [draft, setDraft] = useState<{ text: string; from: number; invalid: boolean }>();
  const pending = draft?.from === value ? draft : undefined;
  const label = parameter.label || parameter.id;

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
    setDraft(undefined);
    if (next !== value) onCommit(next);
  };

  return (
    <Group gap="var(--sc-sp-1)" align="baseline" wrap="wrap" className={styles.inputGroup}>
      <TextInput
        size="xs"
        className={styles.numberInput}
        aria-label={t({ en: `${label} exact value`, zh: `${label}精确值` })}
        value={pending?.text ?? String(value)}
        autoComplete="off"
        spellCheck={false}
        maxLength={32}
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
        <Text size="xs" c="dimmed">
          <RichText inline text={parameter.unit} />
        </Text>
      )}
    </Group>
  );
}
