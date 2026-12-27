import { Button } from '@heroui/react/button';
import { Toolbar } from '@heroui/react/toolbar';
import { Typography } from '@heroui/react/typography';
import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { useLanguage } from '../../lib/language';
import { SegmentedControl } from '../../ui/ChoiceControls';
import { Textarea } from '../../ui/Fields';
import { IconButton } from '../../ui/IconButton';
import { ChevronLeftIcon, PencilIcon, TrashIcon, UndoIcon } from '../../ui/icons';
import { Spinner } from '../../ui/Spinner';
import styles from './previewAnnotation.module.css';

export type AnnotationSource = {
  label: string;
} & (
  | { image: string; canvas?: never; browser?: boolean }
  | { image?: never; canvas: HTMLCanvasElement; browser?: never }
);

type Point = { x: number; y: number };
type Mode = 'point' | 'draw';
type Stroke = { mode: Mode; points: Point[] };

const middle = { x: 0.5, y: 0.5 };
const limit = 30;
const clamp = (value: number) => Math.max(0, Math.min(1, value));

function paint(canvas: HTMLCanvasElement, image: CanvasImageSource, marks: readonly Stroke[]) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);

  const ink = Math.max(2, Math.min(width, height) / 175);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const { points } of marks) {
    const first = points[0]!;
    ctx.beginPath();
    if (points.length === 1) {
      ctx.arc(first.x * width, first.y * height, ink * 2.5, 0, Math.PI * 2);
    } else {
      ctx.moveTo(first.x * width, first.y * height);
      for (const point of points.slice(1)) ctx.lineTo(point.x * width, point.y * height);
    }
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = ink * 2.2;
    ctx.stroke();
    ctx.strokeStyle = '#135fe5';
    ctx.lineWidth = ink;
    ctx.stroke();
  }
}

async function jpeg(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.9),
  );
  if (!blob) throw new Error('Could not encode preview');
  return new File([blob], 'workspace-annotation.jpg', { type: blob.type });
}

