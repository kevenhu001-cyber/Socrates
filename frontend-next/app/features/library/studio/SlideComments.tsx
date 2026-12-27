import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';

import { Textarea } from '../../../ui/Fields';

import { type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api';
import { useLanguage } from '../../../lib/language';
import { IconButton } from '../../../ui/IconButton';
import {
  BulbIcon,
  ChatIcon,
  CheckIcon,
  ImageIcon,
  TextIcon,
  TrashIcon,
  UndoIcon,
  XmarkIcon,
} from '../../../ui/icons';
import { useModels } from '../../chat/models';
import {
  maxAiTargets,
  maxDeckAiTargets,
  maxCommentLength,
  parseSlideEdits,
  slideEditPrompt,
  slideEditValue,
  slideTargetMatches,
  type DirectSlideEditRequest,
  type SlideEdit,
  type SlideEditField,
  type SlideEditTarget,
} from './slideAi';
import { normalizeSlideFont, slideFonts } from './slideFonts';
import type { SlideComment, SlideElement } from './studioTypes';
import styles from './slideComments.module.css';

type Props = {
  elements: readonly SlideElement[];
  deckElements?: readonly SlideElement[];
  selectedIds: readonly string[];
  comments: readonly SlideComment[];
  onCommentsChange: (comments: SlideComment[]) => void | boolean;
  onApply: (next: SlideElement[]) => void | boolean;
  onApplyDeck?: (next: SlideElement[]) => void | boolean;
  onSelect?: (ids: string[]) => void;
  requestedEdit?: DirectSlideEditRequest;
  onRequestHandled?: (id: string) => void;
  onBusyChange?: (busy: boolean) => void;
  onClose: () => void;
};

const fieldLabels = {
  text: { en: 'Text', zh: '文案' },
  alt: { en: 'Alt text', zh: '替代文字' },
  x: { en: 'Left', zh: '横向位置' },
  y: { en: 'Top', zh: '纵向位置' },
  w: { en: 'Width', zh: '宽度' },
  h: { en: 'Height', zh: '高度' },
  fontSize: { en: 'Font size', zh: '字号' },
  fontFace: { en: 'Font family', zh: '字体' },
  color: { en: 'Color', zh: '颜色' },
  bold: { en: 'Bold', zh: '粗体' },
  italic: { en: 'Italic', zh: '斜体' },
  align: { en: 'Alignment', zh: '对齐' },
  fit: { en: 'Image fit', zh: '图片填充' },
} as const;

type EditRequest = DirectSlideEditRequest & { source: SlideEditTarget['source'] };
type Proposal = { target: SlideEditTarget; edits: SlideEdit[] };
type Operation = { controller: AbortController; target: SlideEditTarget };
type Feedback = { error?: boolean; text: string };
type Translate = ReturnType<typeof useLanguage>;
type Localized = { en: string; zh: string };
type Latest = {
  elements: readonly SlideElement[];
  deckElements: readonly SlideElement[];
  comments: readonly SlideComment[];
};
type TargetResult = { target: SlideEditTarget; deck: boolean } | { feedback: Feedback };
const emptyElements: readonly SlideElement[] = [];

const onLabel: Localized = { en: 'On', zh: '开启' };
const offLabel: Localized = { en: 'Off', zh: '关闭' };
const notSetLabel: Localized = { en: 'Not set', zh: '未设置' };
const enumLabels: Partial<Record<SlideEditField, Record<string, Localized>>> = {
  align: {
    left: { en: 'Left', zh: '左对齐' },
    center: { en: 'Center', zh: '居中' },
    right: { en: 'Right', zh: '右对齐' },
  },
  fit: {
    cover: { en: 'Fill', zh: '裁切填满' },
    contain: { en: 'Fit', zh: '完整显示' },
  },
};

function elementLabel(element: SlideElement, index: number, t: Translate, fromDeck = false) {
  const fallback =
    element.kind === 'image' ? t({ en: 'Image', zh: '图片' }) : t({ en: 'Text box', zh: '文本框' });
  const text = (element.kind === 'text' ? element.text : element.alt)?.trim().replace(/\s+/g, ' ');
  const page = fromDeck ? /^p([1-9]\d*):/.exec(element.id)?.[1] : undefined;
  return (
    (page ? t({ en: `Slide ${page} · `, zh: `第 ${page} 页 · ` }) : index + 1 + '. ') +
    (text || fallback)
  );
}

function fontFaceLabel(value: unknown, t: Translate): string {
  const font = slideFonts.find((item) => item.face === normalizeSlideFont(value));
  if (font) return t(font.label);
  if (!value) return t({ en: 'Default', zh: '默认字体' });
  return typeof value === 'string' ? value : t(notSetLabel);
}

function valueLabel(part: SlideElement, field: SlideEditField, t: Translate): string {
  const value = slideEditValue(part, field);
  if (typeof value === 'number') {
    const unit = field === 'fontSize' ? ' pt' : '%';
    return String(Math.round(value * 100) / 100) + unit;
  }
  if (field === 'bold' || field === 'italic') return t(value ? onLabel : offLabel);
  const enumMap = enumLabels[field];
  if (enumMap) return t(enumMap[String(value)] ?? notSetLabel);
  if (field === 'fontFace') return fontFaceLabel(value, t);
  if (field === 'color' && value) return `#${value}`;
  return typeof value === 'string' && value ? value : t(notSetLabel);
}

function requestDeck(request: EditRequest): boolean {
  return request.source === 'direct' && request.scope === 'deck';
}

function resolveTargets(
  request: EditRequest,
  sourceElements: readonly SlideElement[],
): SlideElement[] {
  return request.elementIds
    .map((id) => sourceElements.find((element) => element.id === id))
    .filter((element): element is SlideElement => Boolean(element));
}

function requestProblem(
  request: EditRequest,
  targets: readonly SlideElement[],
  limit: number,
): boolean {
  return (
    !request.instruction.trim() ||
    request.instruction.length > maxCommentLength ||
    !targets.length ||
    targets.length > limit ||
    targets.length !== request.elementIds.length ||
    new Set(request.elementIds).size !== targets.length
  );
}

function validateEditRequest(
  request: EditRequest,
  deckEditable: boolean,
  latest: Latest,
  t: Translate,
  staleText: string,
): TargetResult {
  const deck = requestDeck(request);
  if (deck && !deckEditable) {
    return {
      feedback: {
        error: true,
        text: t({
          en: 'Whole-deck editing is unavailable here.',
          zh: '这里不能修改整份演示文稿。',
        }),
      },
    };
  }
  const limit = deck ? maxDeckAiTargets : maxAiTargets;
  const sourceElements = deck ? latest.deckElements : latest.elements;
  const targets = resolveTargets(request, sourceElements);
  if (requestProblem(request, targets, limit)) {
    return {
      feedback: {
        error: true,
        text: t({
          en: `The edit needs 1–${limit} existing objects.`,
          zh: `本次修改需要 1–${limit} 个现有对象。`,
        }),
      },
    };
  }
  const target: SlideEditTarget = {
    id: request.id,
    source: request.source,
    scope: deck ? 'deck' : 'slide',
    instruction: request.instruction,
    elements: targets.map((item) => ({ ...item })),
  };
  if (!slideTargetMatches(target, sourceElements, latest.comments)) {
    return { feedback: { error: true, text: staleText } };
  }
  return { target, deck };
}

async function fetchEdits(
  target: SlideEditTarget,
  deck: boolean,
  providerId: string,
  signal: AbortSignal,
): Promise<SlideEdit[] | null> {
  const result = await api<{ content: unknown }>('/api/v2/chat', {
    method: 'POST',
    signal,
    body: JSON.stringify({
      providerId,
      mode: 'chat',
      ephemeral: true,
      webSearch: false,
      max_tokens: deck ? 5000 : 2400,
      messages: [{ role: 'user', content: slideEditPrompt(target) }],
    }),
  });
  return typeof result.content === 'string'
    ? parseSlideEdits(result.content, target.elements)
    : null;
}

function ProposalDiff({
  edits,
  elements,
  t,
  fromDeck,
}: Readonly<{
  edits: readonly SlideEdit[];
  elements: readonly SlideElement[];
  t: Translate;
  fromDeck: boolean;
}>) {
  return (
    <div className={styles.diff}>
      {edits.map((edit) => (
        <article key={edit.before.id} className={styles.diffObject}>
          <h4>
            {elementLabel(
              edit.before,
              elements.findIndex((item) => item.id === edit.before.id),
              t,
              fromDeck,
            )}
          </h4>
          <dl>
            {edit.fields.map((field) => (
              <div className={styles.delta} key={field}>
                <dt>{t(fieldLabels[field])}</dt>
                <dd>
                  <span className={styles.before}>
                    <span className="sr-only">{t({ en: 'Before: ', zh: '修改前：' })}</span>
                    {valueLabel(edit.before, field, t)}
                  </span>
                  <span className={styles.after}>
                    <span className="sr-only">{t({ en: 'After: ', zh: '修改后：' })}</span>
                    {valueLabel(edit.after, field, t)}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </article>
      ))}
    </div>
  );
}

function DirectRequestPanel({
  direct,
  busy,
  notice,
  review,
  onCancel,
  t,
}: Readonly<{
  direct: DirectSlideEditRequest;
  busy: string | null;
  notice: ReactNode;
  review: ReactNode;
  onCancel: () => void;
  t: Translate;
}>) {
  const running = busy === direct.id;
  const scopeLabel =
    direct.scope === 'deck'
      ? t({
          en: `Whole deck · ${direct.elementIds.length} objects`,
          zh: `整份演示文稿 · ${direct.elementIds.length} 个对象`,
        })
      : t({
          en: `Scope: ${direct.elementIds.length} objects`,
          zh: `范围：${direct.elementIds.length} 个指定对象`,
        });
  return (
    <section className={styles.direct} aria-label={t({ en: 'AI edit request', zh: 'AI 修改指令' })}>
      <p>{direct.instruction}</p>
      <div className={styles.directScope}>
        <span className={styles.count}>{scopeLabel}</span>
        {running && (
          <HeroButton variant="ghost" size="sm" type="button" onPress={onCancel}>
            {t({ en: 'Cancel', zh: '取消' })}
          </HeroButton>
        )}
      </div>
      {running && (
        <output className={styles.count}>
          {t({ en: 'Preparing a suggestion…', zh: '正在生成修改建议…' })}
        </output>
      )}
      {notice}
      {review}
    </section>
  );
}

function SlideCommentForm({
  elements,
  labels,
  selectedIds,
  selection,
  selectionLabel,
  draft,
  onDraftChange,
  onSubmit,
  onSelect,
  t,
}: Readonly<{
  elements: readonly SlideElement[];
  labels: ReadonlyMap<string, string>;
  selectedIds: readonly string[];
  selection: ReadonlySet<string>;
  selectionLabel: string;
  draft: string;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
  onSelect?: (ids: string[]) => void;
  t: Translate;
}>) {
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      {elements.length > 0 && onSelect ? (
        <details className={styles.picker}>
          <summary>{selectionLabel}</summary>
          <fieldset
            className={styles.targets}
            aria-label={t({ en: 'Comment targets', zh: '批注对象' })}
          >
            {elements.map((element) => (
              <button
                key={element.id}
                type="button"
                className={styles.chip}
                aria-pressed={selection.has(element.id)}
                title={labels.get(element.id)}
                onClick={() =>
                  onSelect(
                    selection.has(element.id)
                      ? selectedIds.filter((id) => id !== element.id)
                      : [...selectedIds, element.id],
                  )
                }
              >
                {element.kind === 'image' ? <ImageIcon size={14} /> : <TextIcon size={14} />}
                <span>{labels.get(element.id)}</span>
                {selection.has(element.id) && <CheckIcon size={13} />}
              </button>
            ))}
          </fieldset>
        </details>
      ) : (
        <div className={styles.count}>{selectionLabel}</div>
      )}
      <Textarea
        aria-label={t({ en: 'New comment', zh: '新建批注' })}
        placeholder={t({ en: 'What should change?', zh: '写一条批注…' })}
        value={draft}
        onChange={(event) => onDraftChange(event.currentTarget.value)}
        maxLength={maxCommentLength}
        autosize
        minRows={2}
        maxRows={5}
      />
      <div className={styles.actions}>
        <HeroButton variant="secondary" size="sm" type="submit" isDisabled={!draft.trim()}>
          {t({ en: 'Add comment', zh: '添加批注' })}
        </HeroButton>
      </div>
    </form>
  );
}

function CommentListItem({
  comment,
  labels,
  busy,
  pending,
  modelReady,
  proposal,
  review,
  onSelect,
  onSuggest,
  onCancel,
  onUpdate,
  t,
}: Readonly<{
  comment: SlideComment;
  labels: ReadonlyMap<string, string>;
  busy: string | null;
  pending: boolean;
  modelReady: boolean;
  proposal: Proposal | null;
  review: ReactNode;
  onSelect?: (ids: string[]) => void;
  onSuggest: (comment: SlideComment) => void;
  onCancel: () => void;
  onUpdate: (id: string, operation: 'delete' | 'resolve') => void;
  t: Translate;
}>) {
  const currentTargets = comment.elementIds.filter((id) => labels.has(id));
  const missing = currentTargets.length !== comment.elementIds.length;
  const enough =
    currentTargets.length > 0 && currentTargets.length <= maxAiTargets && !missing;
  let reason = '';
  if (missing) {
    reason = t({ en: 'A target was removed.', zh: '部分对象已删除。' });
  } else if (currentTargets.length > maxAiTargets) {
    reason = t({
      en: `Choose up to ${maxAiTargets} objects for AI.`,
      zh: `AI 每次最多处理 ${maxAiTargets} 个对象。`,
    });
  }
  const running = busy === comment.id;
  const showReview =
    proposal?.target.source === 'comment' && proposal.target.id === comment.id;
  return (
    <li className={styles.comment} data-resolved={comment.resolved || undefined}>
      <p>{comment.text}</p>
      <div className={styles.commentTargets}>
        {currentTargets.length ? (
          currentTargets.map((id) =>
            onSelect ? (
              <button
                key={id}
                type="button"
                className={styles.chip}
                title={labels.get(id)}
                onClick={() => onSelect([id])}
              >
                <span>{labels.get(id)}</span>
              </button>
            ) : (
              <span key={id} className={styles.chip}>
                {labels.get(id)}
              </span>
            ),
          )
        ) : (
          <span className={styles.count}>{t({ en: 'Slide comment', zh: '本页批注' })}</span>
        )}
      </div>
      {reason && <div className={styles.count}>{reason}</div>}
      <div className={styles.commentActions}>
        {!comment.resolved && enough && (
          <HeroButton
            variant="ghost"
            size="sm"
            type="button"
            isDisabled={pending || !modelReady || (!!busy && !running)}
            isPending={running}
            onPress={() => onSuggest(comment)}
          >
            {running ? <HeroSpinner size="sm" color="current" /> : null}
            <BulbIcon size={15} />
            {t({ en: 'Suggest edits', zh: 'AI 建议修改' })}
          </HeroButton>
        )}
        {running && (
          <HeroButton variant="ghost" size="sm" type="button" onPress={onCancel}>
            {t({ en: 'Cancel', zh: '取消' })}
          </HeroButton>
        )}
        <div className={styles.commentEnd}>
          <IconButton
            compact
            type="button"
            tooltip={
              comment.resolved
                ? t({ en: 'Reopen', zh: '重新打开' })
                : t({ en: 'Resolve', zh: '标为已解决' })
            }
            label={
              comment.resolved
                ? t({ en: 'Reopen comment', zh: '重新打开批注' })
                : t({ en: 'Resolve comment', zh: '标为已解决' })
            }
            onClick={() => onUpdate(comment.id, 'resolve')}
          >
            {comment.resolved ? <UndoIcon size={15} /> : <CheckIcon size={15} />}
          </IconButton>
          <IconButton
            compact
            type="button"
            tooltip={t({ en: 'Delete', zh: '删除' })}
            label={t({ en: 'Delete comment', zh: '删除批注' })}
            onClick={() => onUpdate(comment.id, 'delete')}
          >
            <TrashIcon size={15} />
          </IconButton>
        </div>
      </div>
      {showReview && review}
    </li>
  );
}

function CommentsFooter({
  modelLabel,
  pending,
  t,
}: Readonly<{ modelLabel?: string; pending: boolean; t: Translate }>) {
  let text: string;
  if (modelLabel) {
    text = t({
      en: `${modelLabel} uses the request and selected object metadata. Image pixels stay local.`,
      zh: `${modelLabel} 仅处理本次请求和所选对象的文字、布局与样式，不发送图片原件。`,
    });
  } else if (pending) {
    text = t({ en: 'Loading model…', zh: '正在加载模型…' });
  } else {
    text = t({
      en: 'Configure a model in Settings to request edits.',
      zh: '在设置中配置模型后，可请求 AI 修改。',
    });
  }
  return <footer className={styles.footer}>{text}</footer>;
}

export function SlideComments({
  elements,
  deckElements = emptyElements,
  selectedIds,
  comments,
  onCommentsChange,
  onApply,
  onApplyDeck,
  onSelect,
  onClose,
  requestedEdit,
  onRequestHandled,
  onBusyChange,
}: Readonly<Props>) {
  const t = useLanguage();
  const { model, pending } = useModels();
  const providerId = model?.id;
  const deckEditable = Boolean(onApplyDeck);
  const headingId = useId();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [direct, setDirect] = useState<DirectSlideEditRequest | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const active = useRef<Operation | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const handledRequests = useRef(new Set<string>());
  const notifyBusy = useRef(onBusyChange);
  const setRequestBusy = useCallback((id: string | null) => {
    setBusy(id);
    notifyBusy.current?.(id !== null);
  }, []);
  useLayoutEffect(() => {
    notifyBusy.current = onBusyChange;
  }, [onBusyChange]);
  const latest = useRef({ elements, deckElements, comments });
  const selection = new Set(selectedIds);
  const selected = elements.filter((element) => selection.has(element.id));
  const labels = new Map(
    elements.map((element, index) => [element.id, elementLabel(element, index, t)]),
  );
  const staleText = t({
    en: 'The target changed. Generate a new suggestion to keep your latest edits.',
    zh: '目标已变化。请重新生成建议，以免覆盖最新改动。',
  });
  const deckPreview = proposal?.target.scope === 'deck';
  const previewElements = deckPreview ? deckElements : elements;
  const validPreview =
    proposal &&
    (!deckPreview || deckEditable) &&
    slideTargetMatches(proposal.target, previewElements, comments);

  useLayoutEffect(() => {
    latest.current = { elements, deckElements, comments };
    const current = active.current;
    if (!current) return;
    const deck = current.target.scope === 'deck';
    if (
      (!deck || deckEditable) &&
      slideTargetMatches(current.target, deck ? deckElements : elements, comments)
    )
      return;
    active.current = null;
    current.controller.abort();
    setRequestBusy(null);
    setFeedback({ error: true, text: staleText });
  }, [elements, deckElements, deckEditable, comments, staleText, setRequestBusy]);

  useEffect(
    () => () => {
      if (!active.current) return;
      active.current.controller.abort();
      active.current = null;
      notifyBusy.current?.(false);
    },
    [],
  );

  const cancelRequest = useCallback(() => {
    const current = active.current;
    active.current = null;
    current?.controller.abort();
    setRequestBusy(null);
  }, [setRequestBusy]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.stopPropagation();
      cancelRequest();
      onClose();
    };
    panel.addEventListener('keydown', handleKeyDown);
    return () => panel.removeEventListener('keydown', handleKeyDown);
  }, [cancelRequest, onClose]);

  function close() {
    cancelRequest();
    onClose();
  }

  function saveFailed() {
    setFeedback({
      error: true,
      text: t({ en: 'The changes were not saved.', zh: '更改未保存。' }),
    });
  }

  function addComment() {
    const text = draft.trim();
    if (!text) return;
    const comment: SlideComment = {
      id: crypto.randomUUID(),
      text,
      elementIds: selected.map((element) => element.id),
      createdAt: new Date().toISOString(),
    };
    if (onCommentsChange([...latest.current.comments, comment]) === false) {
      saveFailed();
      return;
    }
    setDraft('');
    setFeedback(null);
  }

  function updateComment(id: string, operation: 'delete' | 'resolve') {
    const items = latest.current.comments;
    const next =
      operation === 'delete'
        ? items.filter((item) => item.id !== id)
        : items.map((item) => (item.id === id ? { ...item, resolved: !item.resolved } : item));
    if (onCommentsChange(next) === false) {
      saveFailed();
      return;
    }
    if (proposal?.target.source === 'comment' && proposal.target.id === id) setProposal(null);
  }

  const suggest = useCallback(
    async (request: EditRequest) => {
      if (active.current) return;
      setDirect(request.source === 'direct' ? request : null);
      setProposal(null);
      setFeedback(null);
      if (!providerId) {
        setFeedback({
          error: true,
          text: t({
            en: 'Configure a model in Settings to request edits.',
            zh: '请先在设置中配置模型，再请求 AI 修改。',
          }),
        });
        return;
      }
      const result = validateEditRequest(request, deckEditable, latest.current, t, staleText);
      if ('feedback' in result) {
        setFeedback(result.feedback);
        return;
      }
      const { target, deck } = result;
      const controller = new AbortController();
      const operation: Operation = { controller, target };
      active.current = operation;
      setRequestBusy(request.id);

      async function runEditRequest() {
        try {
          const edits = await fetchEdits(target, deck, providerId, controller.signal);
          if (active.current !== operation || controller.signal.aborted) return;
          const currentElements = deck ? latest.current.deckElements : latest.current.elements;
          if (!slideTargetMatches(target, currentElements, latest.current.comments)) {
            setFeedback({ error: true, text: staleText });
            return;
          }
          if (!edits) {
            setFeedback({
              error: true,
              text: t({
                en: 'The model did not return a valid edit. Nothing was changed.',
                zh: '模型没有返回有效的修改，未改变任何内容。',
              }),
            });
          } else if (!edits.length) {
            setFeedback({
              text: t({
                en: 'No applicable changes. Try specifying a text or layout edit.',
                zh: '没有可应用的改动。可以试着明确要改的文案或布局。',
              }),
            });
          } else {
            setProposal({ target, edits });
          }
        } catch {
          if (active.current === operation && !controller.signal.aborted) {
            setFeedback({
              error: true,
              text: t({
                en: 'Could not generate a suggestion. Try again.',
                zh: '生成建议失败，请重试。',
              }),
            });
          }
        } finally {
          if (active.current === operation) {
            active.current = null;
            if (!controller.signal.aborted) setRequestBusy(null);
          }
        }
      }

      await runEditRequest();
    },
    [providerId, deckEditable, staleText, setRequestBusy, t],
  );

  // Direct composer requests are transient. Consume a stable id once the
  // model lookup settles, without writing or waiting for a saved comment.
  useEffect(() => {
    if (!requestedEdit || pending || handledRequests.current.has(requestedEdit.id)) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || handledRequests.current.has(requestedEdit.id)) return;
      handledRequests.current.add(requestedEdit.id);
      if (active.current) cancelRequest();
      void suggest({ ...requestedEdit, source: 'direct' });
      onRequestHandled?.(requestedEdit.id);
    });
    return () => {
      cancelled = true;
    };
  }, [requestedEdit, pending, suggest, cancelRequest, onRequestHandled]);

  function apply() {
    const current = latest.current;
    if (!proposal) return;
    const deck = proposal.target.scope === 'deck';
    const sourceElements = deck ? current.deckElements : current.elements;
    const commit = deck ? onApplyDeck : onApply;
    if (!commit || !slideTargetMatches(proposal.target, sourceElements, current.comments)) return;
    const patches = new Map(
      proposal.edits.map((edit) => [
        edit.before.id,
        Object.fromEntries(edit.fields.map((field) => [field, slideEditValue(edit.after, field)])),
      ]),
    );
    const next = sourceElements.map((element) => {
      const patch = patches.get(element.id);
      return patch ? { ...element, ...patch } : element;
    });
    if (commit(next) === false) {
      saveFailed();
      return;
    }
    setProposal(null);
    setFeedback({ text: t({ en: 'Applied to the requested objects.', zh: '已应用到指定对象。' }) });
  }

  const selectionLabel = selected.length
    ? t({ en: `${selected.length} selected`, zh: `已选 ${selected.length} 项` })
    : t({ en: 'Whole slide', zh: '本页批注' });
  const notice = feedback && (
    <p
      className={styles.feedback}
      data-error={feedback.error || undefined}
      role={feedback.error ? 'alert' : 'status'}
    >
      {feedback.text}
    </p>
  );
  const review = proposal && (
    <section className={styles.review} aria-label={t({ en: 'Preview changes', zh: '修改预览' })}>
      <h4 aria-live="polite">{t({ en: 'Preview changes', zh: '修改预览' })}</h4>
      {validPreview ? (
        <ProposalDiff
          edits={proposal.edits}
          elements={previewElements}
          t={t}
          fromDeck={deckPreview}
        />
      ) : (
        <output className={styles.feedback}>{staleText}</output>
      )}
      <div className={styles.actions}>
        <HeroButton variant="ghost" size="sm" type="button" onPress={() => setProposal(null)}>
          {t({ en: 'Discard', zh: '放弃' })}
        </HeroButton>
        <HeroButton size="sm" type="button" isDisabled={!validPreview} onPress={apply}>
          {t({ en: 'Apply changes', zh: '应用修改' })}
        </HeroButton>
      </div>
    </section>
  );
  const suggestComment = (comment: SlideComment) => {
    void suggest({
      id: comment.id,
      source: 'comment',
      instruction: comment.text,
      elementIds: comment.elementIds,
    });
  };

  return (
    <aside className={styles.panel} aria-labelledby={headingId} ref={panelRef}>
      <header className={styles.header}>
        <h3 id={headingId}>
          {direct ? <BulbIcon size={17} /> : <ChatIcon size={17} />}
          {direct ? t({ en: 'AI edits', zh: 'AI 修改' }) : t({ en: 'Comments', zh: '批注' })}
        </h3>
        <IconButton
          compact
          type="button"
          label={
            direct
              ? t({ en: 'Close AI edits', zh: '关闭 AI 修改' })
              : t({ en: 'Close comments', zh: '关闭批注' })
          }
          onClick={close}
        >
          <XmarkIcon size={17} />
        </IconButton>
      </header>
      <div className={styles.body}>
        {direct && (
          <DirectRequestPanel
            direct={direct}
            busy={busy}
            notice={notice}
            review={proposal?.target.source === 'direct' ? review : null}
            onCancel={cancelRequest}
            t={t}
          />
        )}
        <SlideCommentForm
          elements={elements}
          labels={labels}
          selectedIds={selectedIds}
          selection={selection}
          selectionLabel={selectionLabel}
          draft={draft}
          onDraftChange={setDraft}
          onSubmit={addComment}
          onSelect={onSelect}
          t={t}
        />
        {comments.length > 0 && (
          <ul className={styles.comments}>
            {comments.map((comment) => (
              <CommentListItem
                key={comment.id}
                comment={comment}
                labels={labels}
                busy={busy}
                pending={pending}
                modelReady={Boolean(model)}
                proposal={proposal}
                review={review}
                onSelect={onSelect}
                onSuggest={suggestComment}
                onCancel={cancelRequest}
                onUpdate={updateComment}
                t={t}
              />
            ))}
          </ul>
        )}
        {!direct && notice}
      </div>
      <CommentsFooter modelLabel={model?.label} pending={pending} t={t} />
    </aside>
  );
}
