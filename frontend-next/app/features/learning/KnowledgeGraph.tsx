import { Badge, Button, Group, Stack, Text } from '@mantine/core';
import {
  buildKnowledgeGraph,
  clampZoom,
  fitZoom,
  GRAPH_ZOOM_STEP,
} from '@socrates/core/studyModel';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../../lib/language';
import { RichText } from '../chat/RichText';
import { IconButton } from '../../ui/IconButton';
import { ExpandIcon, ZoomInIcon, ZoomOutIcon } from '../../ui/icons';
import styles from './knowledgeGraph.module.css';

const MAP_HEIGHT = 292;

export type KnowledgeGraphNode = {
  sessionId?: string;
  evidenceMessageId?: string | null;
  nodeName: string | null;
  status: string;
  questions: number;
  confidenceScore: number;
  definition: string | null;
  systemNote: string | null;
  userNote: string | null;
  lastEvidence: string | null;
  links: Array<{ target: string; relation: string; why: string }>;
};

function statusLabel(status: string, t: ReturnType<typeof useLanguage>): string {
  if (status === 'internalized') return t({ en: 'Able to explain/apply', zh: '已能解释或应用' });
  if (status === 'fuzzy') return t({ en: 'Developing', zh: '正在建立' });
  return t({ en: 'Unfamiliar', zh: '尚不熟悉' });
}

function statusClass(status: string): string {
  if (status === 'internalized') return styles.nodeInternalized;
  if (status === 'fuzzy') return styles.nodeFuzzy;
  return styles.nodeBlank;
}