export function PreviewAnnotation({
  source,
  privateMode,
  close,
  add,
}: {
  source: AnnotationSource;
  privateMode: boolean;
  close: () => void;
  add: (text: string, image?: File) => Promise<void>;
}) {
  const t = useLanguage();
  const help = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; stroke: Stroke } | null>(null);
  const busy = useRef(false);
  const [bitmap, setBitmap] = useState<{
    element: CanvasImageSource;
    width: number;
    height: number;
  }>();
  const [loadError, setLoadError] = useState(false);
  const [mode, setMode] = useState<Mode>('point');
  const [marks, setMarks] = useState<Stroke[]>([]);
  const [draft, setDraft] = useState<Stroke>();
  const [cursor, setCursor] = useState<Point>();
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    function ready(element: CanvasImageSource, width: number, height: number) {
      const scale = Math.min(1, 1600 / Math.max(width, height));
      setBitmap({
        element,
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
      });
    }
    if (source.canvas) {
      ready(source.canvas, source.canvas.width, source.canvas.height);
      return;
    }
    const image = new Image();
    image.onload = () => ready(image, image.naturalWidth, image.naturalHeight);
    image.onerror = () => setLoadError(true);
    image.src = source.image;
    return () => {
      image.onload = null;
      image.onerror = null;
    };
  }, [source]);

  useEffect(() => {
    if (bitmap && canvas.current)
      paint(canvas.current, bitmap.element, draft ? [...marks, draft] : marks);
  }, [bitmap, marks, draft]);

  function location(event: PointerEvent<HTMLCanvasElement>): Point {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      x: clamp((event.clientX - box.left) / box.width),
      y: clamp((event.clientY - box.top) / box.height),
    };
  }

  function finish(event: PointerEvent<HTMLCanvasElement>, cancelled = false) {
    if (drag.current?.id !== event.pointerId) return;
    const { stroke } = drag.current;
    drag.current = null;
    setDraft(undefined);
    if (cancelled) return;
    if (stroke.mode === 'draw') {
      const point = location(event);
      const last = stroke.points.at(-1)!;
      if (point.x !== last.x || point.y !== last.y) stroke.points.push(point);
    }
    setMarks((list) => [...list, stroke]);
  }

  async function submit() {
    if (!bitmap || marks.length === 0 || busy.current) return;
    busy.current = true;
    setPending(true);
    setError(false);
    try {
      const text = [
        t({ en: 'Workspace reference', zh: '工作区引用' }) + ' · ' + source.label,
        privateMode
          ? marks
              .map(({ points }, index) => {
                const { x, y } = points[0]!;
                return `#${index + 1} (${Math.round(x * 100)}%, ${Math.round(y * 100)}%)`;
              })
              .join(' · ')
          : undefined,
        note.trim(),
      ]
        .filter(Boolean)
        .join('\n');
      let image: File | undefined;
      if (!privateMode) {
        const output = document.createElement('canvas');
        output.width = bitmap.width;
        output.height = bitmap.height;
        paint(output, bitmap.element, marks);
        image = await jpeg(output);
      }
      await add(text, image);
    } catch {
      setError(true);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const title = t({ en: 'Annotate preview', zh: '标注预览' });
  const surface = t({ en: 'Annotation canvas', zh: '标注画布' });
  const undo = t({ en: 'Undo mark', zh: '撤销标记' });
  const clear = t({ en: 'Clear marks', zh: '清除标记' });
  return (
    <section
      className={styles.editor}
      data-browser={source.browser || undefined}
      aria-label={title}
      onKeyDown={(event) => {
        if (
          event.key !== 'Escape' ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          busy.current
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
    >
      <header className={styles.header}>
        <IconButton
          compact
          autoFocus
          label={t({ en: 'Cancel annotation', zh: '取消标注' })}
          isDisabled={pending}
          onPress={close}
        >
          <ChevronLeftIcon size={18} />
        </IconButton>
        <h2>{title}</h2>
        <span className={styles.source} title={source.label}>
          {source.label}
        </span>
      </header>
      <Toolbar
        className={styles.toolbar}
        aria-label={t({ en: 'Annotation controls', zh: '标注控制栏' })}
      >
        <SegmentedControl
          value={mode}
          className={styles.tools}
          onChange={setMode}
          size="sm"
          disabled={!bitmap || pending}
          aria-label={t({ en: 'Annotation tool', zh: '标注工具' })}
        >
          <SegmentedControl.Option value="point" variant="ghost">
            {t({ en: 'Point', zh: '点选' })}
          </SegmentedControl.Option>
          <SegmentedControl.Option value="draw" variant="ghost">
            <PencilIcon size={15} aria-hidden />
            {t({ en: 'Draw', zh: '圈画' })}
          </SegmentedControl.Option>
        </SegmentedControl>
        <IconButton
          label={undo}
          tooltip={undo}
          compact
          isDisabled={!marks.length || !!draft || pending}
          onPress={() => setMarks((list) => list.slice(0, -1))}
        >
          <UndoIcon size={17} />
        </IconButton>
        <IconButton
          label={clear}
          tooltip={clear}
          compact
          isDisabled={!marks.length || !!draft || pending}
          onPress={() => setMarks([])}
        >
          <TrashIcon size={17} />
        </IconButton>
      </Toolbar>
      <div className={styles.stageViewport}>
        {bitmap ? (
          <div
            className={styles.stage}
            style={{ width: `min(100%, ${(bitmap.width / bitmap.height) * 100}cqh)` }}
          >
            <canvas
              ref={canvas}
              width={bitmap.width}
              height={bitmap.height}
              className={styles.canvas}
              aria-label={surface}
              aria-describedby={help}
              tabIndex={0}
              onPointerDown={(event) => {
                if (busy.current || drag.current || marks.length >= limit || event.button !== 0)
                  return;
                event.currentTarget.focus({ preventScroll: true });
                setCursor(undefined);
                event.currentTarget.setPointerCapture(event.pointerId);
                const stroke = { mode, points: [location(event)] };
                drag.current = { id: event.pointerId, stroke };
                setDraft(stroke);
              }}
              onPointerMove={(event) => {
                const active = drag.current;
                if (!active || active.id !== event.pointerId || active.stroke.mode !== 'draw')
                  return;
                const point = location(event);
                const points = active.stroke.points;
                const last = points.at(-1)!;
                if (points.length >= 600 || Math.hypot(point.x - last.x, point.y - last.y) < 0.002)
                  return;
                active.stroke = { mode: 'draw', points: [...points, point] };
                setDraft(active.stroke);
              }}
              onPointerUp={(event) => finish(event)}
              onPointerCancel={(event) => finish(event, true)}
              onLostPointerCapture={(event) => finish(event, true)}
              onBlur={() => setCursor(undefined)}
              onKeyDown={(event) => {
                if (event.ctrlKey || event.metaKey || event.altKey || busy.current || drag.current)
                  return;
                const point = cursor ?? middle;
                const step = event.shiftKey ? 0.1 : 0.02;
                switch (event.key) {
                  case 'ArrowLeft':
                    setCursor({ ...point, x: clamp(point.x - step) });
                    break;
                  case 'ArrowRight':
                    setCursor({ ...point, x: clamp(point.x + step) });
                    break;
                  case 'ArrowUp':
                    setCursor({ ...point, y: clamp(point.y - step) });
                    break;
                  case 'ArrowDown':
                    setCursor({ ...point, y: clamp(point.y + step) });
                    break;
                  case 'Enter':
                    if (marks.length < limit)
                      setMarks((list) => [...list, { mode: 'point', points: [point] }]);
                    break;
                  default:
                    return;
                }
                event.preventDefault();
              }}
            />
            {cursor && (
              <span
                className={styles.cursor}
                style={{ left: cursor.x * 100 + '%', top: cursor.y * 100 + '%' }}
                aria-hidden
              />
            )}
          </div>
        ) : loadError ? (
          <Typography.Paragraph role="alert">
            {t({ en: 'Could not load this snapshot.', zh: '无法加载此快照。' })}
          </Typography.Paragraph>
        ) : (
          <Spinner label={t({ en: 'Loading snapshot', zh: '正在加载快照' })} />
        )}
      </div>
      <Typography.Paragraph id={help} className="sr-only" role="status">
        {marks.length >= limit
          ? t({
              en: 'Mark limit reached. Undo or clear to add more.',
              zh: '标记已达上限，撤销或清除后可继续。',
            })
          : t({
              en: 'Click to point or drag to draw. With a keyboard, use arrows and Enter to place a point.',
              zh: '单击点选，或拖动圈画。键盘可用方向键移动，按回车标记。',
            })}
      </Typography.Paragraph>
      <form
        className={styles.note}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Textarea
          label={t({ en: 'Note (optional)', zh: '备注（可选）' })}
          value={note}
          maxLength={1000}
          rows={2}
          variant="secondary"
          disabled={pending}
          onChange={(event) => setNote(event.currentTarget.value)}
        />
        {error && (
          <Typography.Paragraph size="sm" role="alert">
            {t({ en: 'Could not add the annotation. Try again.', zh: '无法添加标注，请重试。' })}
          </Typography.Paragraph>
        )}
        <div className={styles.footer}>
          <Button
            type="submit"
            size="sm"
            isDisabled={!bitmap || !marks.length || !!draft}
            isPending={pending}
          >
            {t({ en: 'Add to draft', zh: '加入草稿' })}
          </Button>
        </div>
      </form>
    </section>
  );
}
