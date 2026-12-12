import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Group, Slider, Stack, Text } from '@mantine/core';
import { compileDemonstrationRuntimeAsync } from '@socrates/core/demonstrationAsync';
import { demonstrationDomain, normalizeDemonstrationProgram, validateDemonstration } from '@socrates/core/demonstrationLight';
import type { DemonstrationProgram, DemonstrationRuntime, DemonstrationView } from '@socrates/core/demonstration';
import { physicsDemonstrationProgram } from '@socrates/core/physicsPrograms';
import type { IntelligentUiNode } from '@socrates/core/intelligentUi';
import { useLanguage } from '../../../lib/language';
import { RichText } from '../Markdown';
import { PendingFigure } from '../PendingFigure';
import { installVisualizationMath } from '../viz/typesetMath';
import { isRecord } from './runtime';
import { DemoScene } from './DemoScene';
import { sampleScene } from './sampleScene';
import styles from '../chat.module.css';

function renderView(view: DemonstrationView, runtime: DemonstrationRuntime, time: number): ReactNode {
  runtime.resetBudget();
  const read = (expr: string | number) => runtime.evaluate(expr, time);
  if (view.kind === 'controls') return null;
  if (view.kind === 'scene') {
    const samples = sampleScene(view, runtime, time);
    let step = samples.next();
    while (!step.done) step = samples.next();
    return <DemoScene view={view} sample={step.value} />;
  }
  if (view.kind === 'metrics') return <Group gap="xl">
    {view.values.map((entry, i) => <div key={i}>
      <Text size="sm" c="dimmed"><RichText inline text={entry.label || ''} /></Text>
      <strong>{Number(read(entry.expression).toFixed(Math.min(10, Math.max(0, entry.digits ?? 3))))} </strong>
      <RichText inline text={entry.unit || ''} />
    </div>)}
  </Group>;
  const [xmin, xmax] = demonstrationDomain(view.x, runtime, time);
  const [ymin, ymax] = demonstrationDomain(view.y, runtime, time);
  const X = (x: number) => 46 + 556 * (x - xmin) / (xmax - xmin);
  const Y = (y: number) => 256 - 232 * (y - ymin) / (ymax - ymin);
  if (view.kind === 'field') {
    if (view.presentation && view.presentation !== 'map') throw new Error('3D');
    const canvas = document.createElement('canvas');
    canvas.width = 112;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    const values = Array.from({ length: 112 * 64 }, (_, i) => runtime.evaluate(view.expression, time,
      xmin + (xmax - xmin) * (i % 112) / 111, ymax - (ymax - ymin) * Math.floor(i / 112) / 63));
    const finite = values.filter(Number.isFinite);
    const [low, high] = view.colorRange?.map(read) ?? [Math.min(...finite), Math.max(...finite)];
    const exposure = read(view.exposure ?? 1);
    const gamma = read(view.gamma ?? 1);
    values.forEach((value, i) => {
      if (!Number.isFinite(value)) return;
      const f = Math.min(1, Math.max(0, (value - low) / (high - low || 1)));
      ctx.fillStyle = view.palette === 'light'
        ? 'hsl(42 85% ' + 100 * Math.min(1, Math.pow(f * exposure, gamma)) + '%)'
        : 'hsl(' + (240 - 215 * f) + ' 75% ' + (24 + 45 * f) + '%)';
      ctx.fillRect(i % 112, Math.floor(i / 112), 1, 1);
    });
    if (view.vector) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 0.45;
      for (let j = 4; j < 64; j += 8) {
        for (let i = 4; i < 112; i += 8) {
          const x = xmin + (xmax - xmin) * i / 111;
          const y = ymax - (ymax - ymin) * j / 63;
          const dx = runtime.evaluate(view.vector[0], time, x, y) * 112 / (xmax - xmin);
          const dy = -runtime.evaluate(view.vector[1], time, x, y) * 64 / (ymax - ymin);
          if (!Number.isFinite(dx + dy) || !Math.hypot(dx, dy)) continue;
          ctx.save();
          ctx.translate(i, j);
          ctx.rotate(Math.atan2(dy, dx));
          ctx.beginPath();
          ctx.moveTo(-2, 0); ctx.lineTo(2, 0);
          ctx.moveTo(0.5, -1); ctx.lineTo(2, 0); ctx.lineTo(0.5, 1);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
    return <figure><img width="100%" alt={view.label || view.unit || ''} src={canvas.toDataURL()} />
      <figcaption>{low.toPrecision(3)} – {high.toPrecision(3)} {view.unit}</figcaption></figure>;
  }
  if (view.kind === 'plot' && (view.xScale === 'log' || view.yScale === 'log')) throw new Error('log');
  const paths = (view.kind === 'plot' ? view.curves : [view]).map((curve, index) => {
    let d = '';
    let move = true;
    for (let i = 0; i <= 300; i++) {
      let x = xmin + i * (xmax - xmin) / 300;
      let y: number;
      if ('horizontal' in curve) {
        const at = i * time / 300;
        x = runtime.evaluate(curve.horizontal, at);
        y = runtime.evaluate(curve.vertical, at);
      } else {
        const history = view.kind === 'plot' && view.history;
        y = runtime.evaluate(curve.expression, history ? x : time, x,
          view.kind === 'plot' && view.sliceY != null ? read(view.sliceY) : 0);
      }
      if (!Number.isFinite(x + y) || x < xmin || x > xmax || y < ymin || y > ymax) { move = true; continue; }
      d += (move ? 'M' : 'L') + X(x).toFixed(2) + ' ' + Y(y).toFixed(2);
      move = false;
    }
    return <path key={index} d={d} fill="none" strokeWidth={2.4}
      stroke={['#438de0', '#e38a33', '#19a38c', '#9665db'][index % 4]} />;
  });
  return <figure>
    <RichText inline text={view.label || ''} />
    <svg viewBox="0 0 640 300" role="img" aria-label={view.label}>
      {[0, 1, 2, 3, 4].map(i => <g key={i} fill="currentColor" fontSize={13}>
        <path d={'M46 ' + (24 + i * 58) + 'h556'} stroke="var(--sc-line)" />
        <text x={42} y={29 + i * 58} textAnchor="end">{Number((ymax - i * (ymax-ymin) / 4).toPrecision(3))}</text>
        <text x={46 + i * 139} y={276} textAnchor="middle">{Number((xmin + i * (xmax-xmin) / 4).toPrecision(3))}</text>
      </g>)}
      {paths}
      {view.kind === 'plot' && view.markers?.map((marker, i) =>
        <circle key={i} cx={X(read(marker.x))} cy={Y(read(marker.y))} r={5} fill="currentColor" />)}
      <text x={320} y={297} fill="currentColor" textAnchor="middle">{view.xLabel}</text>
      <text x={46} y={15} fill="currentColor">{view.yLabel}</text>
    </svg>
  </figure>;
}

export default function Simulation({ node }: { node: IntelligentUiNode }) {
  const t = useLanguage();
  const root = useRef<HTMLDivElement>(null);
  const program = useMemo(() => {
    const input = node.type === 'physics'
      ? physicsDemonstrationProgram(String(node.scene), isRecord(node.parameters) ? node.parameters : node)
      : normalizeDemonstrationProgram(node.program);
    return validateDemonstration(input).ok ? input as DemonstrationProgram : null;
  }, [node]);
  const [values, change] = useState<Record<string, number>>({});
  const [runtime, setRuntime] = useState<DemonstrationRuntime | null>(null);
  const [error, fail] = useState(false);
  const [playing, play] = useState(false);
  const [time, seek] = useState(0);
  useEffect(() => root.current ? installVisualizationMath(root.current) : undefined, [runtime]);
  useEffect(() => {
    if (!program) return;
    let cancelled = false;
    let frame = requestAnimationFrame(() => {
      void compileDemonstrationRuntimeAsync(program).then(factory => {
        const job = factory(values);
        function run() {
          if (cancelled) return;
          try {
            const start = performance.now();
            do {
              const next = job.next();
              if (next.done) { setRuntime(next.value); fail(false); return; }
            } while (performance.now() - start < 6);
            frame = requestAnimationFrame(run);
          } catch { fail(true); }
        }
        run();
      }).catch(() => { if (!cancelled) fail(true); });
    });
    return () => { cancelled = true; cancelAnimationFrame(frame); };
  }, [program, values]);
  const duration = runtime?.duration || 0;
  useEffect(() => {
    if (!playing || !duration) return;
    let last = performance.now();
    let frame = requestAnimationFrame(tick);
    function tick(now: number) {
      if (document.hidden || now - last < 1000 / 30) { frame = requestAnimationFrame(tick); return; }
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      seek(value => (value + dt) % duration);
      frame = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(frame);
  }, [playing, duration]);
  const unavailable = <Text c="dimmed" size="sm" role="status">{t({ en: 'This view could not be computed.', zh: '当前视图无法计算或暂不支持。' })}</Text>;
  if (!program) return unavailable;
  if (!runtime && !error) return <PendingFigure />;
  return <div ref={root} className={styles.simulation}>
    <RichText text={String(node.title || '')} />
    {error || !runtime ? unavailable : program.views.map((view, i) => {
      try { return <div key={i}>{renderView(view, runtime, time)}</div>; }
      catch { return <div key={i}>{unavailable}</div>; }
    })}
    <Stack gap="sm">
      {program.parameters?.map(p => <div key={p.id}>
        <Group justify="space-between"><RichText inline text={p.label || p.id} />
          <span>{values[p.id] ?? p.value} {p.unit}</span></Group>
        <Slider thumbLabel={p.label || p.id} min={p.min} max={p.max} step={p.step || (p.max - p.min) / 100}
          value={values[p.id] ?? p.value} onChange={v => change(old => ({ ...old, [p.id]: v }))} />
      </div>)}
      <Group>
        {duration > 0 && <>
          <Button size="compact-sm" variant="subtle" onClick={() => play(!playing)}>
            {playing ? t({ en: 'Pause', zh: '暂停' }) : t({ en: 'Play', zh: '播放' })}
          </Button>
          <Slider style={{ flex: 1 }} thumbLabel={t({ en: 'Time', zh: '时间' })} min={0} max={duration}
            step={duration / 1000} value={time} onChange={v => { play(false); seek(v); }} />
          <span>{time.toFixed(2)} s</span>
        </>}
        <Button variant="subtle" size="compact-sm" onClick={() => { play(false); seek(0); change({}); }}>
          {t({ en: 'Reset', zh: '重置' })}
        </Button>
      </Group>
    </Stack>
  </div>;
}
