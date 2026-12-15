import { Menu, Popover } from '@mantine/core';
import { Button as SdkButton } from '@openai/apps-sdk-ui/components/Button';
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { useLanguage } from '../../../lib/language';
import { IconButton } from '../../../ui/IconButton';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChatIcon,
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  EllipsisIcon,
  ExpandIcon,
  PencilIcon,
  SlidersIcon,
  TrashIcon,
} from '../../../ui/icons';
import type { SlideElement } from './studioTypes';
import { normalizeSlideFont, slideFonts } from './slideFonts';
import styles from './SlideCanvas.module.css';

type Frame = Pick<SlideElement, 'x' | 'y' | 'w' | 'h'>;
type Grip = 'nw' | 'n' | 'ne' | 'w' | 'e' | 'sw' | 's' | 'se';
type Props = {
  elements: readonly SlideElement[];
  readOnly?: boolean;
  selectedIds?: readonly string[];
  onSelectionChange?: (ids: string[]) => void;
  onChange?: (elements: SlideElement[]) => void | boolean;
  onComment?: () => void;
  onAskAi?: () => void;
};

const grips: readonly [Grip, number, number][] = [
  ['nw', 0, 0],
  ['n', 50, 0],
  ['ne', 100, 0],
  ['w', 0, 50],
  ['e', 100, 50],
  ['sw', 0, 100],
  ['s', 50, 100],
  ['se', 100, 100],
];

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const round = (n: number) => Math.round(n * 1000) / 1000;

function frameStyle({ x, y, w, h }: Frame): CSSProperties {
  return { left: x + '%', top: y + '%', width: w + '%', height: h + '%' };
}

function textStyle(element: Extract<SlideElement, { kind: 'text' }>): CSSProperties {
  return {
    // PptxGenJS LAYOUT_WIDE is 13 1/3 inches (960pt) across.
    fontSize: element.fontSize / 9.6 + 'cqw',
    fontFamily: fontFamily(element.fontFace),
    color: element.color ? '#' + element.color : undefined,
    fontWeight: element.bold ? 700 : 400,
    fontStyle: element.italic ? 'italic' : 'normal',
    textAlign: element.align ?? 'left',
  };
}

function ElementContent({ element, placeholder }: { element: SlideElement; placeholder?: string }) {
  return element.kind === 'image' ? (
    <img
      className={styles.image}
      src={element.src}
      alt={element.alt ?? ''}
      draggable={false}
      decoding="async"
      referrerPolicy="no-referrer"
      style={{ objectFit: element.fit ?? 'contain' }}
    />
  ) : (
    <span
      className={styles.text}
      style={textStyle(element)}
      data-placeholder={(!element.text && Boolean(placeholder)) || undefined}
    >
      {element.text || placeholder}
    </span>
  );
}

function boundsOf(frames: readonly Frame[]): Frame {
  const x = Math.min(...frames.map((frame) => frame.x));
  const y = Math.min(...frames.map((frame) => frame.y));
  return {
    x,
    y,
    w: Math.max(...frames.map((frame) => frame.x + frame.w)) - x,
    h: Math.max(...frames.map((frame) => frame.y + frame.h)) - y,
  };
}

function move(items: readonly SlideElement[], box: Frame, dx: number, dy: number) {
  const x = clamp(dx, -box.x, 100 - box.x - box.w);
  const y = clamp(dy, -box.y, 100 - box.y - box.h);
  return new Map<string, Frame>(
    items.map((item) => [item.id, { x: item.x + x, y: item.y + y, w: item.w, h: item.h }]),
  );
}

function resize(items: readonly SlideElement[], box: Frame, grip: Grip, dx: number, dy: number) {
  const minW = box.w * Math.max(...items.map(({ w }) => Math.min(1, 2 / w)));
  const minH = box.h * Math.max(...items.map(({ h }) => Math.min(1, 2 / h)));
  const minX = grip.includes('w') ? clamp(box.x + dx, 0, box.x + box.w - minW) : box.x;
  const minY = grip.includes('n') ? clamp(box.y + dy, 0, box.y + box.h - minH) : box.y;
  const maxX = grip.includes('e') ? clamp(box.x + box.w + dx, box.x + minW, 100) : box.x + box.w;
  const maxY = grip.includes('s') ? clamp(box.y + box.h + dy, box.y + minH, 100) : box.y + box.h;
  const scaleX = (maxX - minX) / box.w;
  const scaleY = (maxY - minY) / box.h;
  return new Map<string, Frame>(
    items.map((item) => [
      item.id,
      {
        x: minX + (item.x - box.x) * scaleX,
        y: minY + (item.y - box.y) * scaleY,
        w: item.w * scaleX,
        h: item.h * scaleY,
      },
    ]),
  );
}

