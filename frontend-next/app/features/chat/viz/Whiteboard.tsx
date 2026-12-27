import { Button as HeroButton } from '@heroui/react/button';

import { Button } from '../../../ui/Button';
import { Textarea } from '../../../ui/Fields';
import { useId, useRef, useState } from 'react';
import { useLanguage } from '../../../lib/language';
import figureStyles from '../figureContent.module.css';
import type { VizSpec } from './spec';

type Point = { x: number; y: number };
type Note = Point & { id: string; text: string; color: number };
type Stroke = { points: Point[]; id: number };
const BOARD_WIDTH = 640;
const BOARD_HEIGHT = 420;
const MAX_NOTES = 200;
/* Index into the scheme-aware note roles declared in app/theme.css. */
const colors = [1, 2, 3, 4];
const arrows = {
  ArrowUp: [0, -0.02],
  ArrowDown: [0, 0.02],
  ArrowLeft: [-0.02, 0],
  ArrowRight: [0.02, 0],
};
const clamp = (number: number, max = 1) => Math.max(0, Math.min(max, number));

function boardItems(spec: VizSpec) {
  return (spec.payload.nodes?.length ? spec.payload.nodes : (spec.payload.items ?? [])).slice(
    0,
    MAX_NOTES,
  );
}

function seedNotes(spec: VizSpec, height: number): Note[] {
  return boardItems(spec).map((item, index) => ({
    id: 'seed-' + index,
    text: [item.label, item.detail].filter(Boolean).join('\n'),
    x: 0.035 + (index % 3) * 0.325,
    y: (20 + Math.floor(index / 3) * 120) / height,
    color: index % colors.length,
  }));
}

export default function Whiteboard({ spec }: { spec: VizSpec }) {
  const signature = JSON.stringify(boardItems(spec));
  return <Board key={signature} spec={spec} />;
}

