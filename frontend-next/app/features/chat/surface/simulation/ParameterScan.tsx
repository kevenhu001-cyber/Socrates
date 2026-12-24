import { Group, NativeSelect, Stack, Table, Text, TextInput } from '@mantine/core';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import type { DemonstrationParameter } from '@socrates/core/demonstration';
import { useEffect, useRef, useState } from 'react';
import { downloadCsvRows } from '../../../../lib/download';
import { useLanguage } from '../../../../lib/language';
import { FigureStatus } from '../../viz/FigureCard';
import type {
  RawSource,
  ScanInput,
  ScanMetric,
  ScanPoint,
  SimulationReply,
  SimulationRequest,
} from './protocol';
import { MAX_SCAN_POINTS } from './protocol';
import { SimulationView } from './SimulationViews';
import { formatValue } from './valueFormat';

export default function ParameterScan({
  source,
  parameters,
  metrics,
  input,
  initial,
  onSnapshot,
  title,
}: {
  source: RawSource;
  parameters: DemonstrationParameter[];
  metrics: ScanMetric[];
  input: Omit<ScanInput, 'config'>;
  initial?: ScanInput;
  onSnapshot: (scan: ScanInput) => void;
  title: string;
}) {
  const t = useLanguage();
  const metricKey = (metric: ScanMetric) => `${metric.view}:${metric.metric}`;
  const [parameterId, setParameter] = useState(initial?.config.parameter ?? parameters[0]?.id);
  const parameter = parameters.find(({ id }) => id === parameterId) ?? parameters[0]!;
  const [selection, setSelection] = useState(
    initial ? metricKey(initial.config) : metricKey(metrics[0]!),
  );
  const metric = metrics.find((entry) => metricKey(entry) === selection) ?? metrics[0]!;
  const [min, setMin] = useState(String(initial?.config.min ?? parameter.min));
  const [max, setMax] = useState(String(initial?.config.max ?? parameter.max));
  const [count, setCount] = useState(String(initial?.config.count ?? 5));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ request: ScanInput; points: ScanPoint[] }>();
  const workerRef = useRef<Worker | null>(null);
  useEffect(() => () => workerRef.current?.terminate(), []);
  const metricName = (entry: ScanMetric) =>
    entry.label ??
    t({
      en: `Metric ${entry.view + 1}.${entry.metric + 1}`,
      zh: `指标 ${entry.view + 1}.${entry.metric + 1}`,
    });

  const run = (request: ScanInput) => {
    const { min, max, count } = request.config;
    const selected = parameters.find(({ id }) => id === request.config.parameter);
    if (
      !selected ||
      !(min >= selected.min && max <= selected.max && min < max) ||
      !Number.isInteger(count) ||
      count < 2 ||
      count > MAX_SCAN_POINTS
    ) {
      setError(
        t({
          en: `Choose an increasing range inside the parameter limits and 2–${MAX_SCAN_POINTS} points.`,
          zh: `请选择参数范围内的递增区间，并输入 2–${MAX_SCAN_POINTS} 个采样点。`,
        }),
      );
      return;
    }
    if (workerRef.current) return;
    setBusy(true);
    setError('');
    const fail = (message: string) => {
      workerRef.current?.terminate();
      workerRef.current = null;
      setError(message || t({ en: 'The scan failed.', zh: '参数扫描失败。' }));
      setBusy(false);
    };
    try {
      const worker = new Worker(new URL('./simulation.worker.ts', import.meta.url), {
        type: 'module',
      });
      workerRef.current = worker;
      worker.onerror = (event) => fail(event.message);
      worker.onmessage = ({ data }: MessageEvent<SimulationReply>) => {
        if (workerRef.current !== worker) return;
        if (data.type === 'ready')
          worker.postMessage({ ...request, type: 'scan' } satisfies SimulationRequest);
        if (data.type === 'error') fail(data.detail);
        if (data.type === 'scan') {
          worker.terminate();
          workerRef.current = null;
          setResult({ request, points: data.points });
          onSnapshot(request);
          setBusy(false);
        }
      };
      worker.postMessage({ type: 'init', source } satisfies SimulationRequest);
    } catch (err) {
      fail(err instanceof Error ? err.message : '');
    }
  };

  const measured = metrics.find(
    (entry) => result && metricKey(entry) === metricKey(result.request.config),
  );
  const scanned = parameters.find((entry) => entry.id === result?.request.config.parameter);
  const finite = result?.points.flatMap(({ value }) => (value === null ? [] : [value])) ?? [];
  const bottom = Math.min(...finite);
  const top = Math.max(...finite);
  const padding = Math.max((top - bottom) * 0.06, Math.abs(top) * 1e-9, 1e-12);

  return (
    <Stack gap="sm">
      <Group grow align="start">
        <NativeSelect
          label={t({ en: 'Parameter', zh: '扫描参数' })}
          value={parameter.id}
          data={parameters.map(({ id, label }) => ({ value: id, label: label || id }))}
          onChange={(event) => {
            const next = parameters.find(({ id }) => id === event.currentTarget.value);
            if (!next) return;
            setParameter(next.id);
            setMin(String(next.min));
            setMax(String(next.max));
          }}
        />
        <NativeSelect
          label={t({ en: 'Metric', zh: '观察指标' })}
          value={selection}
          data={metrics.map((entry) => ({ value: metricKey(entry), label: metricName(entry) }))}
          onChange={(event) => setSelection(event.currentTarget.value)}
        />
      </Group>
      <Group grow align="start">
        <TextInput
          label={t({ en: 'From', zh: '起始值' })}
          value={min}
          onChange={(event) => setMin(event.currentTarget.value)}
        />
        <TextInput
          label={t({ en: 'To', zh: '终止值' })}
          value={max}
          onChange={(event) => setMax(event.currentTarget.value)}
        />
        <TextInput
          label={t({ en: 'Points', zh: '采样点数' })}
          value={count}
          onChange={(event) => setCount(event.currentTarget.value)}
        />
      </Group>
      <Group gap="xs" wrap="wrap">
        <Button
          type="button"
          size="sm"
          color="primary"
          disabled={busy}
          onClick={() => {
            if (!min.trim() || !max.trim() || !count.trim()) {
              setError(
                t({
                  en: 'Enter both endpoints and the point count.',
                  zh: '请输入起止值和采样点数。',
                }),
              );
              return;
            }
            run({
              ...input,
              config: {
                parameter: parameter.id,
                view: metric.view,
                metric: metric.metric,
                min: Number(min),
                max: Number(max),
                count: Number(count),
              },
            });
          }}
        >
          {t({
            en: `Scan at ${formatValue(input.time, 6)} s`,
            zh: `在 ${formatValue(input.time, 6)} 秒扫描`,
          })}
        </Button>
        {initial && !result && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            color="secondary"
            disabled={busy}
            onClick={() => run(initial)}
          >
            {t({ en: 'Repeat saved scan', zh: '复现已保存的扫描' })}
          </Button>
        )}
        {busy && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            color="secondary"
            onClick={() => {
              workerRef.current?.terminate();
              workerRef.current = null;
              setBusy(false);
            }}
          >
            {t({ en: 'Cancel scan', zh: '取消扫描' })}
          </Button>
        )}
      </Group>
      {busy && (
        <FigureStatus>{t({ en: 'Running parameter scan…', zh: '正在进行参数扫描…' })}</FigureStatus>
      )}
      {error && (
        <Text role="alert" size="sm">
          {error}
        </Text>
      )}
      {result && measured && scanned && (
        <>
          <Text size="sm" fw={500}>
            {metricName(measured)} · {formatValue(result.request.time, 6)} s
          </Text>
          {finite.length > 0 &&
            Number.isFinite(bottom - padding) &&
            Number.isFinite(top + padding) && (
              <SimulationView
                view={{
                  kind: 'plot',
                  x: [result.request.config.min, result.request.config.max],
                  y: [bottom - padding, top + padding],
                  xLabel: [scanned.label || scanned.id, scanned.unit].filter(Boolean).join(' '),
                  yLabel: [metricName(measured), measured.unit].filter(Boolean).join(' '),
                  curves: [
                    {
                      interpolation: 'points',
                      points: result.points.map(({ x, value }) => [x, value]),
                    },
                  ],
                  markers: [],
                }}
              />
            )}
          <Table.ScrollContainer minWidth={260}>
            <Table>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>
                    {[scanned.label || scanned.id, scanned.unit].filter(Boolean).join(' ')}
                  </Table.Th>
                  <Table.Th>{t({ en: 'Time (s)', zh: '时间（秒）' })}</Table.Th>
                  <Table.Th>
                    {[metricName(measured), measured.unit].filter(Boolean).join(' ')}
                  </Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {result.points.map(({ x, time, value, note }) => (
                  <Table.Tr key={x}>
                    <Table.Td>{formatValue(x, 8)}</Table.Td>
                    <Table.Td>{formatValue(time, 6)}</Table.Td>
                    <Table.Td>
                      {value === null ? '—' : formatValue(value, 8)}
                      {note && (
                        <Text size="xs" c="dimmed">
                          {note}
                        </Text>
                      )}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          <Group>
            <Button
              type="button"
              size="sm"
              variant="outline"
              color="secondary"
              onClick={() =>
                downloadCsvRows(`${title}-scan`, [
                  [
                    'parameter',
                    'value',
                    'parameter_unit',
                    'requested_time_s',
                    'actual_time_s',
                    'metric',
                    'result',
                    'metric_unit',
                    'note',
                    'settings',
                  ],
                  ...result.points.map(({ x, time, value, note }) => [
                    scanned.id,
                    String(x),
                    scanned.unit ?? '',
                    String(result.request.time),
                    String(time),
                    metricName(measured),
                    String(value ?? ''),
                    measured.unit ?? '',
                    note ?? '',
                    JSON.stringify(result.request),
                  ]),
                ])
              }
            >
              {t({ en: 'Export scan CSV', zh: '导出扫描 CSV' })}
            </Button>
          </Group>
        </>
      )}
    </Stack>
  );
}