function boundedFrame(frame: Frame): Frame {
  const x = round(clamp(frame.x, 0, 100));
  const y = round(clamp(frame.y, 0, 100));
  return { x, y, w: round(clamp(frame.w, 0, 100 - x)), h: round(clamp(frame.h, 0, 100 - y)) };
}

type PointerStart = {
  id: number;
  x: number;
  y: number;
  surface: DOMRect;
  capture: HTMLElement;
  moved: boolean;
};
type Gesture = PointerStart &
  (
    | { kind: 'marquee'; keep: readonly string[] }
    | { kind: 'move'; items: SlideElement[]; box: Frame; clickIds: string[] }
    | { kind: 'resize'; items: SlideElement[]; box: Frame; grip: Grip }
  );
type Preview =
  | { kind: 'marquee'; area: Frame; ids: string[] }
  | { kind: 'transform'; frames: Map<string, Frame> };

function previewAt(
  gesture: Gesture,
  clientX: number,
  clientY: number,
  elements: readonly SlideElement[],
): Preview | null {
  if (!gesture.moved && Math.hypot(clientX - gesture.x, clientY - gesture.y) < 3) return null;
  const { surface } = gesture;
  const dx = ((clientX - gesture.x) * 100) / surface.width;
  const dy = ((clientY - gesture.y) * 100) / surface.height;
  if (gesture.kind === 'move')
    return { kind: 'transform', frames: move(gesture.items, gesture.box, dx, dy) };
  if (gesture.kind === 'resize')
    return { kind: 'transform', frames: resize(gesture.items, gesture.box, gesture.grip, dx, dy) };
  const startX = clamp(((gesture.x - surface.x) * 100) / surface.width, 0, 100);
  const startY = clamp(((gesture.y - surface.y) * 100) / surface.height, 0, 100);
  const endX = clamp(startX + dx, 0, 100);
  const endY = clamp(startY + dy, 0, 100);
  const x = Math.min(startX, endX);
  const y = Math.min(startY, endY);
  const w = Math.abs(endX - startX);
  const h = Math.abs(endY - startY);
  const ids = elements
    .filter(
      (item) =>
        gesture.keep.includes(item.id) ||
        (item.x < x + w && item.x + item.w > x && item.y < y + h && item.y + item.h > y),
    )
    .map((item) => item.id);
  return { kind: 'marquee', area: { x, y, w, h }, ids };
}

type TextElement = Extract<SlideElement, { kind: 'text' }>;
type TextPatch = Partial<
  Pick<TextElement, 'fontFace' | 'fontSize' | 'bold' | 'italic' | 'color' | 'align'>
>;
type FacePreview = { face?: string };

function common<T>(items: readonly TextElement[], get: (item: TextElement) => T): T | null {
  if (!items.length) return null;
  const first = get(items[0]!);
  return items.every((item) => get(item) === first) ? first : null;
}

function fontFamily(face?: string) {
  return face ? JSON.stringify(face) + ', var(--sc-font-ui)' : undefined;
}

function QuickFormat({
  items,
  apply,
}: {
  items: readonly TextElement[];
  apply: (patch: TextPatch) => void;
}) {
  const t = useLanguage();
  const size = common(items, (item) => item.fontSize);
  const bold = common(items, (item) => Boolean(item.bold));
  const italic = common(items, (item) => Boolean(item.italic));
  const sizeLabel = t({ en: 'Font size (pt)', zh: '字号（磅）' });
  const boldLabel = t({ en: 'Bold', zh: '加粗' });
  const italicLabel = t({ en: 'Italic', zh: '斜体' });
  const original = size == null ? '' : String(size);
  return (
    <div className={styles.quickFormat}>
      <input
        key={original}
        type="number"
        inputMode="decimal"
        min={6}
        max={144}
        step={0.5}
        className={styles.fontSize}
        defaultValue={original}
        placeholder={size == null ? '—' : undefined}
        title={sizeLabel}
        aria-label={sizeLabel}
        onBlur={(event) => {
          const input = event.currentTarget;
          const next = input.valueAsNumber;
          // Opening a textbox imported at e.g. 23.5pt or 160pt is not an edit.
          if (!Number.isFinite(next) || next === size) {
            input.value = original;
            return;
          }
          const value = round(clamp(next, 6, 144));
          input.value = String(value);
          if (value !== size) apply({ fontSize: value });
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          if (event.key === 'Escape') event.currentTarget.value = original;
          event.currentTarget.blur();
        }}
      />
      <IconButton
        compact
        aria-label={boldLabel}
        title={boldLabel}
        aria-pressed={bold ?? 'mixed'}
        onClick={() => apply({ bold: bold !== true })}
      >
        <strong aria-hidden>B</strong>
      </IconButton>
      <IconButton
        compact
        aria-label={italicLabel}
        title={italicLabel}
        aria-pressed={italic ?? 'mixed'}
        onClick={() => apply({ italic: italic !== true })}
      >
        <em aria-hidden>I</em>
      </IconButton>
    </div>
  );
}

