import { Group, NativeSelect, Stack, Text, TextInput } from '@mantine/core';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { useState } from 'react';
import { useLanguage } from '../../../../lib/language';
import type { SolverControls, SolverOptions } from './protocol';

export default function SolverEditor({
  controls,
  solver,
  onApply,
}: {
  controls: SolverControls;
  solver?: SolverOptions;
  onApply: (options?: SolverOptions) => void;
}) {
  const t = useLanguage();
  const initial = solver ?? controls.defaults;
  const [method, setMethod] = useState(initial.method);
  const [step, setStep] = useState(String(initial.step));
  const [rtol, setRtol] = useState(String(initial.rtol));
  const [atol, setAtol] = useState(String(initial.atol));
  const [error, setError] = useState('');
  const fixed = method === 'rk4';
  const low = fixed ? 0.002 : 1e-6;
  const high = fixed ? 0.05 : 1;
  const toleranceValid = (value: number) => value >= 1e-10 && value <= 0.01;

  const apply = () => {
    const next = { method, step: Number(step), rtol: Number(rtol), atol: Number(atol) };
    if (
      !(next.step >= low && next.step <= high) ||
      Math.ceil(controls.duration / next.step) > 10000
    ) {
      setError(
        t({
          en: `Enter a step between ${low} and ${high} s with at most 10,000 nominal steps.`,
          zh: `步长须在 ${low} 至 ${high} 秒之间，名义步数最多 10,000 步。`,
        }),
      );
      return;
    }
    if (!fixed && (!toleranceValid(next.rtol) || !toleranceValid(next.atol))) {
      setError(
        t({
          en: 'Enter absolute and relative tolerances between 1e-10 and 0.01.',
          zh: '相对和绝对误差容限须在 1e-10 至 0.01 之间。',
        }),
      );
      return;
    }
    setError('');
    onApply(fixed ? { ...next, rtol: initial.rtol, atol: initial.atol } : next);
  };

  return (
    <Stack gap="xs">
      <NativeSelect
        label={t({ en: 'Integration method', zh: '积分方法' })}
        value={method}
        data={controls.methods.map((value) => ({ value, label: value.toUpperCase() }))}
        onChange={(event) => {
          const next = controls.methods.find((option) => option === event.currentTarget.value);
          if (next) setMethod(next);
          setError('');
        }}
      />
      <TextInput
        label={
          fixed
            ? t({ en: 'Step (s)', zh: '步长（秒）' })
            : t({ en: 'Maximum step (s)', zh: '最大步长（秒）' })
        }
        value={step}
        onChange={(event) => setStep(event.currentTarget.value)}
      />
      {!fixed && (
        <Group grow align="start">
          <TextInput
            label={t({ en: 'Relative tolerance', zh: '相对误差容限' })}
            value={rtol}
            onChange={(event) => setRtol(event.currentTarget.value)}
          />
          <TextInput
            label={t({ en: 'Absolute tolerance', zh: '绝对误差容限' })}
            value={atol}
            onChange={(event) => setAtol(event.currentTarget.value)}
          />
        </Group>
      )}
      {error && (
        <Text role="alert" size="xs" c="dimmed">
          {error}
        </Text>
      )}
      <Group>
        <Button type="button" color="primary" size="sm" onClick={apply}>
          {t({ en: 'Apply solver settings', zh: '应用求解设置' })}
        </Button>
        <Button
          type="button"
          color="secondary"
          variant="ghost"
          size="sm"
          onClick={() => {
            setMethod(controls.defaults.method);
            setStep(String(controls.defaults.step));
            setRtol(String(controls.defaults.rtol));
            setAtol(String(controls.defaults.atol));
            setError('');
            onApply();
          }}
        >
          {t({ en: 'Use model defaults', zh: '恢复模型默认值' })}
        </Button>
      </Group>
    </Stack>
  );
}
