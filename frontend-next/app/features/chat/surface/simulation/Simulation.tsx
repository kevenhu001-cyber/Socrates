import { Button, Group, SimpleGrid, Stack, Text } from '@mantine/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DemonstrationParameter } from '@socrates/core/demonstration';
import { useLanguage } from '../../../../lib/language';
import { FigureCard, FigureStatus } from '../../viz/FigureCard';
import SurfaceSlider from '../SurfaceSlider';
import { SimulationView } from './SimulationViews';
import type {
  RawSource,
  SampledView,
  SimulationFrame,
  SimulationReply,
  SimulationRequest,
} from './protocol';

/* A physics/demonstration surface node becomes one self-contained simulation
   card: the shared compiler runs in a dedicated worker, parameter changes and
   time scrubbing are local state (they work identically in read-only shares),
   and every view arrives pre-sampled so the main thread only lays it out. */

interface Input {
  values: Record<string, number>;
  time: number;
}

interface Client {
  worker: Worker;
  inFlight: boolean;
  sequence: number;
  sent?: Input;
}

function pump(client: Client, next: Input) {
  if (client.inFlight || (client.sent?.values === next.values && client.sent.time === next.time))
    return;
  client.sent = next;
  client.inFlight = true;
  client.worker.postMessage({
    type: 'frame',
    id: ++client.sequence,
    values: next.values,
    time: next.time,
  } satisfies SimulationRequest);
}

function formatValue(value: number, digits = 4): string {
  return Number.isFinite(value) ? String(Number(value.toFixed(digits))) : String(value);
}