export function KnowledgeGraph({
  nodes,
  onPractice,
  onEvidence,
}: {
  nodes: KnowledgeGraphNode[];
  onPractice: (node: KnowledgeGraphNode) => void;
  onEvidence: (node: KnowledgeGraphNode, button: HTMLButtonElement) => void;
}) {
  const t = useLanguage();
  const stageRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [zoom, setZoom] = useState<number | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const graphNodes = useMemo(
    () =>
      nodes.map((node) => ({
        name: node.nodeName || undefined,
        status: node.status,
        questions: node.questions,
        confidence_score: node.confidenceScore,
        links: node.links,
      })),
    [nodes],
  );
  const graph = useMemo(() => buildKnowledgeGraph(graphNodes), [graphNodes]);
  const viewport = { width: viewportWidth, height: MAP_HEIGHT };
  const fittedZoom = fitZoom(graph, viewport, 0.6);
  const scale = zoom ?? fittedZoom;
  const scaledWidth = graph.width * scale;
  const scaledHeight = graph.height * scale;
  const worldWidth = Math.max(viewportWidth, scaledWidth);
  const worldHeight = Math.max(MAP_HEIGHT, scaledHeight);
  const selectedNode = nodes[selectedIndex] ?? null;
  const selectedName =
    selectedNode?.nodeName ||
    t({ en: `Node ${selectedIndex + 1}`, zh: `知识点 ${selectedIndex + 1}` });
  const relations = selectedNode
    ? nodes.flatMap((sourceNode) =>
        (sourceNode.links ?? [])
          .filter(
            (link) =>
              sourceNode.nodeName === selectedName ||
              link.target.toLocaleLowerCase() === selectedName.toLocaleLowerCase(),
          )
          .map((link) => ({ source: sourceNode.nodeName || '', ...link })),
      )
    : [];

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const width = stage.clientWidth;
      setViewportWidth((current) => (Math.abs(current - width) > 1 ? width : current));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (selectedIndex >= nodes.length) setSelectedIndex(Math.max(0, nodes.length - 1));
  }, [nodes.length, selectedIndex]);

  const fitView = () => {
    setZoom(null);
    if (stageRef.current) {
      stageRef.current.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
  };

  if (!graph.nodes.length) return null;

  return (
    <Stack gap="sm" className={styles.root}>
      <Group
        gap="xs"
        wrap="wrap"
        role="list"
        aria-label={t({ en: 'Knowledge status legend', zh: '知识状态说明' })}
      >
        <Badge role="listitem" color="teal" variant="light">
          {t({ en: 'Able to explain/apply', zh: '已能解释或应用' })}
        </Badge>
        <Badge role="listitem" color="yellow" variant="light">
          {t({ en: 'Developing', zh: '正在建立' })}
        </Badge>
        <Badge role="listitem" color="gray" variant="light">
          {t({ en: 'Unfamiliar', zh: '尚不熟悉' })}
        </Badge>
      </Group>
      <div
        ref={stageRef}
        className={styles.stage}
        role="group"
        aria-label={t({ en: 'Interactive concept relationship map', zh: '可交互的概念关系图' })}
      >
        <div className={styles.mapWorld} style={{ width: worldWidth, height: worldHeight }}>
          <div
            className={styles.graphLayer}
            style={{
              width: graph.width,
              height: graph.height,
              left: Math.max(0, (worldWidth - scaledWidth) / 2),
              top: Math.max(0, (worldHeight - scaledHeight) / 2),
              transform: `scale(${scale})`,
            }}
          >
            {graph.edges.map((edge) => {
              const highlighted = selectedIndex === edge.from || selectedIndex === edge.to;
              return (
                <div
                  key={`${edge.from}-${edge.to}`}
                  aria-hidden="true"
                  className={`${styles.edge} ${highlighted ? styles.edgeHighlighted : ''}`}
                  style={{
                    left: edge.x1,
                    top: edge.y1 - 0.5,
                    width: edge.length,
                    transform: `rotate(${edge.angle}deg)`,
                  }}
                />
              );
            })}
            {graph.nodes.map((node) => {
              const selected = selectedIndex === node.index;
              return (
                <button
                  key={`${node.index}:${node.name}`}
                  type="button"
                  className={`${styles.graphNode} ${statusClass(node.status)} ${selected ? styles.nodeSelected : ''}`}
                  style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
                  aria-current={selected ? 'true' : undefined}
                  aria-label={`${node.name}, ${statusLabel(node.status, t)}${node.questions ? `, ${node.questions} ${t({ en: 'observations', zh: '次观察' })}` : ''}`}
                  title={node.name}
                  onClick={() => setSelectedIndex(node.index)}
                >
                  <RichText inline text={node.label} />
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <Group justify="space-between" align="center" wrap="wrap">
        <Text size="xs" c="dimmed">
          {graph.edgeKind === 'concept'
            ? t({
                en: 'Lines show concept relationships. Select a node to inspect its evidence.',
                zh: '连线表示概念关系。选择节点可查看理解依据。',
              })
            : t({
                en: 'No concept relationships recorded yet — the tutor adds them as understanding develops. Select a node to inspect it.',
                zh: '尚无概念关系记录，导师会随理解进展逐步添加。选择节点可查看详情。',
              })}
        </Text>
        <Group
          gap={4}
          wrap="nowrap"
          role="group"
          aria-label={t({ en: 'Map zoom controls', zh: '地图缩放' })}
        >
          <IconButton
            compact
            aria-label={t({ en: 'Zoom out', zh: '缩小' })}
            onClick={() => setZoom(clampZoom(scale / GRAPH_ZOOM_STEP))}
          >
            <ZoomOutIcon size={16} />
          </IconButton>
          <IconButton
            compact
            aria-label={t({ en: 'Fit map to view', zh: '适合视图' })}
            onClick={fitView}
          >
            <ExpandIcon size={16} />
          </IconButton>
          <Text size="xs" c="dimmed" className={styles.zoomLabel}>
            {Math.round(scale * 100)}%
          </Text>
          <IconButton
            compact
            aria-label={t({ en: 'Zoom in', zh: '放大' })}
            onClick={() => setZoom(clampZoom(scale * GRAPH_ZOOM_STEP))}
          >
            <ZoomInIcon size={16} />
          </IconButton>
        </Group>
      </Group>
      {selectedNode && (
        <div className={styles.detail} aria-live="polite">
          <Group gap="xs" align="center" wrap="wrap">
            <Text fw={600} size="sm">
              {selectedName ? (
                <RichText inline text={selectedName} />
              ) : (
                t({ en: 'Untitled concept', zh: '未命名概念' })
              )}
            </Text>
            <Badge
              size="xs"
              color={
                selectedNode.status === 'internalized'
                  ? 'teal'
                  : selectedNode.status === 'fuzzy'
                    ? 'yellow'
                    : 'gray'
              }
              variant="light"
            >
              {statusLabel(selectedNode.status, t)}
            </Badge>
          </Group>
          {(selectedNode.definition || selectedNode.systemNote) && (
            <Text component="div" size="sm" c="dimmed">
              <RichText text={selectedNode.definition || selectedNode.systemNote || ''} />
            </Text>
          )}
          {selectedNode.lastEvidence && (
            <Text size="xs" c="dimmed">
              <strong>{t({ en: 'Recent evidence', zh: '近期依据' })}:</strong>{' '}
              <RichText inline text={selectedNode.lastEvidence} />
            </Text>
          )}
          {relations.length > 0 && (
            <Stack
              gap="xs"
              role="list"
              aria-label={t({ en: 'Selected concept relationships', zh: '所选概念的关系' })}
            >
              {relations.map((relation, index) => (
                <div
                  key={`${relation.source}:${relation.target}:${relation.relation}:${index}`}
                  className={styles.relation}
                  role="listitem"
                >
                  <Text size="xs" fw={500}>
                    <RichText inline text={relation.source} /> <span aria-hidden="true">→</span>{' '}
                    <RichText inline text={relation.relation} /> <span aria-hidden="true">→</span>{' '}
                    <RichText inline text={relation.target} />
                  </Text>
                  <Text component="div" size="xs" c="dimmed">
                    <RichText text={relation.why} />
                  </Text>
                </div>
              ))}
            </Stack>
          )}
          {selectedNode.evidenceMessageId && selectedNode.sessionId && (
            <Button
              size="compact-sm"
              variant="subtle"
              aria-haspopup="dialog"
              onClick={(event) => onEvidence(selectedNode, event.currentTarget)}
            >
              {t({ en: 'View this explanation', zh: '查看这次解释' })}
            </Button>
          )}
          <Button size="compact-sm" variant="light" onClick={() => onPractice(selectedNode)}>
            {t({ en: 'Practice this concept', zh: '练习这个知识点' })}
          </Button>
        </div>
      )}
    </Stack>
  );
}
