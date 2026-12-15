import { Button, Group, Text } from '@mantine/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SurfaceSample } from '@socrates/core/demonstrationFields/geometry/types';
import { fieldHeight, FIELD_WIDTH } from '@socrates/core/demonstrationFields/fieldCommon';
import {
  createProjection,
  projectIsoFaces,
  projectSurfaceFaces,
  spaceArrow,
  spaceCurvePath,
  surfacePath,
} from '@socrates/core/demonstrationFields/geometry/projection';
import { paintField } from './fieldCanvas';
import { useLanguage } from '../../../../lib/language';
import styles from '../../chat.module.css';
import type { SampledView } from './protocol';

const initialCamera = { angle: 0.8, elevation: 0.55 };

function SpatialField({
  sample,
  label,
  shaded,
}: {
  sample: SurfaceSample;
  label: string;
  shaded: boolean;
}) {
  const t = useLanguage();
  const [camera, setCamera] = useState(initialCamera);
  const drag = useRef<{ x: number; y: number; pointer: number } | null>(null);
  const move = (angle: number, elevation: number) =>
    setCamera((previous) => ({
      angle: (previous.angle + angle) % (Math.PI * 2),
      elevation: Math.max(-1.4, Math.min(1.4, previous.elevation + elevation)),
    }));
  const frame = useMemo(() => {
    const { angle, elevation } = camera;
    const project = createProjection(angle, elevation);
    const faces = sample.triangles
      ? projectIsoFaces(sample, angle, elevation)
      : projectSurfaceFaces(sample, shaded ? 'shaded' : 'wireframe', angle, elevation);
    const wire = faces.length
      ? ''
      : Array.from(
          { length: sample.size },
          (_, index) =>
            surfacePath(sample, project, true, index) + surfacePath(sample, project, false, index),
        ).join('');
    return {
      faces,
      wire,
      curve: spaceCurvePath(sample, project),
      arrows: sample.arrows3d?.map(({ from, to }) => spaceArrow(project, from, to)).join(''),
    };
  }, [camera, sample, shaded]);
  const rotate = t({ en: 'Use the arrow keys or drag to rotate', zh: '使用方向键或拖动旋转' });
  return (
    <>
      <svg
        className={styles.simulationSpatial}
        viewBox="0 0 520 270"
        tabIndex={0}
        role="img"
        aria-label={label}
        aria-description={rotate}
        onKeyDown={(event) => {
          const delta = (
            {
              ArrowLeft: [-0.15, 0],
              ArrowRight: [0.15, 0],
              ArrowUp: [0, 0.15],
              ArrowDown: [0, -0.15],
            } as Record<string, number[]>
          )[event.key];
          if (!delta) return;
          event.preventDefault();
          move(delta[0], delta[1]);
        }}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY, pointer: event.pointerId };
        }}
        onPointerMove={(event) => {
          const from = drag.current;
          if (from?.pointer !== event.pointerId) return;
          move((event.clientX - from.x) * 0.012, (event.clientY - from.y) * 0.012);
          drag.current = { x: event.clientX, y: event.clientY, pointer: event.pointerId };
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      >
        {frame.faces.map((face) => (
          <polygon key={face.key} points={face.points} fill={face.fill} fillOpacity={0.88} />
        ))}
        <path
          d={frame.wire || undefined}
          stroke="var(--mantine-color-blue-5)"
          strokeWidth={1}
          fill="none"
        />
        <path
          d={frame.curve || undefined}
          stroke="var(--mantine-color-blue-5)"
          strokeWidth={2}
          fill="none"
        />
        <path
          d={frame.arrows || undefined}
          stroke="var(--mantine-color-teal-6)"
          strokeWidth={1.4}
          fill="none"
        />
      </svg>
      <Group justify="space-between">
        {sample.isoLevel != null && (
          <Text size="xs" c="dimmed">
            {t({ en: 'Isovalue', zh: '等值' })} {Number(sample.isoLevel.toPrecision(4))}
          </Text>
        )}
        <Button
          size="compact-xs"
          variant="subtle"
          disabled={camera === initialCamera}
          onClick={() => setCamera(initialCamera)}
        >
          {t({ en: 'Reset view', zh: '重置视角' })}
        </Button>
      </Group>
    </>
  );
}

export default function SimulationField({
  view,
}: {
  view: Extract<SampledView, { kind: 'field' }>;
}) {
  const t = useLanguage();
  const { sample, height, unit } = view;
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (context && sample.pixels.byteLength) paintField(context, { height }, sample);
  }, [height, sample]);
  const label =
    view.label ||
    t({
      en: sample.surface ? 'Spatial field' : 'Field map',
      zh: sample.surface ? '空间场' : '场分布',
    });
  return (
    <figure className={styles.simulationField}>
      {view.label && (
        <Text component="figcaption" size="xs" fw={500}>
          {view.label}
        </Text>
      )}
      {sample.surface ? (
        <SpatialField sample={sample.surface} label={label} shaded={view.style === 'shaded'} />
      ) : (
        <canvas
          className={styles.simulationFieldCanvas}
          ref={canvas}
          width={FIELD_WIDTH}
          height={fieldHeight({ height })}
          role="img"
          aria-label={label}
        />
      )}
      {sample.slice && (
        <Text size="xs" c="dimmed">
          {t({ en: 'Slice plane', zh: '切片平面' })} {sample.slice.axis} ={' '}
          {Number(sample.slice.position.toPrecision(5))}
        </Text>
      )}
      {sample.colorRange && (
        <Text size="xs" c="dimmed">
          {t({ en: 'Color range', zh: '色标范围' })}{' '}
          {sample.colorRange.map((value) => Number(value.toPrecision(4))).join(' – ')} {unit}
        </Text>
      )}
      {sample.markers?.map(({ x, y, label: mark }, index) => (
        <Text key={index} size="xs" c="dimmed">
          {mark || t({ en: 'Marker', zh: '标记' })} ({Number(x.toPrecision(5))},{' '}
          {Number(y.toPrecision(5))})
        </Text>
      ))}
    </figure>
  );
}