const slideColors = [
  ['181818', { en: 'Ink black', zh: '墨黑' }],
  ['666666', { en: 'Graphite', zh: '石墨灰' }],
  ['FFFFFF', { en: 'White', zh: '纯白' }],
  ['315EAC', { en: 'Blue', zh: '蓝色' }],
  ['137457', { en: 'Green', zh: '绿色' }],
  ['A64E40', { en: 'Brick red', zh: '砖红' }],
  ['76518B', { en: 'Plum', zh: '紫色' }],
] as const;

const alignments = [
  ['left', { en: 'Left', zh: '左对齐' }],
  ['center', { en: 'Center', zh: '居中' }],
  ['right', { en: 'Right', zh: '右对齐' }],
] as const;

function ExtraFormat({
  items,
  apply,
}: {
  items: readonly TextElement[];
  apply: (patch: TextPatch) => void;
}) {
  const t = useLanguage();
  const color = common(items, (item) => item.color?.toUpperCase());
  const align = common(items, (item) => item.align ?? 'left');
  const initialHex = color ? '#' + color : '';
  const [invalidHex, setInvalidHex] = useState(false);
  const formatColor = t({ en: 'Text color', zh: '文字颜色' });
  const colorDefault = t({ en: 'Theme default', zh: '主题默认' });
  const customColor = t({ en: 'Custom hex color', zh: '自定义十六进制颜色' });
  const alignLabel = t({ en: 'Text alignment', zh: '文字对齐' });
  return (
    <div className={styles.extraFormat}>
      <div className={styles.formatLabel}>{alignLabel}</div>
      <div className={styles.alignGroup} role="group" aria-label={alignLabel}>
        {alignments.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={align === value}
            onClick={() => apply({ align: value })}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <div className={styles.formatLabel}>{formatColor}</div>
      <div className={styles.swatches} role="group" aria-label={formatColor}>
        <button
          type="button"
          className={styles.resetColor}
          aria-pressed={color === undefined}
          title={colorDefault}
          onClick={() => apply({ color: undefined })}
        >
          {t({ en: 'Default', zh: '默认' })}
        </button>
        {slideColors.map(([value, name]) => (
          <button
            key={value}
            type="button"
            className={styles.swatch}
            aria-label={t(name)}
            title={t(name)}
            aria-pressed={color === value}
            onClick={() => apply({ color: value })}
          >
            <span aria-hidden style={{ backgroundColor: '#' + value }} />
          </button>
        ))}
      </div>
      <input
        key={initialHex}
        className={styles.hexInput}
        maxLength={7}
        defaultValue={initialHex}
        aria-label={customColor}
        aria-invalid={invalidHex || undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={color === null ? t({ en: 'Mixed colors', zh: '混合颜色' }) : '#RRGGBB'}
        onChange={() => setInvalidHex(false)}
        onBlur={(event) => {
          const raw = event.currentTarget.value.trim();
          if (!raw || raw.toUpperCase() === initialHex) return;
          const match = /^#?([\dA-F]{6})$/i.exec(raw);
          setInvalidHex(!match);
          if (match?.[1]) apply({ color: match[1].toUpperCase() });
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          if (event.key === 'Escape') {
            event.currentTarget.value = initialHex;
            setInvalidHex(false);
          }
          event.currentTarget.blur();
        }}
      />
      {invalidHex && (
        <span className={styles.formatError} role="alert">
          {t({ en: 'Enter six hex digits, e.g. #315EAC.', zh: '请输入六位色值，例如 #315EAC。' })}
        </span>
      )}
    </div>
  );
}

function FontOptions({
  value,
  keyboardStart,
  onPreview,
  onChoose,
}: {
  value: string | undefined | null;
  keyboardStart: boolean;
  onPreview: (next: FacePreview | null) => void;
  onChoose: (face?: string) => void;
}) {
  const t = useLanguage();
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const current = normalizeSlideFont(value) ?? value;
  const defaultLabel = t({ en: 'Theme default', zh: '主题默认' });
  const fontLabel = t({ en: 'Font family', zh: '字体' });
  const searchLabel = t({ en: 'Search fonts', zh: '搜索字体' });
  const importedFace = value && !normalizeSlideFont(value) ? value : undefined;
  const matches = (name: string) => !needle || name.toLowerCase().includes(needle);
  const choose = (name: string, face?: string, sample?: string, imported?: boolean) => (
    <button
      type="button"
      key={face === undefined ? 'default' : 'face:' + face}
      data-font-option
      className={styles.fontOption}
      aria-pressed={current === face}
      onClick={() => onChoose(face)}
      onFocus={() => onPreview({ face })}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') onPreview({ face });
      }}
    >
      <span className={styles.fontName} style={{ fontFamily: fontFamily(face) }}>
        {name}
      </span>
      {imported ? (
        <small
          title={t({ en: 'May use a substitute on this device.', zh: '本设备可能使用替代字体。' })}
        >
          {t({ en: 'Imported', zh: '来自原稿' })}
        </small>
      ) : (
        sample && (
          <span className={styles.fontSample} aria-hidden style={{ fontFamily: fontFamily(face) }}>
            {sample}
          </span>
        )
      )}
      {current === face && <CheckIcon size={15} />}
    </button>
  );

  const options = slideFonts.filter((font) =>
    matches(font.face + ' ' + font.label.en + ' ' + font.label.zh),
  );
  const showDefault = matches(defaultLabel);
  const showImported = Boolean(importedFace && matches(importedFace));
  return (
    <div
      className={styles.fontPicker}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp'))
          return;
        const target = event.target;
        if (!(target instanceof HTMLElement)) return;
        const rows = Array.from(
          event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-font-option]'),
        );
        if (!rows.length) return;
        const index = rows.findIndex((row) => row === target);
        const next =
          event.key === 'ArrowDown'
            ? (index + 1) % rows.length
            : (index > 0 ? index : rows.length) - 1;
        event.preventDefault();
        rows[next]?.focus();
      }}
    >
      <input
        type="search"
        value={query}
        aria-label={searchLabel}
        placeholder={searchLabel}
        className={styles.fontSearch}
        data-autofocus={keyboardStart || undefined}
        onFocus={() => onPreview(null)}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          onPreview(null);
        }}
      />
      <div
        className={styles.fontList}
        role="group"
        aria-label={fontLabel}
        onPointerLeave={() => onPreview(null)}
      >
        {showDefault && choose(defaultLabel)}
        {showImported && choose(importedFace!, importedFace, undefined, true)}
        {options.map((font) => choose(t(font.label), font.face, font.sample))}
        {!showDefault && !showImported && !options.length && (
          <span className={styles.noFonts} role="status">
            {t({ en: 'No matching fonts', zh: '没有匹配的字体' })}
          </span>
        )}
      </div>
    </div>
  );
}

