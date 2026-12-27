import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';

import { Menu } from '../../../ui/Menu';
import { Popover } from '../../../ui/Popover';
import { Modal } from '../../../ui/Modal';

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useLanguage } from '../../../lib/language';
import { IconButton } from '../../../ui/IconButton';
import {
  ArrowDownIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  EllipsisIcon,
  FileTextIcon,
  ChatIcon,
  DisplayIcon,
  ImageIcon,
  SlidersIcon,
  MoreAppsIcon,
  PlayIcon,
  PlusIcon,
  SendIcon,
  SidebarCollapseIcon,
  SidebarIcon,
  TextIcon,
  TrashIcon,
  UndoIcon,
  XmarkIcon,
} from '../../../ui/icons';
import { DictationButton } from '../../chat/Dictation';
import { WritingAssistant } from './WritingAssistant';
import { palettes } from './studioTypes';
import type { SlideElement, SlidesDocument, StudioSlide } from './studioTypes';
import { slideElementsFor, slideWithElements } from './slideElements';
import { SlideCanvas } from './SlideCanvas';
import { SlideComments } from './SlideComments';
import {
  maxAiTargets,
  maxDeckAiTargets,
  maxCommentLength,
  type DirectSlideEditRequest,
} from './slideAi';
import { useModels } from '../../chat/models';
import styles from './SlidesEditor.module.css';

type Props = {
  value: SlidesDocument;
  onChange: (next: SlidesDocument) => void;
  documentControls?: ReactNode;
  fileControls?: ReactNode;
};
type Change = { id: string; before: SlideElement[]; after: SlideElement[] };
type History = { past: Change[][]; future: Change[][] };
type AiScopeMode = 'auto' | 'page' | 'deck';
type Translate = ReturnType<typeof useLanguage>;
function deckElementId(slide: StudioSlide, index: number, element: SlideElement) {
  return 'p' + (index + 1) + ':' + slide.id + ':' + element.id;
}

function visibleTargets(
  mode: AiScopeMode,
  picked: readonly string[],
  elements: readonly SlideElement[],
  deckElements: readonly SlideElement[],
): string[] {
  if (mode === 'deck') return deckElements.map((element) => element.id);
  if (mode === 'auto' && picked.length) return [...picked];
  return elements.map((element) => element.id);
}

function canRequestEdit(model: unknown, targets: readonly string[], maxTargets: number): boolean {
  return Boolean(model && targets.length > 0 && targets.length <= maxTargets);
}

function scopeLabelText(
  mode: AiScopeMode,
  deckScope: string,
  selectionScope: string,
  pageScope: string,
): string {
  if (mode === 'deck') return deckScope;
  if (mode === 'auto') return selectionScope;
  return pageScope;
}

function scopeHintText({
  hasModel,
  loadingModel,
  targetCount,
  maxTargets,
  mode,
  t,
}: Readonly<{
  hasModel: boolean;
  loadingModel: boolean;
  targetCount: number;
  maxTargets: number;
  mode: AiScopeMode;
  t: Translate;
}>): string {
  if (!hasModel && !loadingModel) {
    return t({
      en: 'Configure a model in Settings to ask AI.',
      zh: '在设置中配置模型后即可使用 AI。',
    });
  }
  if (!targetCount) {
    return t({ en: 'Add a text box or image first.', zh: '请先添加文本框或图片。' });
  }
  if (targetCount > maxTargets) {
    if (mode === 'deck') {
      return t({
        en: 'This deck is too large for one edit. Choose a slide or selection.',
        zh: '这份文稿对象较多，请按页或框选后修改。',
      });
    }
    return t({ en: 'Select up to 12 objects to edit.', zh: '请框选最多 12 个对象。' });
  }
  return '';
}

function pickedForSlide(
  selection: { slideId: string; ids: string[] } | undefined,
  slideId: string,
  elements: readonly SlideElement[],
): string[] {
  if (selection?.slideId !== slideId) return [];
  return selection.ids.filter((id) => elements.some((element) => element.id === id));
}

function zoomLabelText(zoom: string, t: Translate): string {
  return zoom === 'fit' ? t({ en: 'Fit to window', zh: '适应窗口' }) : zoom + '%';
}

function slideCountLabel(count: number, t: Translate): string {
  return t({
    en: count + (count === 1 ? ' slide' : ' slides'),
    zh: count + ' 张幻灯片',
  });
}

function railStep(key: string): number {
  if (key === 'ArrowDown' || key === 'ArrowRight') return 1;
  if (key === 'ArrowUp' || key === 'ArrowLeft') return -1;
  return 0;
}

function handleRailKeyDown(
  event: KeyboardEvent<HTMLElement>,
  container: HTMLDivElement | null,
  slides: readonly StudioSlide[],
  select: (id: string) => void,
) {
  const step = railStep(event.key);
  if (!step || !container) return;
  const position = [...container.children].indexOf(event.target as Element) + step;
  const target = container.children.item(position);
  if (!(target instanceof HTMLButtonElement)) return;
  event.preventDefault();
  target.focus();
  select(slides[position].id);
}

