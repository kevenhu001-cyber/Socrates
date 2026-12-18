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
import { Button } from '../react/ui/v3/button';
import { paintField } from './fieldCanvas';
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

  return (
    <>
      <svg
        className="sim-spatial"
        viewBox="0 0 520 270"
        tabIndex={0}
        role="img"
        aria-label={label}
        aria-description="使用方向键或拖动旋转"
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
        <path d={frame.wire || undefined} stroke="var(--ui-accent)" strokeWidth={1} fill="none" />
        <path d={frame.curve || undefined} stroke="var(--ui-accent)" strokeWidth={2} fill="none" />
        <path d={frame.arrows || undefined} stroke="var(--ui-success)" strokeWidth={1.4} fill="none" />
      </svg>
      <div className="sim-row sim-spread">
        {sample.isoLevel != null && (
          <span className="sim-muted sim-small">等值 {Number(sample.isoLevel.toPrecision(4))}</span>
        )}
        <Button
          size="xs"
          variant="ghost"
          disabled={camera === initialCamera}
          onClick={() => setCamera(initialCamera)}
        >
          重置视角
        </Button>
      </div>
    </>
  );
}

export default function SimulationField({
  view,
}: {
  view: Extract<SampledView, { kind: 'field' }>;
}) {
  const { sample, height, unit } = view;
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (context && sample.pixels.byteLength) paintField(context, { height }, sample);
  }, [height, sample]);
  const label = view.label || (sample.surface ? '空间场' : '场分布');
  return (
    <figure className="sim-field">
      {view.label && <figcaption className="sim-view-title">{view.label}</figcaption>}
      {sample.surface ? (
        <SpatialField sample={sample.surface} label={label} shaded={view.style === 'shaded'} />
      ) : (
        <canvas
          className="sim-field-canvas"
          ref={canvas}
          width={FIELD_WIDTH}
          height={fieldHeight({ height })}
          role="img"
          aria-label={label}
        />
      )}
      {sample.slice && (
        <div className="sim-muted sim-small">
          切片平面 {sample.slice.axis} = {Number(sample.slice.position.toPrecision(5))}
        </div>
      )}
      {sample.colorRange && (
        <div className="sim-muted sim-small">
          色标范围 {sample.colorRange.map((value) => Number(value.toPrecision(4))).join(' – ')} {unit}
        </div>
      )}
      {sample.markers?.map(({ x, y, label: mark }, index) => (
        <div key={index} className="sim-muted sim-small">
          {mark || '标记'} ({Number(x.toPrecision(5))}, {Number(y.toPrecision(5))})
        </div>
      ))}
    </figure>
  );
}
