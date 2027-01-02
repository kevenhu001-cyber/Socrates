import { Button as HeroButton } from '@heroui/react/button';
import { Disclosure } from '@heroui/react/disclosure';
import { useQuery } from '@tanstack/react-query';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useLanguage } from '../../lib/language';
import { api } from '../../lib/api';
import { useAccount } from '../auth/session';
import type { TopicConcept } from './learningTopics';
import { RichText } from '../chat/RichText';
import { ChatIcon } from '../../ui/icons';
import { ButtonLink } from '../../ui/Button';
import styles from './topicMindMap.module.css';

export type TopicMindMapNode = {
  sessionId?: string;
  sessionTitle?: string | null;
  evidenceMessageId?: string | null;
  nodeName: string | null;
  status: string;
  questions: number;
  confidenceScore: number;
  definition: string | null;
  systemNote: string | null;
  userNote: string | null;
  lastEvidence: string | null;
  lastAssessedAt?: string | null;
  lastReviewedAt?: string | null;
  reviewSource?: TopicConcept['reviewSource'];
  verifiedCount?: number;
  links: Array<{ target: string; relation: string; why: string }>;
};

function RecallHistory({ sessionId, name }: { sessionId: string; name: string }) {
  const t = useLanguage();
  const account = useAccount();
  const [expanded, setExpanded] = useState(false);
  const history = useQuery({
    queryKey: ['learning', 'recall-history', account.data?.id, sessionId, name],
    queryFn: ({ signal }) =>
      api<{ items: { grade: number; reviewedAt: string }[] }>(
        '/api/v2/knowledge-boundary/recall-history',
        {
          method: 'POST',
          body: JSON.stringify({ sessionId, name }),
          signal,
        },
      ),
    enabled: expanded && Boolean(account.data),
    gcTime: 0,
    retry: false,
  });
  const date = new Intl.DateTimeFormat(t({ en: 'en', zh: 'zh-CN' }), {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <Disclosure isExpanded={expanded} onExpandedChange={setExpanded}>
      <Disclosure.Heading>
        <HeroButton slot="trigger" variant="ghost" size="sm" className={styles.detailAction}>
          {t({ en: 'Recall history', zh: '复习记录' })}
          <Disclosure.Indicator />
        </HeroButton>
      </Disclosure.Heading>
      <Disclosure.Content>
        <Disclosure.Body className={styles.history}>
          {history.isError ? (
            <div role="alert">
              {t({ en: 'Could not load history.', zh: '无法加载复习记录。' })}
              <HeroButton size="sm" variant="ghost" onPress={() => void history.refetch()}>
                {t({ en: 'Retry', zh: '重试' })}
              </HeroButton>
            </div>
          ) : history.isPending ? (
            <span role="status">{t({ en: 'Loading history…', zh: '正在加载记录…' })}</span>
          ) : history.data.items.length ? (
            <>
              <p>
                {t({
                  en: 'Recent self-ratings from this review session',
                  zh: '最近复习所在对话的自评记录',
                })}
              </p>
              <ol>
                {history.data.items.map(({ grade, reviewedAt }) => (
                  <li key={reviewedAt}>
                    <time dateTime={reviewedAt}>{date.format(new Date(reviewedAt))}</time>
                    <strong>{grade}/5</strong>
                  </li>
                ))}
              </ol>
              <Link className={styles.detailLink} to={`/chat/${encodeURIComponent(sessionId)}`}>
                {t({ en: 'Open review source', zh: '查看复习来源' })}
              </Link>
            </>
          ) : (
            <p>{t({ en: 'No saved ratings for this concept.', zh: '这个知识点暂无自评记录。' })}</p>
          )}
        </Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  );
}

function statusLabel(status: string, t: ReturnType<typeof useLanguage>): string {
  if (status === 'internalized') return t({ en: 'Mastered', zh: '已掌握' });
  if (status === 'fuzzy') return t({ en: 'Developing', zh: '待巩固' });
  return t({ en: 'Not assessed', zh: '未评估' });
}

function nodeKey(value: string | null | undefined) {
  return (value ?? '').trim().toLocaleLowerCase();
}

function ConceptBranch({
  node,
  selected,
  related,
  branchRef,
  onSelect,
}: Readonly<{
  node: TopicMindMapNode;
  selected: boolean;
  related: boolean;
  branchRef: (element: HTMLButtonElement | null) => void;
  onSelect: () => void;
}>) {
  const t = useLanguage();
  const label = node.nodeName || t({ en: 'Untitled concept', zh: '未命名知识点' });
  return (
    <button
      ref={branchRef}
      type="button"
      className={styles.branch}
      data-status={node.status}
      data-related={related && !selected ? 'true' : undefined}
      aria-current={selected ? 'true' : undefined}
      aria-label={`${label}, ${statusLabel(node.status, t)}`}
      onClick={onSelect}
    >
      <span className={styles.statusDot} data-status={node.status} aria-hidden="true" />
      <span className={styles.branchName}>
        <RichText inline text={label} />
      </span>
    </button>
  );
}

/** Topic-rooted mind map: the selected topic sits in the middle and every
 *  concept branches out on either side. Selecting a branch reveals its
 *  definition, evidence and AI-recorded relationships below the canvas. */
export function TopicMindMap({
  title,
  nodes,
  selectedName,
  onSelect,
  onPractice,
  onEvidence,
}: Readonly<{
  title: string;
  nodes: TopicMindMapNode[];
  selectedName: string | null;
  onSelect: (name: string) => void;
  onPractice: (node: TopicMindMapNode) => void;
  onEvidence: (node: TopicMindMapNode, button: HTMLButtonElement) => void;
}>) {
  const t = useLanguage();
  const mapKey = `${title}\u0000${nodes.map((node) => node.nodeName ?? '').join('\u0001')}`;
  const selected =
    nodes.find((node) => (node.nodeName ?? '') === selectedName) ?? nodes[0] ?? null;
  const selectedLabel = selected?.nodeName || t({ en: 'Untitled concept', zh: '未命名知识点' });
  const selectedKey = nodeKey(selected?.nodeName);
  const confidenceText =
    selected && selected.confidenceScore > 0
      ? t({
          en: `Confidence ${selected.confidenceScore}/5`,
          zh: `信心 ${selected.confidenceScore}/5`,
        })
      : '';

  const relations = useMemo(() => {
    if (!selected) return [];
    const seen = new Set<string>();
    return nodes
      .flatMap((source) =>
        source.links
          .filter(
            (link) =>
              nodeKey(source.nodeName) === selectedKey || nodeKey(link.target) === selectedKey,
          )
          .map((link) => ({ source: source.nodeName || '', ...link })),
      )
      .filter((relation) => {
        const relationKey =
          [relation.source, relation.target]
            .sort((left, right) => left.localeCompare(right))
            .join('⇔')
            .toLocaleLowerCase() + `:${relation.relation.toLocaleLowerCase()}`;
        if (seen.has(relationKey)) return false;
        seen.add(relationKey);
        return true;
      });
  }, [nodes, selected, selectedKey]);

  const relatedKeys = useMemo(
    () =>
      new Set(
        relations.flatMap((relation) => [nodeKey(relation.source), nodeKey(relation.target)]),
      ),
    [relations],
  );
  const nodeByKey = useMemo(
    () => new Map(nodes.map((node) => [nodeKey(node.nodeName), node])),
    [nodes],
  );
  const left = nodes.filter((_, index) => index % 2 === 0);
  const right = nodes.filter((_, index) => index % 2 === 1);
  const mapRef = useRef<HTMLDivElement | null>(null);
  const connectorsRef = useRef<SVGSVGElement | null>(null);
  const centerRef = useRef<HTMLDivElement | null>(null);
  const branchRefs = useRef(
    new Map<string, { element: HTMLButtonElement; side: 'left' | 'right' }>(),
  );
  const [connectors, setConnectors] = useState<Array<{ key: string; path: string }>>([]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let frame = 0;
    let active = true;
    const update = () => {
      if (!active) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const center = centerRef.current;
        if (!center?.offsetWidth) return;
        const mapRect = connectorsRef.current?.getBoundingClientRect();
        if (!mapRect) return;
        const centerRect = center.getBoundingClientRect();
        const next: typeof connectors = [];
        for (const [key, { element, side }] of branchRefs.current) {
          const rect = element.getBoundingClientRect();
          const startX = (side === 'left' ? centerRect.left : centerRect.right) - mapRect.left;
          const centerY = centerRect.top + centerRect.height / 2 - mapRect.top;
          const endX = (side === 'left' ? rect.right : rect.left) - mapRect.left;
          const endY = rect.top + rect.height / 2 - mapRect.top;
          const spread = Math.max(
            -centerRect.height * 0.32,
            Math.min(centerRect.height * 0.32, (endY - centerY) * 0.45),
          );
          const startY = centerY + spread;
          const delta = endX - startX;
          const controlOne = startX + delta * 0.58;
          const controlTwo = endX - delta * 0.58;
          next.push({
            key,
            path: `M ${startX} ${startY} C ${controlOne} ${startY}, ${controlTwo} ${endY}, ${endX} ${endY}`,
          });
        }
        setConnectors(next);
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(map);
    if (centerRef.current) observer.observe(centerRef.current);
    for (const { element } of branchRefs.current.values()) observer.observe(element);
    window.addEventListener('resize', update);
    void document.fonts?.ready.then(update);
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [mapKey]);

  const renderBranch = (node: TopicMindMapNode, side: 'left' | 'right') => {
    const key = nodeKey(node.nodeName);
    return (
      <ConceptBranch
        key={key}
        node={node}
        branchRef={(element) => {
          if (element) branchRefs.current.set(key, { element, side });
          else branchRefs.current.delete(key);
        }}
        selected={node === selected}
        related={relatedKeys.has(key)}
        onSelect={() => onSelect(node.nodeName ?? '')}
      />
    );
  };

  return (
    <div className={styles.root}>
      <div className={styles.board}>
        <div
          ref={mapRef}
          className={styles.map}
          role="group"
          aria-label={t({
            en: `Mind map for ${title}`,
            zh: `「${title}」主题思维导图`,
          })}
        >
          <svg ref={connectorsRef} className={styles.connectors} aria-hidden="true">
            {connectors.map(({ key, path }) => (
              <path
                key={key}
                pathLength={1}
                d={path}
                data-selected={key === selectedKey || undefined}
              />
            ))}
          </svg>
          {left.length > 0 && (
            <div className={`${styles.side} ${styles.leftSide}`}>
              {left.map((node) => renderBranch(node, 'left'))}
            </div>
          )}
          <div className={styles.center}>
            <div ref={centerRef} className={styles.topicNode}>
              <span className={styles.topicTitle}>
                <RichText inline text={title} />
              </span>
            </div>
          </div>
          {right.length > 0 && (
            <div className={`${styles.side} ${styles.rightSide}`}>
              {right.map((node) => renderBranch(node, 'right'))}
            </div>
          )}
        </div>

        {selected && (
          <div
            key={`${selected.nodeName ?? ''}:${selected.status}:${selected.confidenceScore}`}
            className={styles.detail}
            aria-live="polite"
          >
            <div className={styles.detailHead}>
              <h3 className={styles.detailTitle}>
                <RichText inline text={selectedLabel} />
              </h3>
              <span className={styles.detailMeta}>
                <span className={styles.statusDot} data-status={selected.status} aria-hidden="true" />
                {statusLabel(selected.status, t)}
                {confidenceText ? ` · ${confidenceText}` : ''}
              </span>
            </div>
            {(selected.definition || selected.systemNote) && (
              <div className={styles.detailBody}>
                <RichText text={selected.definition || selected.systemNote || ''} />
              </div>
            )}
            {selected.userNote && (
              <p className={styles.detailNote}>
                <strong>{t({ en: 'My note', zh: '我的笔记' })}</strong>
                <RichText inline text={selected.userNote} />
              </p>
            )}
            {selected.lastEvidence && (
              <p className={styles.detailEvidence}>
                <strong>{t({ en: 'Recent evidence', zh: '近期依据' })}</strong>
                <RichText inline text={selected.lastEvidence} />
              </p>
            )}
            {selected.lastReviewedAt && selected.sessionId && selected.nodeName && (
              <RecallHistory
                key={selected.reviewSource?.sessionId ?? selected.sessionId}
                sessionId={selected.reviewSource?.sessionId ?? selected.sessionId}
                name={selected.reviewSource?.name ?? selected.nodeName}
              />
            )}
            {relations.length > 0 && (
              <ul
                className={styles.relations}
                aria-label={t({ en: 'Concept relationships', zh: '概念关联' })}
              >
                {relations.map((relation, index) => {
                  const sourceKey = nodeKey(relation.source);
                  const targetKey = nodeKey(relation.target);
                  const otherKey = sourceKey === selectedKey ? targetKey : sourceKey;
                  const other = nodeByKey.get(otherKey);
                  return (
                    <li
                      key={`${relation.source}:${relation.target}:${relation.relation}:${index}`}
                      className={styles.relation}
                    >
                      <button
                        type="button"
                        className={styles.relationButton}
                        disabled={!other}
                        title={
                          other ? t({ en: 'Show this concept', zh: '查看这个知识点' }) : undefined
                        }
                        onClick={() => {
                          if (!other) return;
                          onSelect(other.nodeName ?? '');
                          branchRefs.current.get(otherKey)?.element.focus();
                        }}
                      >
                        <span className={styles.relationHead}>
                          <RichText inline text={relation.source} />
                          <span aria-hidden="true"> → </span>
                          <span className={styles.relationKind}>
                            <RichText
                              inline
                              text={relation.relation || t({ en: 'related to', zh: '关联' })}
                            />
                          </span>
                          <span aria-hidden="true"> → </span>
                          <RichText inline text={relation.target} />
                        </span>
                        <span className={styles.relationWhy}>
                          <RichText inline text={relation.why} />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className={styles.detailActions}>
              <HeroButton
                variant="secondary"
                className={styles.detailAction}
                onPress={() => onPractice(selected)}
              >
                {t({ en: 'Practice with AI', zh: '让 AI 练习这个知识点' })}
              </HeroButton>
              {selected.evidenceMessageId && selected.sessionId && (
                <HeroButton
                  className={styles.detailAction}
                  variant="ghost"
                  aria-haspopup="dialog"
                  onClick={(event) => {
                    if (event.currentTarget instanceof HTMLButtonElement)
                      onEvidence(selected, event.currentTarget);
                  }}
                >
                  {t({ en: 'View this explanation', zh: '查看这次解释' })}
                </HeroButton>
              )}
              {selected.sessionId && (
                <ButtonLink
                  as={Link}
                  variant="ghost"
                  className={styles.detailAction}
                  to={`/chat/${encodeURIComponent(selected.sessionId)}`}
                >
                  <ChatIcon size={15} aria-hidden="true" />
                  {t({ en: 'Source chat', zh: '原对话' })}
                </ButtonLink>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