async function slideImage(file: File) {
  if (
    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
    file.size > 20 * 1024 * 1024
  )
    return;
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return;
    const edge = Math.max(image.width, image.height);
    // Bound the actual data URL, not the original file size. Preserve transparency if it fits.
    for (let size = Math.min(1400, edge); size > 0; size = Math.floor(size * 0.72)) {
      canvas.width = Math.max(1, Math.round((image.width * size) / edge));
      canvas.height = Math.max(1, Math.round((image.height * size) / edge));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      if (file.type !== 'image/jpeg') {
        const png = canvas.toDataURL('image/png');
        if (png.length <= 450_000) return png;
        context.globalCompositeOperation = 'destination-over';
        context.fillStyle = '#faf4f0';
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      const jpeg = canvas.toDataURL('image/jpeg', 0.86);
      if (jpeg.length <= 450_000) return jpeg;
    }
  } finally {
    image.close();
  }
}

function Presenter({
  value,
  start,
  withNotes,
  close,
}: Readonly<{
  value: SlidesDocument;
  start: number;
  withNotes: boolean;
  close: (index: number) => void;
}>) {
  const t = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(start);
  const total = value.slides.length;
  const last = index === total - 1;
  const slide = value.slides[index];
  const next = () => (last ? close(index) : setIndex(index + 1));
  useEffect(() => {
    const viewer = dialog.current!;
    viewer.showModal();
    return () => viewer.close();
  }, []);
  return (
    <dialog
      className={styles.presenter}
      ref={dialog}
      aria-label={value.title}
      onCancel={(e) => {
        e.preventDefault();
        close(index);
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'PageUp') setIndex(Math.max(0, index - 1));
        else if (event.key === 'ArrowRight' || event.key === 'PageDown') next();
        else if (event.key === 'Home') setIndex(0);
        else if (event.key === 'End') setIndex(total - 1);
        else return;
        event.preventDefault();
      }}
    >
      <div className={styles.presentationBody} data-with-notes={withNotes || undefined}>
        <div className={styles.viewport}>
          <HeroButton
            variant="ghost"
            type="button"
            className={styles.canvas}
            onPress={next}
            aria-label={[
              slide.title,
              last
                ? t({ en: 'End presentation', zh: '结束演示' })
                : t({ en: 'Next slide', zh: '下一页' }),
            ]
              .filter(Boolean)
              .join(' · ')}
          >
            <SlideCanvas elements={slideElementsFor(slide)} readOnly />
          </HeroButton>
        </div>
        {withNotes && (
          <aside
            className={styles.presenterNotes}
            aria-label={t({ en: 'Speaker notes', zh: '演讲者备注' })}
          >
            <h2>{t({ en: 'Speaker notes', zh: '演讲者备注' })}</h2>
            <p>{slide.notes || t({ en: 'No notes for this slide.', zh: '这一页没有备注。' })}</p>
          </aside>
        )}
      </div>
      <div className={styles.controls}>
        <IconButton
          label={t({ en: 'Previous slide', zh: '上一页' })}
          isDisabled={!index}
          onClick={() => setIndex(index - 1)}
        >
          <ChevronLeftIcon />
        </IconButton>
        <span aria-live="polite">
          {index + 1} / {total}
        </span>
        <IconButton label={t({ en: 'Next slide', zh: '下一页' })} isDisabled={last} onClick={next}>
          <ChevronRightIcon />
        </IconButton>
        <IconButton
          label={t({ en: 'Close presentation', zh: '退出演示' })}
          onClick={() => close(index)}
        >
          <XmarkIcon />
        </IconButton>
      </div>
    </dialog>
  );
}