function TextFormatControls({
  items,
  apply,
  compact,
  onPreview,
}: {
  items: readonly TextElement[];
  apply: (patch: TextPatch) => void;
  compact: boolean;
  onPreview: (next: FacePreview | null) => void;
}) {
  const t = useLanguage();
  const [open, setOpen] = useState(false);
  const value = common(items, (item) => item.fontFace);
  const current = slideFonts.find((font) => font.face === normalizeSlideFont(value));
  const currentLabel =
    value === null
      ? t({ en: 'Mixed fonts', zh: '混合字体' })
      : current
        ? t(current.label)
        : (value ?? t({ en: 'Theme default', zh: '主题默认' }));
  const chooseFont = t({ en: 'Font family', zh: '字体' });
  const stylesLabel = t({ en: 'Text format', zh: '文字格式' });
  const title = compact ? stylesLabel : chooseFont + ': ' + currentLabel;
  const toggle = (next: boolean) => {
    setOpen(next);
    if (!next) onPreview(null);
  };

  return (
    <div className={styles.format}>
      <Popover
        opened={open}
        onChange={toggle}
        onDismiss={() => toggle(false)}
        trapFocus
        returnFocus
        position="bottom-start"
        width={266}
        offset={8}
        withinPortal
        middlewares={{ flip: true, shift: { padding: 8 }, size: { padding: 8 } }}
      >
        <Popover.Target>
          <button
            type="button"
            className={styles.fontTrigger}
            aria-label={title}
            title={title}
            onClick={() => toggle(!open)}
          >
            <span className={styles.fontName}>{compact ? 'Aa' : currentLabel}</span>
            <ChevronDownIcon size={13} />
          </button>
        </Popover.Target>
        <Popover.Dropdown className={styles.formatPopover} data-slide-format-popover>
          {compact && (
            <div className={styles.styleHeader}>
              <span className={styles.formatLabel}>{stylesLabel}</span>
              <QuickFormat items={items} apply={apply} />
            </div>
          )}
          <FontOptions
            value={value}
            keyboardStart={!compact}
            onPreview={onPreview}
            onChoose={(face) => {
              apply({ fontFace: face });
              toggle(false);
            }}
          />
          {compact && <ExtraFormat items={items} apply={apply} />}
        </Popover.Dropdown>
      </Popover>
      {!compact && (
        <>
          <QuickFormat items={items} apply={apply} />
          <Popover
            position="bottom"
            offset={8}
            width={266}
            trapFocus
            returnFocus
            withinPortal
            middlewares={{ flip: true, shift: { padding: 8 }, size: { padding: 8 } }}
          >
            <Popover.Target>
              <IconButton compact aria-label={stylesLabel} title={stylesLabel}>
                <SlidersIcon size={16} />
              </IconButton>
            </Popover.Target>
            <Popover.Dropdown className={styles.formatPopover} data-slide-format-popover>
              <ExtraFormat items={items} apply={apply} />
            </Popover.Dropdown>
          </Popover>
        </>
      )}
    </div>
  );
}