function SimulationCard({ sourceText, title }: { sourceText: string; title?: string }) {
  const t = useLanguage();
  const source = useMemo<RawSource>(() => {
    try {
      return JSON.parse(sourceText) as RawSource;
    } catch {
      return { kind: 'demonstration', program: null };
    }
  }, [sourceText]);
  const [ready, setReady] = useState<{
    parameters: DemonstrationParameter[];
    title?: string;
    caption?: string;
    controlsIndex: number;
  } | null>(null);
  const [frame, setFrame] = useState<SimulationFrame | null>(null);
  const [values, setValues] = useState<Record<string, number>>({});
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const [appliedValues, setAppliedValues] = useState<Record<string, number> | null>(null);
  const defaults = useRef<Record<string, number>>({});
  const connection = useRef<Client | null>(null);
  const latest = useRef<Input>({ values: {}, time: 0 });
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./simulation.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      setError(
        tRef.current({
          en: 'The simulation worker could not start.',
          zh: '无法启动模拟工作线程。',
        }),
      );
      return;
    }
    const client: Client = { worker, inFlight: false, sequence: 0 };
    connection.current = client;
    let disposed = false;
    const fallback = () =>
      tRef.current({ en: 'No simulation data was returned.', zh: '未返回模拟数据。' });
    worker.onmessage = (event: MessageEvent<SimulationReply>) => {
      if (disposed) return;
      const reply = event.data;
      if (reply.type === 'ready') {
        const initial = Object.fromEntries(reply.parameters.map((p) => [p.id, p.value]));
        defaults.current = initial;
        setReady({
          parameters: reply.parameters,
          title: reply.title,
          caption: reply.caption,
          controlsIndex: reply.controlsIndex,
        });
        setValues({ ...initial });
        setError('');
        return;
      }
      client.inFlight = false;
      const current = latest.current;
      const sent = client.sent;
      const matches =
        sent !== undefined && sent.values === current.values && sent.time === current.time;
      if (reply.type === 'error') {
        /* An init failure has no id and always lands; a frame error only
           surfaces while its request is still the newest one. */
        if (reply.id === undefined || matches) {
          setError(reply.detail || fallback());
          setPlaying(false);
        }
        if (reply.id !== undefined) pump(client, current);
        return;
      }
      if (sent && matches) {
        setFrame(reply.frame);
        setAppliedValues(sent.values);
        setError('');
      }
      pump(client, current);
    };
    worker.onerror = (event) => {
      if (disposed) return;
      setError(
        event.message ||
          tRef.current({
            en: 'The simulation worker could not run.',
            zh: '模拟工作线程无法运行。',
          }),
      );
      setPlaying(false);
      connection.current = null;
      worker.terminate();
    };
    try {
      worker.postMessage({ type: 'init', source } satisfies SimulationRequest);
    } catch {
      setError(
        tRef.current({
          en: 'The simulation worker could not start.',
          zh: '无法启动模拟工作线程。',
        }),
      );
    }
    return () => {
      disposed = true;
      connection.current = null;
      worker.terminate();
    };
  }, [source]);

  useEffect(() => {
    latest.current = { values, time };
    const client = connection.current;
    if (ready && client) pump(client, latest.current);
  }, [ready, values, time]);

  const duration = frame?.duration ?? 0;
  useEffect(() => {
    if (!playing || !(duration > 0)) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      // Do not advance the clock past a frame the worker has not painted yet.
      const client = connection.current;
      if (
        !client?.sent ||
        client.inFlight ||
        client.sent.values !== latest.current.values ||
        client.sent.time !== latest.current.time
      )
        return;
      setTime((current) => Number(Math.min(duration, current + 0.1).toFixed(6)));
    }, 100);
    return () => window.clearInterval(timer);
  }, [playing, duration]);

  useEffect(() => {
    if (playing && duration > 0 && time >= duration) setPlaying(false);
  }, [playing, duration, time]);

  const parameters = ready?.parameters ?? [];
  const presets = frame?.presets ?? [];
  const warnings = frame?.warnings ?? [];
  const hasControlsView = Boolean(frame?.views.some((view) => view.kind === 'controls'));
  /* Authored controls placement is known as soon as the worker is ready, so
     parameters only appear early when no controls view will claim their spot
     (or when the first frame failed and they are the recovery path). */
  const controlsIndex = ready?.controlsIndex ?? -1;
  /* Presets evaluate against the runtime that produced the latest frame; while
     a parameter edit is still in flight the values on screen are newer. */
  const controlsStale = appliedValues !== values;

  const parameterBlock = () => {
    if (!parameters.length) return null;
    return (
      <Stack key="parameters" gap={10}>
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing={10}>
          {parameters.map((parameter) => {
            const span = parameter.max - parameter.min;
            if (!Number.isFinite(span) || span <= 0) {
              return (
                <Text key={parameter.id} size="xs" c="dimmed">
                  {parameter.label || parameter.id}:{' '}
                  {t({ en: 'This parameter cannot be adjusted.', zh: '此参数无法调节。' })}
                </Text>
              );
            }
            const step = Math.max(span / 1e6, Math.min(span, parameter.step ?? span / 100));
            const value = values[parameter.id] ?? parameter.value;
            return (
              <SurfaceSlider
                key={parameter.id}
                label={parameter.label || parameter.id}
                readout={`${formatValue(value)}${parameter.unit ? ` ${parameter.unit}` : ''}`}
                min={parameter.min}
                max={parameter.max}
                step={step}
                value={value}
                onChange={(next) =>
                  setValues((previous) => ({ ...previous, [parameter.id]: next }))
                }
              />
            );
          })}
        </SimpleGrid>
        {presets.length > 0 && (
          <Group gap={6} wrap="wrap">
            {presets.map((preset, index) => (
              <Button
                key={index}
                size="compact-sm"
                variant="default"
                disabled={!preset.values || controlsStale}
                title={
                  !preset.values
                    ? t({ en: 'This preset cannot be applied.', zh: '此预设无法应用。' })
                    : undefined
                }
                onClick={() => {
                  if (!preset.values) return;
                  setPlaying(false);
                  setTime(0);
                  setValues((previous) => ({ ...previous, ...preset.values }));
                }}
              >
                {preset.label || t({ en: `Preset ${index + 1}`, zh: `预设 ${index + 1}` })}
              </Button>
            ))}
          </Group>
        )}
      </Stack>
    );
  };

  const viewNodes = (views: SampledView[]) =>
    views.map((view, index) =>
      view.kind === 'controls' ? parameterBlock() : <SimulationView key={index} view={view} />,
    );

  return (
    <FigureCard
      title={title || ready?.title || t({ en: 'Simulation', zh: '模拟' })}
      caption={ready?.caption}
    >
      <Stack gap={12}>
        {error ? (
          <Stack gap={2}>
            <Text size="sm" fw={500}>
              {t({ en: 'This simulation could not be rendered.', zh: '无法渲染此模拟。' })}
            </Text>
            <Text size="xs" c="dimmed">
              {error}
            </Text>
          </Stack>
        ) : null}
        {!ready && !error ? (
          <FigureStatus>{t({ en: 'Preparing simulation…', zh: '正在准备模拟…' })}</FigureStatus>
        ) : null}
        {ready ? (
          <>
            <Stack gap={8}>
              <Group gap={6} wrap="wrap">
                {duration > 0 && (
                  <Button
                    size="compact-sm"
                    variant="default"
                    aria-pressed={playing}
                    disabled={!frame || connection.current === null || Boolean(error)}
                    onClick={() => {
                      if (time >= duration) setTime(0);
                      setPlaying((value) => !value);
                    }}
                  >
                    {playing ? t({ en: 'Pause', zh: '暂停' }) : t({ en: 'Play', zh: '播放' })}
                  </Button>
                )}
                <Button
                  size="compact-sm"
                  variant="default"
                  disabled={!parameters.length && !(duration > 0)}
                  onClick={() => {
                    setValues({ ...defaults.current });
                    setTime(0);
                    setPlaying(false);
                  }}
                >
                  {t({ en: 'Reset', zh: '重置' })}
                </Button>
              </Group>
              {duration > 0 && (
                <SurfaceSlider
                  label={t({ en: 'Time', zh: '时间' })}
                  readout={`${time.toFixed(2)} s`}
                  min={0}
                  max={duration}
                  step={Math.min(0.1, duration)}
                  value={Math.min(time, duration)}
                  marks={[]}
                  onChange={(next) => {
                    setPlaying(false);
                    setTime(next);
                  }}
                />
              )}
            </Stack>
            {!frame ? (
              <>
                {(controlsIndex < 0 || Boolean(error)) && parameterBlock()}
                {!error && (
                  <FigureStatus>
                    {t({ en: 'Preparing simulation…', zh: '正在准备模拟…' })}
                  </FigureStatus>
                )}
              </>
            ) : (
              <>
                {!hasControlsView ? parameterBlock() : null}
                {viewNodes(frame.views)}
                {warnings.length > 0 && (
                  <Text size="xs" c="dimmed" role="note">
                    {warnings.map((warning) => warning.message).join(' ')}
                  </Text>
                )}
              </>
            )}
          </>
        ) : null}
      </Stack>
    </FigureCard>
  );
}

export default function Simulation({ source, title }: { source: RawSource; title?: string }) {
  const identity = JSON.stringify(source);
  return <SimulationCard key={identity} sourceText={identity} title={title} />;
}