export default function SlidesEditor({
  value,
  onChange,
  documentControls,
  fileControls,
}: Readonly<Props>) {
  const t = useLanguage();
  const { slides } = value;
  const [selected, setSelected] = useState(slides[0].id);
  const [collapsed, setCollapsed] = useState(false);
  const [sorterOpen, setSorterOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [presenting, setPresenting] = useState<'plain' | 'notes'>();
  const [zoom, setZoom] = useState('fit');
  const [selection, setSelection] = useState<{ slideId: string; ids: string[] }>();
  const [commentSlide, setCommentSlide] = useState<string>();
  const [history, setHistory] = useState<History>({ past: [], future: [] });
  const [aiDrafts, setAiDrafts] = useState<Record<string, string>>({});
  const [aiRequest, setAiRequest] = useState<DirectSlideEditRequest>();
  const [aiBusy, setAiBusy] = useState(false);
  const [aiScopeMode, setAiScopeMode] = useState<'auto' | 'page' | 'deck'>('auto');
  const [deckPanel, setDeckPanel] = useState(false);
  const { model, pending: loadingModel } = useModels();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const rail = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  const imageInput = useRef<HTMLInputElement>(null);
  const aiInput = useRef<HTMLTextAreaElement>(null);
  const aiForm = useRef<HTMLFormElement>(null);
  const commentsDock = useRef<HTMLDivElement>(null);
  const latest = useRef(value);
  useLayoutEffect(() => {
    latest.current = value;
  }, [value]);

  const index = Math.max(
    0,
    slides.findIndex((s) => s.id === selected),
  );
  const current = slides[index];
  const aiDraft = aiDrafts[current.id] ?? '';
  const setAiDraft = (text: string) => setAiDrafts((drafts) => ({ ...drafts, [current.id]: text }));
  const elements = slideElementsFor(current);
  const picked = pickedForSlide(selection, current.id, elements);
  const setPicked = (ids: string[]) => setSelection({ slideId: current.id, ids });
  const commentsOpen = commentSlide === current.id;
  const deckElements = useMemo(() => {
    if (!deckPanel && aiScopeMode !== 'deck') return [];
    const result: SlideElement[] = [];
    for (const [position, slide] of slides.entries()) {
      for (const element of slideElementsFor(slide)) {
        result.push({ ...element, id: deckElementId(slide, position, element) });
        if (result.length > maxDeckAiTargets) return result;
      }
    }
    return result;
  }, [aiScopeMode, deckPanel, slides]);
  const maxTargets = aiScopeMode === 'deck' ? maxDeckAiTargets : maxAiTargets;
  const targets = visibleTargets(aiScopeMode, picked, elements, deckElements);
  const canRequest = canRequestEdit(model, targets, maxTargets);
  const pageScope = t({ en: 'Slide ' + (index + 1), zh: '第 ' + (index + 1) + ' 页' });
  const selectionScope = picked.length
    ? t({ en: picked.length + ' selected', zh: '已选 ' + picked.length + ' 项' })
    : pageScope;
  const deckScope = t({ en: 'Whole deck', zh: '整份文稿' });
  const aiScope = scopeLabelText(aiScopeMode, deckScope, selectionScope, pageScope);
  const scopeHint = scopeHintText({
    hasModel: Boolean(model),
    loadingModel,
    targetCount: targets.length,
    maxTargets,
    mode: aiScopeMode,
    t,
  });
  const label = t({ en: 'Add slide', zh: '新建幻灯片' });
  const picture = t({ en: 'Insert image', zh: '插入图片' });
  const editText = t({ en: 'Insert text box', zh: '插入文本框' });
  const addComment = t({ en: 'Add comment', zh: '添加评论' });
  const commentsLabel = t({ en: 'Comments', zh: '评论' });
  const sorterLabel = t({ en: 'Slide overview', zh: '幻灯片总览' });
  const zoomLabel = zoomLabelText(zoom, t);
  const notes = t({ en: 'Speaker notes', zh: '演讲者备注' });
  const count = slideCountLabel(slides.length, t);
  const layouts = {
    title: t({ en: 'Cover', zh: '封面' }),
    content: t({ en: 'Content', zh: '标题和正文' }),
    split: t({ en: 'Split', zh: '双栏' }),
  };
  useEffect(() => {
    rail.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [index, collapsed, selected]);

  function beginComment() {
    setCommentSlide(current.id);
    requestAnimationFrame(() =>
      commentsDock.current?.querySelector('textarea')?.focus({ preventScroll: true }),
    );
  }

  function closeComments() {
    setCommentSlide(undefined);
    setAiRequest(undefined);
    setAiBusy(false);
    setDeckPanel(false);
  }

  function select(id: string) {
    if (id === current.id) return;
    closeComments();
    setSelected(id);
    setAiScopeMode('auto');
  }

  function requestSlideEdit() {
    const text = aiDraft.trim();
    if (!canRequest || aiBusy || aiRequest || !text || aiForm.current?.hasAttribute('data-voice'))
      return;
    setDeckPanel(aiScopeMode === 'deck');
    setAiRequest({
      id: crypto.randomUUID(),
      instruction: text,
      elementIds: targets,
      scope: aiScopeMode === 'deck' ? 'deck' : 'slide',
    });
    setAiDraft('');
    setCommentSlide(current.id);
  }

  function write(deck: SlidesDocument) {
    if (tooLarge(deck)) return false;
    latest.current = deck;
    onChange(deck);
    return true;
  }

  function update(patch: Partial<StudioSlide>, id = current.id) {
    const deck = latest.current;
    return write({
      ...deck,
      slides: deck.slides.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    });
  }

  function applyElementChanges(changes: Change[], direction: 'before' | 'after') {
    if (!changes.length) return false;
    const deck = latest.current;
    const byPage = new Map(changes.map((change) => [change.id, change[direction]]));
    if (changes.some((change) => change[direction].length > 100)) {
      setError(t({ en: 'This slide already has 100 elements.', zh: '这页已达到 100 个元素。' }));
      return false;
    }
    return write({
      ...deck,
      slides: deck.slides.map((page) => {
        const next = byPage.get(page.id);
        return next ? slideWithElements(page, next) : page;
      }),
    });
  }

  function recordChanges(changes: Change[]) {
    if (!applyElementChanges(changes, 'after')) return false;
    setHistory((all) => ({ past: [...all.past, changes].slice(-24), future: [] }));
    return true;
  }

  function commitElements(next: SlideElement[], id = current.id) {
    const page = latest.current.slides.find((slide) => slide.id === id);
    return page ? recordChanges([{ id, before: slideElementsFor(page), after: next }]) : false;
  }

  function commitDeckElements(next: SlideElement[]) {
    const updated = new Map(next.map((element) => [element.id, element]));
    const original = new Map(deckElements.map((element) => [element.id, element]));
    const changes: Change[] = [];
    for (const [position, slide] of latest.current.slides.entries()) {
      const before = slideElementsFor(slide);
      const after = before.map((element) => {
        const id = deckElementId(slide, position, element);
        const replacement = updated.get(id);
        if (!replacement || replacement === original.get(id)) return element;
        return { ...replacement, id: element.id };
      });
      if (after.some((item, i) => item !== before[i]))
        changes.push({ id: slide.id, before, after });
    }
    return recordChanges(changes);
  }

  function restore(direction: 'undo' | 'redo') {
    const target = (direction === 'undo' ? history.past : history.future).at(-1);
    if (!target || !applyElementChanges(target, direction === 'undo' ? 'before' : 'after')) return;
    setHistory((all) =>
      direction === 'undo'
        ? { past: all.past.slice(0, -1), future: [...all.future, target] }
        : { past: [...all.past, target], future: all.future.slice(0, -1) },
    );
  }

  const restoreRef = useRef(restore);
  useLayoutEffect(() => {
    restoreRef.current = restore;
  });
  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (
        (!event.ctrlKey && !event.metaKey) ||
        event.key.toLowerCase() !== 'z' ||
        (event.target instanceof HTMLElement &&
          (event.target.isContentEditable || event.target.matches('textarea, input')))
      )
        return;
      event.preventDefault();
      restoreRef.current(event.shiftKey ? 'redo' : 'undo');
    };
    node.addEventListener('keydown', handleKeyDown);
    return () => node.removeEventListener('keydown', handleKeyDown);
  }, []);

  function insertText() {
    const next: SlideElement = {
      id: crypto.randomUUID(),
      kind: 'text',
      text: t({ en: 'Text box', zh: '文本框' }),
      x: 29,
      y: 36,
      w: 42,
      h: 15,
      fontSize: 31,
    };
    if (commitElements([...elements, next])) setPicked([next.id]);
  }

  function add(copy = false) {
    const slide: StudioSlide = {
      ...(copy
        ? { ...current, comments: undefined }
        : { layout: 'content', title: '', body: '', notes: '' }),
      id: crypto.randomUUID(),
    };
    const next = slides.slice();
    next.splice(index + 1, 0, slide);
    if (write({ ...value, slides: next })) select(slide.id);
  }

  function move(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || to >= slides.length) return;
    const next = slides.slice();
    next.splice(to, 0, ...next.splice(from, 1));
    if (write({ ...latest.current, slides: next })) select(next[to].id);
  }

  function remove() {
    const next = slides.filter((s) => s !== current);
    if (!write({ ...latest.current, slides: next })) return;
    const keep = (changes: Change[]) => changes.every((change) => change.id !== current.id);
    setHistory((all) => ({ past: all.past.filter(keep), future: all.future.filter(keep) }));
    select(next[Math.min(index, next.length - 1)].id);
  }

  function tooLarge(deck: SlidesDocument) {
    if (JSON.stringify(deck).length <= 3_000_000) return false;
    setError(
      t({
        en: 'This deck exceeds 3 MB. Remove an image first.',
        zh: '演示文稿超过 3 MB，请先移除部分图片。',
      }),
    );
    return true;
  }

  async function insert(file: File) {
    setReading(true);
    setError('');
    const image = await slideImage(file).catch(() => undefined);
    setReading(false);
    if (!image) {
      setError(
        t({
          en: 'Choose a valid PNG, JPEG or WebP under 20 MB.',
          zh: '请选择不超过 20 MB 的有效 PNG、JPEG 或 WebP 图片。',
        }),
      );
      return;
    }
    const page = latest.current.slides.find((s) => s.id === current.id);
    if (!page) return;
    const inserted: SlideElement = {
      id: crypto.randomUUID(),
      kind: 'image',
      src: image,
      alt: file.name,
      fit: 'contain',
      x: 28,
      y: 21,
      w: 44,
      h: 58,
    };
    if (commitElements([...slideElementsFor(page), inserted], current.id)) {
      setSelection({ slideId: current.id, ids: [inserted.id] });
    }
  }

  function insertSlides(text: string) {
    const additions = text
      .trim()
      .split(/^---[ \t]*\r?$/m)
      .map((part) => part.trim())
      .filter(Boolean)
      .map((section, i): StudioSlide => {
        const [title, ...lines] = section.split(/\r?\n/);
        return {
          id: crypto.randomUUID(),
          title: title.replace(/^#+\s*/, ''),
          body: lines.join('\n').trim(),
          layout: i === 0 && lines.length < 3 ? 'title' : 'content',
          notes: '',
        };
      });
    if (!additions.length) return;
    const deck = latest.current;
    const next = deck.slides.slice();
    const blank =
      next.length === 1 &&
      !current.elements?.length &&
      !current.comments?.length &&
      !current.body &&
      !current.image &&
      !current.notes &&
      (!current.title || current.title === t({ en: 'Title slide', zh: '封面' }));
    next.splice(blank ? 0 : index + 1, blank ? 1 : 0, ...additions);
    if (write({ ...deck, slides: next })) select(additions[0].id);
  }

  const palette = palettes[value.theme ?? 'paper'];
  return (
    <div
      className={styles.editor}
      style={
        {
          '--slide-paper': '#' + palette.background,
          '--slide-ink': '#' + palette.ink,
        } as CSSProperties
      }
    >
      <header className={styles.toolbar}>
        <div className={styles.toolDocument}>{documentControls}</div>
        <fieldset
          className={styles.toolCenter}
          aria-label={t({ en: 'Slide editing controls', zh: '幻灯片编辑工具' })}
        >
          <IconButton compact tooltip={label} label={label} onClick={() => add()}>
            <PlusIcon size={18} />
          </IconButton>
          <IconButton compact tooltip={editText} label={editText} onClick={insertText}>
            <TextIcon size={18} />
          </IconButton>
          <IconButton
            compact
            tooltip={picture}
            label={picture}
            isPending={reading}
            onClick={() => imageInput.current?.click()}
          >
            <ImageIcon size={18} />
          </IconButton>
          <HeroButton
            variant="ghost"
            type="button"
            className={styles.addCommentButton}
            onPress={beginComment}
            aria-label={addComment}
          >
            <ChatIcon size={17} />
            <span>{addComment}</span>
          </HeroButton>
          <input
            hidden
            type="file"
            ref={imageInput}
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void insert(file);
            }}
          />

          <Menu position="bottom-start" offset={7}>
            <Menu.Target>
              <IconButton compact label={t({ en: 'Slide actions', zh: '幻灯片操作' })}>
                <EllipsisIcon size={17} />
              </IconButton>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item
                leftSection={<UndoIcon size={16} />}
                disabled={!history.past.length}
                onClick={() => restore('undo')}
              >
                {t({ en: 'Undo element edit', zh: '撤销元素编辑' })}
              </Menu.Item>
              <Menu.Item
                leftSection={<UndoIcon size={16} className={styles.redoIcon} />}
                disabled={!history.future.length}
                onClick={() => restore('redo')}
              >
                {t({ en: 'Redo element edit', zh: '重做元素编辑' })}
              </Menu.Item>
              <Menu.Divider />
              {!current.elements && (
                <>
                  <Menu.Label>{t({ en: 'Slide layout', zh: '幻灯片版式' })}</Menu.Label>
                  {(Object.keys(layouts) as StudioSlide['layout'][]).map((layout) => (
                    <Menu.Item
                      key={layout}
                      rightSection={current.layout === layout && <CheckIcon size={16} />}
                      onClick={() => update({ layout })}
                    >
                      {layouts[layout]}
                    </Menu.Item>
                  ))}
                  <Menu.Divider />
                </>
              )}
              <Menu.Item leftSection={<CopyIcon size={16} />} onClick={() => add(true)}>
                {t({ en: 'Duplicate slide', zh: '复制幻灯片' })}
              </Menu.Item>
              <Menu.Item
                leftSection={<ArrowDownIcon size={16} className={styles.upIcon} />}
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
              >
                {t({ en: 'Move up', zh: '上移' })}
              </Menu.Item>
              <Menu.Item
                leftSection={<ArrowDownIcon size={16} />}
                disabled={index === slides.length - 1}
                onClick={() => move(index, index + 1)}
              >
                {t({ en: 'Move down', zh: '下移' })}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                leftSection={<TrashIcon size={16} />}
                color="red"
                disabled={slides.length === 1}
                onClick={remove}
              >
                {t({ en: 'Delete slide', zh: '删除幻灯片' })}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </fieldset>
        <div className={styles.toolEnd}>
          <div className={styles.smallPill}>
            <Menu position="bottom-end" offset={8}>
              <Menu.Target>
                <IconButton compact label={t({ en: 'Theme', zh: '主题' })}>
                  <DisplayIcon size={18} />
                </IconButton>
              </Menu.Target>
              <Menu.Dropdown>
                {(['paper', 'ocean', 'sage', 'ink'] as const).map((theme) => (
                  <Menu.Item
                    key={theme}
                    leftSection={
                      <span
                        className={styles.themeDot}
                        style={{ background: '#' + palettes[theme].background }}
                      />
                    }
                    rightSection={(value.theme ?? 'paper') === theme && <CheckIcon size={16} />}
                    onClick={() => write({ ...latest.current, theme })}
                  >
                    {t(
                      {
                        paper: { en: 'Parchment', zh: '暖白纸张' },
                        ocean: { en: 'Midnight', zh: '午夜深蓝' },
                        sage: { en: 'Sage', zh: '鼠尾草绿' },
                        ink: { en: 'Ink', zh: '极简墨色' },
                      }[theme],
                    )}
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
            <IconButton
              compact
              label={commentsLabel}
              aria-expanded={commentsOpen}
              data-selected={commentsOpen || undefined}
              onClick={() => (commentsOpen ? closeComments() : setCommentSlide(current.id))}
            >
              <ChatIcon size={18} />
            </IconButton>
          </div>
          <div className={styles.smallPill}>
            <Menu position="bottom-end" offset={8}>
              <Menu.Target>
                <button
                  type="button"
                  className={styles.zoomControl}
                  aria-label={t({ en: 'Canvas zoom', zh: '画布缩放' })}
                >
                  <span>{zoomLabel}</span>
                  <ChevronDownIcon size={13} />
                </button>
              </Menu.Target>
              <Menu.Dropdown>
                {['fit', '75', '100', '125', '150'].map((amount) => (
                  <Menu.Item
                    key={amount}
                    rightSection={zoom === amount && <CheckIcon size={16} />}
                    onClick={() => setZoom(amount)}
                  >
                    {amount === 'fit' ? t({ en: 'Fit to window', zh: '适应窗口' }) : amount + '%'}
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
            <Menu position="bottom-end" offset={8}>
              <Menu.Target>
                <HeroButton
                  variant="secondary"
                  size="sm"
                  aria-label={t({ en: 'Present', zh: '演示' })}
                >
                  <PlayIcon size={17} />
                  <span className={styles.playText}>{t({ en: 'Present', zh: '演示' })}</span>
                </HeroButton>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item
                  leftSection={<PlayIcon size={16} />}
                  onClick={() => setPresenting('plain')}
                >
                  {t({ en: 'Start presentation', zh: '开始演示' })}
                </Menu.Item>
                <Menu.Item
                  leftSection={<FileTextIcon size={16} />}
                  onClick={() => setPresenting('notes')}
                >
                  {t({ en: 'Present with notes', zh: '演示并显示备注' })}
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </div>
          <IconButton
            compact
            className={styles.sorterButton}
            label={sorterLabel}
            onClick={() => setSorterOpen(true)}
          >
            <MoreAppsIcon size={18} />
          </IconButton>
          {fileControls}
        </div>
      </header>
      {error && (
        <div className={styles.error} role="alert">
          {error}
          <IconButton compact label={t({ en: 'Dismiss', zh: '关闭' })} onClick={() => setError('')}>
            <XmarkIcon size={16} />
          </IconButton>
        </div>
      )}
      <div className={styles.workspace}>
        {collapsed && (
          <IconButton
            compact
            className={styles.showRail}
            label={t({ en: 'Show thumbnails', zh: '显示缩略图' })}
            onClick={() => setCollapsed(false)}
          >
            <SidebarIcon size={17} />
          </IconButton>
        )}
        {!collapsed && (
          <aside className={styles.rail} aria-label={count}>
            <div className={styles.railHeader}>
              <span className={styles.count}>{count}</span>
              <IconButton
                compact
                label={t({ en: 'Hide thumbnails', zh: '隐藏缩略图' })}
                onClick={() => setCollapsed(true)}
              >
                <SidebarCollapseIcon size={16} />
              </IconButton>
            </div>
            <div ref={rail} className={styles.thumbnails}>
              {slides.map((slide, position) => (
                <HeroButton
                  variant="ghost"
                  type="button"
                  key={slide.id}
                  className={styles.thumb}
                  aria-current={index === position ? 'page' : undefined}
                  aria-label={
                    t({ en: 'Slide ' + (position + 1), zh: '第 ' + (position + 1) + ' 页' }) +
                    ' · ' +
                    slide.title
                  }
                  onPress={() => select(slide.id)}
                  render={(attributes) => (
                    <button
                      {...attributes}
                      draggable
                      onKeyDown={(event) =>
                        handleRailKeyDown(event, rail.current, slides, select)
                      }
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData('application/x-socrates-slide', slide.id);
                      }}
                      onDragOver={(event) => {
                        if (event.dataTransfer.types.includes('application/x-socrates-slide'))
                          event.preventDefault();
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        const id = event.dataTransfer.getData('application/x-socrates-slide');
                        move(
                          slides.findIndex((candidate) => candidate.id === id),
                          position,
                        );
                      }}
                    />
                  )}
                >
                  <span>{position + 1}</span>
                  <div className={styles.preview} aria-hidden>
                    <SlideCanvas elements={slideElementsFor(slide)} readOnly />
                  </div>
                </HeroButton>
              ))}
            </div>
            <HeroButton
              variant="ghost"
              isIconOnly
              type="button"
              className={styles.add}
              aria-label={label}
              onPress={() => add()}
            >
              <PlusIcon size={19} />
            </HeroButton>
          </aside>
        )}
        <div ref={stage} className={styles.stage}>
          <div className={styles.viewport} data-zoom={zoom === 'fit' ? undefined : zoom}>
            <div
              key={current.id}
              className={styles.canvas}
              style={{ '--slide-zoom': zoom === 'fit' ? 1 : Number(zoom) / 100 } as CSSProperties}
            >
              <SlideCanvas
                elements={elements}
                selectedIds={picked}
                onSelectionChange={setPicked}
                onChange={commitElements}
                onComment={beginComment}
                onAskAi={() => {
                  setAiScopeMode('auto');
                  aiInput.current?.focus();
                }}
              />
            </div>
          </div>
          <div className={styles.footer}>
            <IconButton
              compact
              isDisabled={!index}
              label={t({ en: 'Previous slide', zh: '上一页' })}
              onClick={() => select(slides[index - 1].id)}
            >
              <ChevronLeftIcon size={17} />
            </IconButton>
            <span aria-live="polite">
              {index + 1} / {slides.length}
            </span>
            <IconButton
              compact
              isDisabled={index === slides.length - 1}
              label={t({ en: 'Next slide', zh: '下一页' })}
              onClick={() => select(slides[index + 1].id)}
            >
              <ChevronRightIcon size={17} />
            </IconButton>
            <HeroButton
              variant="ghost"
              type="button"
              aria-expanded={notesOpen}
              onPress={() => setNotesOpen(!notesOpen)}
            >
              <FileTextIcon size={16} />
              {notes}
            </HeroButton>
          </div>
          {notesOpen && (
            <textarea
              key={current.id}
              className={styles.notes}
              aria-label={notes}
              placeholder={notes}
              value={current.notes}
              onChange={(e) => update({ notes: e.currentTarget.value })}
            />
          )}
        </div>
        {commentsOpen && (
          <div ref={commentsDock} className={styles.commentDock}>
            <SlideComments
              key={current.id}
              elements={elements}
              selectedIds={picked}
              comments={current.comments ?? []}
              deckElements={deckElements}
              onCommentsChange={(comments) => update({ comments })}
              onApply={(next) => commitElements(next)}
              onApplyDeck={commitDeckElements}
              onSelect={setPicked}
              onClose={closeComments}
              requestedEdit={aiRequest}
              onBusyChange={setAiBusy}
              onRequestHandled={(id) =>
                setAiRequest((pending) => (pending?.id === id ? undefined : pending))
              }
            />
          </div>
        )}
      </div>
      <div className={styles.aiDock}>
        <form
          ref={aiForm}
          className={styles.aiComposer}
          aria-label={t({ en: 'AI slide editor', zh: 'AI 幻灯片编辑' })}
          onSubmit={(event) => {
            event.preventDefault();
            requestSlideEdit();
          }}
        >
          <Popover position="top-start" offset={9}>
            <Popover.Target>
              <IconButton
                compact
                type="button"
                label={t({ en: 'More AI slide tools', zh: '更多 AI 幻灯片工具' })}
              >
                <PlusIcon size={18} />
              </IconButton>
            </Popover.Target>
            <Popover.Dropdown className={styles.aiTools}>
              <WritingAssistant
                format="slides"
                capture={() => ({ text: '', apply: insertSlides })}
              />
              <WritingAssistant
                format="notes"
                capture={() => ({
                  text: current.title + '\n' + current.body,
                  apply: (text) => {
                    update({ notes: text });
                    setNotesOpen(true);
                  },
                })}
              />
            </Popover.Dropdown>
          </Popover>
          <textarea
            ref={aiInput}
            rows={1}
            value={aiDraft}
            maxLength={maxCommentLength}
            aria-label={t({ en: 'Ask AI about these slides', zh: '让 AI 修改幻灯片' })}
            placeholder={t({ en: 'Ask AI to edit…', zh: '让 AI 修改…' })}
            onChange={(event) => setAiDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (
                event.key !== 'Enter' ||
                event.shiftKey ||
                event.nativeEvent.isComposing
              )
                return;
              event.preventDefault();
              requestSlideEdit();
            }}
          />
          <Menu position="top-end" offset={10}>
            <Menu.Target>
              <button
                type="button"
                className={styles.aiScope}
                title={scopeHint || aiScope}
                aria-label={t({ en: 'AI target: ', zh: 'AI 修改范围：' }) + aiScope}
              >
                <span>{aiScope}</span>
                <SlidersIcon size={15} />
              </button>
            </Menu.Target>
            <Menu.Dropdown>
              {picked.length > 0 && (
                <Menu.Item
                  rightSection={aiScopeMode === 'auto' && <CheckIcon size={15} />}
                  onClick={() => setAiScopeMode('auto')}
                >
                  {selectionScope}
                </Menu.Item>
              )}
              <Menu.Item
                rightSection={
                  (aiScopeMode === 'page' || (aiScopeMode === 'auto' && !picked.length)) && (
                    <CheckIcon size={15} />
                  )
                }
                onClick={() => setAiScopeMode('page')}
              >
                {pageScope}
              </Menu.Item>
              <Menu.Item
                rightSection={aiScopeMode === 'deck' && <CheckIcon size={15} />}
                onClick={() => setAiScopeMode('deck')}
              >
                {deckScope}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
          <div className={styles.dictation}>
            <DictationButton key={current.id} composer={aiForm} />
          </div>
          <HeroButton
            size="lg"
            type="submit"
            isIconOnly
            className={styles.aiSend}
            aria-label={t({ en: 'Ask AI to edit', zh: '发送 AI 修改指令' })}
            isPending={aiBusy || Boolean(aiRequest)}
            isDisabled={!canRequest || !aiDraft.trim() || aiBusy || Boolean(aiRequest)}
          >
            {aiBusy || Boolean(aiRequest) ? <HeroSpinner size="sm" color="current" /> : null}
            <SendIcon size={19} />
          </HeroButton>
        </form>
        {scopeHint && <p className={styles.aiHint}>{scopeHint}</p>}
      </div>
      <Modal
        opened={sorterOpen}
        onClose={() => setSorterOpen(false)}
        title={sorterLabel}
        size="xl"
        centered
        classNames={{ content: styles.sorterContent }}
      >
        <div className={styles.sorterGrid} aria-label={sorterLabel}>
          {slides.map((slide, position) => (
            <div
              className={styles.sorterCard}
              key={slide.id}
              data-current={slide.id === current.id || undefined}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes('application/x-socrates-slide'))
                  event.preventDefault();
              }}
              onDrop={(event) => {
                const id = event.dataTransfer.getData('application/x-socrates-slide');
                if (!id) return;
                event.preventDefault();
                move(
                  slides.findIndex((item) => item.id === id),
                  position,
                );
              }}
            >
              <HeroButton
                variant="ghost"
                type="button"
                className={styles.sorterThumb}
                style={
                  {
                    background: '#' + palette.background,
                    '--slide-ink': '#' + palette.ink,
                  } as CSSProperties
                }
                aria-current={slide.id === current.id ? 'page' : undefined}
                aria-label={
                  t({
                    en: 'Open slide ' + (position + 1),
                    zh: '打开第 ' + (position + 1) + ' 页',
                  }) +
                  ' · ' +
                  slide.title
                }
                render={(attributes) => (
                  <button
                    {...attributes}
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('application/x-socrates-slide', slide.id);
                    }}
                  />
                )}
                onPress={() => {
                  select(slide.id);
                  setSorterOpen(false);
                }}
              >
                <SlideCanvas elements={slideElementsFor(slide)} readOnly />
              </HeroButton>
              <div className={styles.sorterMeta}>
                <span>
                  {position + 1}
                  {slide.title && ' · ' + slide.title.replace(/\s+/g, ' ')}
                </span>
                <IconButton
                  compact
                  isDisabled={position === 0}
                  label={t({ en: 'Move slide up', zh: '向前移动幻灯片' })}
                  onClick={() => move(position, position - 1)}
                >
                  <ArrowDownIcon size={15} className={styles.upIcon} />
                </IconButton>
                <IconButton
                  compact
                  isDisabled={position === slides.length - 1}
                  label={t({ en: 'Move slide down', zh: '向后移动幻灯片' })}
                  onClick={() => move(position, position + 1)}
                >
                  <ArrowDownIcon size={15} />
                </IconButton>
              </div>
            </div>
          ))}
        </div>
      </Modal>
      {presenting && (
        <Presenter
          value={value}
          start={index}
          withNotes={presenting === 'notes'}
          close={(position) => {
            setPresenting(undefined);
            select(slides[position].id);
          }}
        />
      )}
    </div>
  );
}