function EditorCanvas({
  elements,
  selectedIds,
  onSelectionChange,
  onChange,
  onComment,
  onAskAi,
}: Props) {
  const t = useLanguage();
  const canvas = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const frame = useRef(0);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [localSelection, setLocalSelection] = useState<readonly string[]>([]);
  const selected = selectedIds ?? localSelection;
  const [editing, setEditing] = useState<string | null>(null);
  const editId = useRef<string | null>(null);
  const [canvasSize, setCanvasSize] = useState({ w: 0, h: 0 });
  const [facePreview, setFacePreview] = useState<{ key: string; value: FacePreview } | null>(null);

  const ids = preview?.kind === 'marquee' ? preview.ids : selected;
  const frames = preview?.kind === 'transform' ? preview.frames : undefined;
  const selection = elements.filter((item) => ids.includes(item.id));
  const box = selection.length
    ? boundsOf(selection.map((item) => frames?.get(item.id) ?? item))
    : undefined;
  const single = selection.length === 1 ? selection[0] : undefined;
  const chosenText = selection.filter((item): item is TextElement => item.kind === 'text');
  const textKey = JSON.stringify(chosenText.map((item) => item.id));
  const previewFace =
    !preview && !editing && facePreview?.key === textKey ? facePreview.value : null;
  const compact = canvasSize.w < 520;

  useEffect(() => {
    const node = canvas.current;
    const layout = new ResizeObserver(([entry]) => {
      if (entry) setCanvasSize({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    if (node) layout.observe(node);
    return () => {
      layout.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, []);

  function select(next: string[]) {
    if (next.length === selected.length && next.every((id, index) => selected[index] === id))
      return;
    setFacePreview(null);
    if (!selectedIds) setLocalSelection(next);
    onSelectionChange?.(next);
  }

  function finishTransform(nextFrames: Map<string, Frame>) {
    let changed = false;
    const next = elements.map((item) => {
      const draft = nextFrames.get(item.id);
      if (!draft) return item;
      const nextFrame = boundedFrame(draft);
      if (
        item.x === nextFrame.x &&
        item.y === nextFrame.y &&
        item.w === nextFrame.w &&
        item.h === nextFrame.h
      )
        return item;
      changed = true;
      return { ...item, ...nextFrame };
    });
    if (changed) onChange?.(next);
  }

  function startPointer(event: PointerEvent<HTMLElement>): PointerStart | undefined {
    const surface = canvas.current?.getBoundingClientRect();
    if (!surface?.width || !surface.height || event.button !== 0 || gesture.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    return {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      surface,
      capture: event.currentTarget,
      moved: false,
    };
  }

  function beginMove(event: PointerEvent<HTMLButtonElement>, item: SlideElement) {
    const start = startPointer(event);
    if (!start) return;
    const included = selected.includes(item.id);
    const clickIds = event.shiftKey
      ? included
        ? selected.filter((id) => id !== item.id)
        : [...selected, item.id]
      : [item.id];
    const dragIds = included ? [...selected] : clickIds;
    if (!included) select(dragIds);
    const items = elements.filter((el) => dragIds.includes(el.id));
    gesture.current = { ...start, kind: 'move', items, box: boundsOf(items), clickIds };
  }

  function beginResize(event: PointerEvent<HTMLElement>, grip: Grip) {
    if (!box || !onChange) return;
    const start = startPointer(event);
    if (!start) return;
    event.preventDefault();
    canvas.current?.focus({ preventScroll: true });
    gesture.current = { ...start, kind: 'resize', items: selection, box, grip };
  }

  function beginMarquee(event: PointerEvent<HTMLDivElement>) {
    if (event.currentTarget !== event.target) return;
    const start = startPointer(event);
    if (!start) return;
    event.currentTarget.focus({ preventScroll: true });
    gesture.current = { ...start, kind: 'marquee', keep: event.shiftKey ? selected : [] };
  }

  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    if (!current || event.pointerId !== current.id) return;
    cancelAnimationFrame(frame.current);
    const x = event.clientX;
    const y = event.clientY;
    current.moved ||= Math.hypot(x - current.x, y - current.y) >= 3;
    frame.current = requestAnimationFrame(() => {
      if (gesture.current === current) setPreview(previewAt(current, x, y, elements));
    });
  }

  function cancelGesture() {
    const current = gesture.current;
    gesture.current = null;
    cancelAnimationFrame(frame.current);
    setPreview(null);
    if (current?.capture.hasPointerCapture(current.id))
      current.capture.releasePointerCapture(current.id);
  }

  function pointerUp(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    if (!current || event.pointerId !== current.id) return;
    const draft = previewAt(current, event.clientX, event.clientY, elements);
    cancelGesture();
    if (current.kind === 'marquee')
      select(draft?.kind === 'marquee' ? draft.ids : [...current.keep]);
    else if (draft?.kind === 'transform') finishTransform(draft.frames);
    else if (current.kind === 'move') select(current.clickIds);
  }

  function startEditing(item: SlideElement) {
    if (item.kind !== 'text' || !onChange) return;
    select([item.id]);
    editId.current = item.id;
    setEditing(item.id);
  }

  function finishEditing(value?: string) {
    const id = editId.current;
    if (!id) return;
    editId.current = null;
    setEditing(null);
    if (
      value === undefined ||
      !elements.some((item) => item.id === id && item.kind === 'text' && item.text !== value)
    )
      return;
    onChange?.(
      elements.map((item) =>
        item.id === id && item.kind === 'text' ? { ...item, text: value } : item,
      ),
    );
  }

  const focusEditor = useCallback((node: HTMLTextAreaElement | null) => {
    if (!node) return;
    node.focus({ preventScroll: true });
    node.setSelectionRange(node.value.length, node.value.length);
  }, []);

  function formatText(patch: TextPatch) {
    if (!onChange || !chosenText.length) return;
    const keys = Object.keys(patch) as (keyof TextPatch)[];
    let changed = false;
    const next = elements.map((item) => {
      if (
        item.kind !== 'text' ||
        !ids.includes(item.id) ||
        keys.every((key) => item[key] === patch[key])
      )
        return item;
      changed = true;
      return { ...item, ...patch };
    });
    if (changed) onChange(next);
  }

  function duplicateSelection() {
    if (!onChange || !box) return;
    const offsetX = box.x + box.w <= 97 ? 3 : -Math.min(box.x, 3);
    const offsetY = box.y + box.h <= 97 ? 3 : -Math.min(box.y, 3);
    const copies = selection.map((item) => ({
      ...item,
      x: round(item.x + offsetX),
      y: round(item.y + offsetY),
      id: crypto.randomUUID(),
    }));
    if (onChange([...elements, ...copies]) !== false) select(copies.map((item) => item.id));
  }

  function orderSelection(side: 'front' | 'back') {
    if (!onChange) return;
    const other = elements.filter((item) => !ids.includes(item.id));
    const next = side === 'front' ? [...other, ...selection] : [...selection, ...other];
    if (next.some((item, index) => item !== elements[index])) onChange(next);
  }

  function removeSelection() {
    if (!onChange || !selection.length) return;
    onChange(elements.filter((item) => !selected.includes(item.id)));
    select([]);
    canvas.current?.focus({ preventScroll: true });
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (
      event.target instanceof Element &&
      event.target.closest(
        'textarea,input,[data-slide-selection-actions],[data-slide-format-popover]',
      )
    )
      return;
    if (event.key === 'Escape') {
      if (!gesture.current && !selected.length) return;
      event.preventDefault();
      event.stopPropagation();
      if (gesture.current) cancelGesture();
      else select([]);
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || !box || !onChange) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      removeSelection();
      return;
    }
    if (event.key === 'F2' && single?.kind === 'text') {
      event.preventDefault();
      startEditing(single);
      return;
    }
    const dx = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    const dy = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (!dx && !dy) return;
    const surface = canvas.current?.getBoundingClientRect();
    if (!surface?.width || !surface.height) return;
    event.preventDefault();
    const speed = event.shiftKey ? 1000 : 100;
    finishTransform(
      move(selection, box, (dx * speed) / surface.width, (dy * speed) / surface.height),
    );
  }

  const actionPlacement =
    box && (box.y * canvasSize.h) / 100 < 56
      ? ((100 - box.y - box.h) * canvasSize.h) / 100 >= 56
        ? 'below'
        : 'inside'
      : 'above';
  const editLabel = t({ en: 'Edit text', zh: '编辑文字' });
  const fitLabel =
    single?.kind === 'image' && single.fit === 'cover'
      ? t({ en: 'Fit image to frame', zh: '完整显示图片' })
      : t({ en: 'Fill frame with image', zh: '裁剪以铺满画框' });
  const commentLabel = t({ en: 'Add comment', zh: '添加评论' });
  const actionsLabel = t({ en: 'Object actions', zh: '对象操作' });
  const askLabel = t({ en: 'Ask AI to edit', zh: '让 AI 修改' });
  const deleteLabel = t({ en: 'Delete selected objects', zh: '删除所选对象' });
  return (
    <div
      ref={canvas}
      className={styles.canvas}
      data-slide-canvas
      role="group"
      tabIndex={0}
      aria-label={t({ en: 'Slide canvas', zh: '幻灯片画布' })}
      onPointerDown={beginMarquee}
      onPointerMove={pointerMove}
      onPointerUp={pointerUp}
      onPointerCancel={cancelGesture}
      onLostPointerCapture={(event) => {
        if (gesture.current?.id === event.pointerId) cancelGesture();
      }}
      onKeyDown={keyDown}
    >
      {elements.map((item) => {
        const style = frameStyle(frames?.get(item.id) ?? item);
        const picked = ids.includes(item.id);
        const label =
          item.kind === 'image'
            ? item.alt || t({ en: 'Image', zh: '图片' })
            : item.text.trim().replace(/\s+/g, ' ').slice(0, 70) ||
              t({ en: 'Text box', zh: '文本框' });
        return editing === item.id && item.kind === 'text' ? (
          <textarea
            key={item.id}
            ref={focusEditor}
            className={styles.editor}
            style={{ ...style, ...textStyle(item) }}
            data-slide-element={item.id}
            aria-label={editLabel}
            defaultValue={item.text}
            spellCheck
            onBlur={(event) => finishEditing(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              const save = event.key === 'Enter' && (event.metaKey || event.ctrlKey);
              if (!save && event.key !== 'Escape') return;
              event.preventDefault();
              event.stopPropagation();
              finishEditing(save ? event.currentTarget.value : undefined);
              canvas.current?.focus({ preventScroll: true });
            }}
          />
        ) : (
          <button
            key={item.id}
            type="button"
            className={styles.object}
            style={style}
            data-slide-element={item.id}
            data-kind={item.kind}
            data-selected={picked || undefined}
            data-group-selected={(picked && selection.length > 1) || undefined}
            aria-label={label}
            aria-pressed={picked}
            onPointerDown={(event) => beginMove(event, item)}
            onDoubleClick={() => startEditing(item)}
            onClick={(event) => {
              if (event.detail !== 0) return;
              if (selected.length === 1 && picked && item.kind === 'text') startEditing(item);
              else
                select(
                  event.shiftKey
                    ? picked
                      ? selected.filter((id) => id !== item.id)
                      : [...selected, item.id]
                    : [item.id],
                );
            }}
          >
            <ElementContent
              element={
                item.kind === 'text' && picked && previewFace
                  ? { ...item, fontFace: previewFace.face }
                  : item
              }
              placeholder={t({ en: 'Double-click to edit', zh: '双击编辑文字' })}
            />
          </button>
        );
      })}
      {preview?.kind === 'marquee' && (
        <span aria-hidden className={styles.marquee} style={frameStyle(preview.area)} />
      )}
      {box && !editing && preview?.kind !== 'marquee' && (
        <span className={styles.selection} style={frameStyle(box)} aria-hidden>
          {onChange &&
            grips.map(([grip, x, y]) => (
              <span
                key={grip}
                className={styles.grip}
                style={{ left: x + '%', top: y + '%' }}
                data-grip={grip}
                onPointerDown={(event) => beginResize(event, grip)}
              />
            ))}
        </span>
      )}
      {box && !editing && !preview && (onChange || onComment || onAskAi) && (
        <div
          className={styles.actions}
          data-slide-selection-actions
          data-placement={actionPlacement}
          data-format={Boolean(onChange && chosenText.length) || undefined}
          data-compact={compact || undefined}
          role="group"
          aria-label={t({ en: 'Selection actions', zh: '选区操作' })}
          style={
            {
              '--selection-x': box.x + box.w / 2 + '%',
              '--selection-y': (actionPlacement === 'below' ? box.y + box.h : box.y) + '%',
            } as CSSProperties
          }
        >
          {onChange && chosenText.length > 0 && (
            <TextFormatControls
              key={textKey}
              items={chosenText}
              apply={formatText}
              compact={compact}
              onPreview={(value) => setFacePreview(value ? { key: textKey, value } : null)}
            />
          )}
          {onChange && single?.kind === 'image' && (
            <IconButton
              compact
              aria-label={fitLabel}
              title={fitLabel}
              onClick={() =>
                onChange(
                  elements.map((item) =>
                    item.kind === 'image' && item.id === single.id
                      ? { ...item, fit: item.fit === 'cover' ? 'contain' : 'cover' }
                      : item,
                  ),
                )
              }
            >
              <ExpandIcon size={16} />
            </IconButton>
          )}
          {onAskAi && (
            <SdkButton
              color="secondary"
              variant="soft"
              size="sm"
              pill
              type="button"
              className={styles.askAi}
              aria-label={askLabel}
              onClick={onAskAi}
            >
              {askLabel}
            </SdkButton>
          )}
          {(onChange || onComment) && (
            <Menu position="bottom-end" offset={8} width={204} withinPortal>
              <Menu.Target>
                <IconButton compact aria-label={actionsLabel} title={actionsLabel}>
                  <EllipsisIcon size={18} />
                </IconButton>
              </Menu.Target>
              <Menu.Dropdown className={styles.formatPopover} data-slide-format-popover>
                {onChange && single?.kind === 'text' && (
                  <Menu.Item
                    leftSection={<PencilIcon size={16} />}
                    onClick={() => startEditing(single)}
                  >
                    {editLabel}
                  </Menu.Item>
                )}
                {onComment && (
                  <Menu.Item leftSection={<ChatIcon size={16} />} onClick={onComment}>
                    {commentLabel}
                  </Menu.Item>
                )}
                {onChange && (
                  <>
                    <Menu.Item leftSection={<CopyIcon size={16} />} onClick={duplicateSelection}>
                      {t({ en: 'Duplicate selection', zh: '复制选区' })}
                    </Menu.Item>
                    <Menu.Item
                      leftSection={<ArrowUpIcon size={16} />}
                      onClick={() => orderSelection('front')}
                    >
                      {t({ en: 'Bring to front', zh: '置于顶层' })}
                    </Menu.Item>
                    <Menu.Item
                      leftSection={<ArrowDownIcon size={16} />}
                      onClick={() => orderSelection('back')}
                    >
                      {t({ en: 'Send to back', zh: '置于底层' })}
                    </Menu.Item>
                    <Menu.Divider />
                    <Menu.Item
                      leftSection={<TrashIcon size={16} />}
                      color="red"
                      onClick={removeSelection}
                    >
                      {deleteLabel}
                    </Menu.Item>
                  </>
                )}
              </Menu.Dropdown>
            </Menu>
          )}
        </div>
      )}
    </div>
  );
}

export const SlideCanvas = memo(function SlideCanvas(props: Props) {
  if (!props.readOnly) return <EditorCanvas {...props} />;
  return (
    <span className={styles.canvas} data-slide-canvas data-read-only>
      {props.elements.map((item) => (
        <span
          key={item.id}
          className={styles.object}
          style={frameStyle(item)}
          data-slide-element={item.id}
          data-kind={item.kind}
        >
          <ElementContent element={item} />
        </span>
      ))}
    </span>
  );
});
