import {
  Badge,
  Button,
  Divider,
  Progress,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
} from '@mantine/core';
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLanguage } from '../../../lib/language';
import { isRecord } from './runtime';
import SurfaceSlider from './SurfaceSlider';
import { ProgramContext } from './programState';

type Input = number | boolean | string | null;
type Row = {
  id: string;
  type: string;
  label: string;
  value: Input;
  min: number;
  max: number;
  step: number;
  columns: number;
  children: Row[];
};
const groups = new Set(['panel', 'stack', 'box', 'grid']);
function tree(data: unknown): Row[] {
  if (!Array.isArray(data) || data.length > 80) throw new Error();
  const roots: Row[] = [];
  const byId = new Map<string, Row>();
  for (const raw of data) {
    if (!isRecord(raw)) throw new Error();
    const { type, id, parent, label, value, min = 0, max = 100, step = 1, columns = 2 } = raw;
    if (
      typeof id !== 'string' ||
      !id ||
      id.length > 320 ||
      byId.has(id) ||
      typeof parent !== 'string' ||
      typeof label !== 'string' ||
      label.length > 4000 ||
      typeof type !== 'string' ||
      !(
        groups.has(type) ||
        [
          'text',
          'metric',
          'divider',
          'slider',
          'checkbox',
          'button',
          'badge',
          'progress',
          'input',
        ].includes(type)
      )
    )
      throw new Error();
    if (
      typeof columns !== 'number' ||
      !Number.isInteger(columns) ||
      columns < 1 ||
      columns > 4 ||
      typeof min !== 'number' ||
      typeof max !== 'number' ||
      typeof step !== 'number' ||
      ![min, max, step].every(Number.isFinite) ||
      min < -1e9 ||
      max > 1e9 ||
      max <= min ||
      step < 1e-6 ||
      (max - min) / step > 1e6
    )
      throw new Error();
    if (
      (type === 'slider' || type === 'progress') &&
      (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    )
      throw new Error();
    if (type === 'checkbox' && typeof value !== 'boolean') throw new Error();
    if (type === 'input' && (typeof value !== 'string' || value.length > 2000)) throw new Error();
    const row: Row = {
      id,
      type,
      label,
      min,
      max,
      step,
      columns,
      children: [],
      value:
        typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number'
          ? value
          : null,
    };
    if (parent) {
      const group = byId.get(parent);
      if (!group || !groups.has(group.type)) throw new Error();
      group.children.push(row);
    } else roots.push(row);
    byId.set(id, row);
  }
  return roots;
}

function ProgramInput({
  label,
  value,
  send,
}: Readonly<{ label: string; value: string; send: (text: string) => void }>) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <TextInput
      label={label}
      maxLength={2000}
      value={draft ?? value}
      onChange={(e) => {
        setDraft(e.currentTarget.value);
        send(e.currentTarget.value);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

export default function Program({ source }: Readonly<{ source: string }>) {
  const t = useLanguage();
  const state = useContext(ProgramContext);
  const [items, setItems] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, restart] = useState(0);
  const dispatch = useRef<(id: string, value: Input) => void>(() => {});
  const originRef = useRef<object>({});
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const failedSourceRef = useRef<string | null>(null);
  const refreshRef = useRef<(origin?: object) => void>(() => {});
  const stopRef = useRef<() => void>(() => {});
  const rowsJsonRef = useRef<string | null>(null);
  useEffect(() => {
    const activeSource = sourceRef.current;
    if (!state || !activeSource || activeSource.length > 24000) {
      stopRef.current();
      failedSourceRef.current = activeSource;
      setFailed(true);
      return;
    }
    let worker: Worker;
    let timer: number;
    let stopped = false;
    let release: (() => void) | undefined;
    let scheduled = false;
    let queued = 0;
    const stop = () => {
      stopped = true;
      stopRef.current = () => {};
      state.listeners.delete(refresh);
      refreshRef.current = () => {};
      window.clearTimeout(timer);
      worker?.terminate();
      dispatch.current = () => {};
      release?.();
    };
    const fail = () => {
      failedSourceRef.current = sourceRef.current;
      stop();
      setFailed(true);
    };
    function schedule(id?: string, value?: Input) {
      if (!state || stopped) return;
      if (id && queued >= 64) return;
      queued++;
      state.enqueue(
        () =>
          new Promise<void>((done) => {
            queued--;
            if (!id) scheduled = false;
            if (stopped) {
              done();
              return;
            }
            const sentSource = sourceRef.current;
            release = done;
            timer = window.setTimeout(fail, id ? 1000 : 6000);
            worker.onmessage = ({ data }) => {
              window.clearTimeout(timer);
              try {
                if (typeof data !== 'string' || data.length > 32000) throw new Error();
                const frame: unknown = JSON.parse(data);
                if (!isRecord(frame)) throw new Error();
                const rowsJson = JSON.stringify(frame.rows) || '';
                const next = rowsJson === rowsJsonRef.current ? null : tree(frame.rows);
                state.apply(frame.changes, !!id, originRef.current);
                if (next) {
                  rowsJsonRef.current = rowsJson;
                  setItems(next);
                }
                done();
                if (!id && !stopped && sourceRef.current !== sentSource) refresh();
              } catch {
                fail();
              }
            };
            worker.postMessage({ source: sentSource, id, value, entries: state.snapshot() });
          }),
      );
    }
    function refresh(origin?: object) {
      if (origin === originRef.current) return;
      if (!scheduled) {
        scheduled = true;
        schedule();
      }
    }
    setFailed(false);
    setItems(null);
    rowsJsonRef.current = null;
    try {
      worker = new Worker(new URL('./program.worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = fail;
      dispatch.current = schedule;
      refreshRef.current = refresh;
      stopRef.current = stop;
      state.listeners.add(refresh);
      refresh();
    } catch {
      fail();
    }
    return stop;
  }, [revision, state]);
  useEffect(() => {
    if (!state) return;
    if (!source || source.length > 24000) {
      stopRef.current();
      failedSourceRef.current = source;
      setFailed(true);
      return;
    }
    if (failed) {
      if (failedSourceRef.current === source) return;
      failedSourceRef.current = null;
      setFailed(false);
      restart((n) => n + 1);
      return;
    }
    refreshRef.current();
  }, [source, state, failed]);
  if (failed)
    return (
      <Stack gap={6}>
        <Text>{t({ en: 'Interactive view stopped.', zh: '交互界面已停止。' })}</Text>
        <Button variant="light" w="fit-content" onClick={() => restart((n) => n + 1)}>
          {t({ en: 'Retry', zh: '重试' })}
        </Button>
      </Stack>
    );
  if (!items)
    return <output>{t({ en: 'Loading interactive view…', zh: '正在加载交互界面…' })}</output>;
  function render({ id, type, label, value, min, max, step, children, columns }: Row): ReactNode {
    const send = (next: Input) => dispatch.current(id, next);
    switch (type) {
      case 'button':
        return (
          <Button variant="light" w="fit-content" key={id} onClick={() => send(null)}>
            {label}
          </Button>
        );
      case 'slider':
        return (
          <SurfaceSlider
            plainText
            key={id}
            label={label}
            value={Number(value)}
            readout={String(value)}
            min={min}
            max={max}
            step={step}
            onChange={send}
          />
        );
      case 'checkbox':
        return (
          <Switch
            key={id}
            label={label}
            checked={value === true}
            onChange={(e) => send(e.currentTarget.checked)}
          />
        );
      case 'input':
        return <ProgramInput key={id} label={label} value={String(value)} send={send} />;
      case 'divider':
        return <Divider key={id} />;
      case 'badge':
        return (
          <Badge key={id} variant="light">
            {label}
          </Badge>
        );
      case 'progress':
        return (
          <Stack key={id} gap={4}>
            <Text>{label}</Text>
            <Progress aria-label={label} value={(100 * (Number(value) - min)) / (max - min)} />
          </Stack>
        );
      case 'panel':
      case 'stack':
      case 'box':
      case 'grid':
        return (
          <Stack key={id} gap={8}>
            {label && <Text fw={600}>{label}</Text>}
            {type === 'grid' ? (
              <SimpleGrid cols={{ base: 1, xs: columns }}>{children.map(render)}</SimpleGrid>
            ) : (
              children.map(render)
            )}
          </Stack>
        );
      default:
        return <Text key={id}>{label}</Text>;
    }
  }
  return <Stack gap={10}>{items.map(render)}</Stack>;
}