function Board({ spec }: { spec: VizSpec }) {
  const t = useLanguage();
  const name = spec.title || t({ en: 'Whiteboard', zh: '白板' });
  const prefix = useId();
  const sequence = useRef(0);
  const board = useRef<HTMLDivElement>(null);
  const height = Math.max(BOARD_HEIGHT, Math.ceil(boardItems(spec).length / 3) * 120 + 32);
  const [notes, setNotes] = useState(() => seedNotes(spec, height));
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [draft, setDraft] = useState<Point[]>([]);
  const [draw, setDraw] = useState(false);
  const drag = useRef<{ id: string; pointer: number; offset: Point } | null>(null);
  const painting = useRef<number | null>(null);

  const cursor = (x: number, y: number) => {
    const rect = board.current?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return null;
    return { x: clamp((x - rect.left) / rect.width), y: clamp((y - rect.top) / rect.height) };
  };
  const shiftNote = (id: string, point: Point) =>
    setNotes((previous) =>
      previous.map((note) =>
        note.id === id
          ? {
              ...note,
              x: clamp(point.x, 0.72),
              y: clamp(point.y, 1 - 98 / height),
            }
          : note,
      ),
    );
  const path = (points: Point[]) =>
    points
      .map(
        (point, index) =>
          (index ? 'L' : 'M') +
          (point.x * BOARD_WIDTH).toFixed(1) +
          ',' +
          (point.y * height).toFixed(1),
      )
      .join(' ');

  return (
    <section aria-label={name}>
      <div
        className={['flex items-center flex-wrap', figureStyles.whiteboardToolbar]
          .filter(Boolean)
          .join(' ')}
        style={{ gap: 6 }}
      >
        <HeroButton
          variant="secondary"
          size="sm"
          isDisabled={notes.length >= MAX_NOTES}
          onPress={() => {
            const id = prefix + '-' + ++sequence.current;
            setNotes((previous) => [
              ...previous,
              { id, x: 0.07, y: 0.12, text: '', color: previous.length % colors.length },
            ]);
          }}
        >
          {t({ en: 'Add note', zh: '添加便签' })}
        </HeroButton>
        <Button
          size="compact-sm"
          variant={draw ? 'filled' : 'light'}
          aria-pressed={draw}
          onClick={() => setDraw((previous) => !previous)}
        >
          {t({ en: 'Draw', zh: '画笔' })}
        </Button>
        <HeroButton
          variant="ghost"
          size="sm"
          isDisabled={!strokes.length}
          onPress={() => setStrokes((previous) => previous.slice(0, -1))}
        >
          {t({ en: 'Undo stroke', zh: '撤销笔画' })}
        </HeroButton>
      </div>
      <div className={figureStyles.whiteboardViewport}>
        <div
          ref={board}
          className={figureStyles.whiteboardCanvas}
          data-drawing={draw || undefined}
          style={{ minHeight: height }}
          onPointerDown={(event) => {
            if (
              !draw ||
              !event.isPrimary ||
              event.button !== 0 ||
              event.target !== event.currentTarget ||
              strokes.length >= 100
            )
              return;
            const point = cursor(event.clientX, event.clientY);
            if (!point) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            painting.current = event.pointerId;
            setDraft([point]);
          }}
          onPointerMove={(event) => {
            const point = cursor(event.clientX, event.clientY);
            if (!point) return;
            const active = drag.current;
            if (active?.pointer === event.pointerId) {
              shiftNote(active.id, { x: point.x - active.offset.x, y: point.y - active.offset.y });
            } else if (painting.current === event.pointerId) {
              setDraft((previous) => (previous.length >= 600 ? previous : [...previous, point]));
            }
          }}
          onPointerUp={(event) => {
            if (painting.current === event.pointerId && draft.length > 1) {
              const id = ++sequence.current;
              setStrokes((previous) => [...previous, { points: draft, id }]);
            }
          }}
          onLostPointerCapture={() => {
            drag.current = null;
            painting.current = null;
            setDraft([]);
          }}
        >
          <svg
            className={figureStyles.whiteboardInk}
            aria-hidden
            viewBox={'0 0 ' + BOARD_WIDTH + ' ' + height}
            preserveAspectRatio="none"
          >
            {strokes.map((stroke) => (
              <path key={stroke.id} d={path(stroke.points)} />
            ))}
            {draft.length > 1 && <path d={path(draft)} />}
          </svg>
          {notes.map((note, index) => {
            const label = t({ en: 'Note', zh: '便签' }) + ' ' + (index + 1);
            return (
              <div
                className={figureStyles.whiteboardSticky}
                key={note.id}
                style={{
                  left: note.x * 100 + '%',
                  top: note.y * 100 + '%',
                  background: `var(--sc-note-${colors[note.color]})`,
                }}
              >
                <div
                  className="flex items-center"
                  style={{ gap: 2, justifyContent: 'space-between', flexWrap: 'nowrap' }}
                >
                  <HeroButton
                    variant="ghost"
                    className={figureStyles.whiteboardHandle}
                    aria-label={t({ en: 'Move', zh: '移动' }) + ' ' + label}
                    onPointerDown={(event) => {
                      if (!event.isPrimary || event.button !== 0) return;
                      const point = cursor(event.clientX, event.clientY);
                      if (!point) return;
                      event.currentTarget.setPointerCapture(event.pointerId);
                      drag.current = {
                        id: note.id,
                        pointer: event.pointerId,
                        offset: { x: point.x - note.x, y: point.y - note.y },
                      };
                    }}
                    onKeyDown={(event) => {
                      const move = arrows[event.key as keyof typeof arrows];
                      if (!move) return;
                      event.preventDefault();
                      shiftNote(note.id, { x: note.x + move[0], y: note.y + move[1] });
                    }}
                  >
                    {label}
                  </HeroButton>
                  <HeroButton
                    variant="ghost"
                    size="sm"
                    aria-label={t({ en: 'Remove', zh: '移除' }) + ' ' + label}
                    onPress={() =>
                      setNotes((previous) => previous.filter((item) => item.id !== note.id))
                    }
                  >
                    ×
                  </HeroButton>
                </div>
                <Textarea
                  variant="unstyled"
                  rows={2}
                  maxLength={600}
                  aria-label={label}
                  value={note.text}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setNotes((previous) =>
                      previous.map((item) =>
                        item.id === note.id ? { ...item, text: value } : item,
                      ),
                    );
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
