import { useMemo, useState, type ReactNode } from 'react';
import { Button, Group, NumberInput, Slider, Stack, Switch, Tabs, Text, TextInput } from '@mantine/core';
import { createParser, evaluate, split, tokenize, type ASTNode, type LibraryJSONSchema } from '@openuidev/lang-core';
import { openUiProgramIssues, openUiRuntimeIssues } from '@socrates/core/openUiProgram';
import { OPENUI_SCHEMA } from '../../../../../server/src/services/openUiPrompt.generated';
import { useLanguage } from '../../../lib/language';
import { RichText } from '../Markdown';
import Visualization from '../viz/Visualization';
import LiveFigure from '../LiveFigure';
import Simulation from './Simulation';
import { isRecord } from './runtime';
import styles from '../chat.module.css';

// Same generated data-only component schema as the server. Only dispatch
// known local components. No queries, remote actions or generated JS.
const parser = createParser(OPENUI_SCHEMA as LibraryJSONSchema, 'Col');
function parse(source: string) {
  try {
    const parsed = parser.parse(source);
    const ids = split(tokenize(source)).map(stmt => stmt.id);
    if (openUiProgramIssues(parsed, ids).length || openUiRuntimeIssues(parsed, parsed.stateDeclarations).length) return null;
    return parsed;
  } catch { return null; }
}

function valueOf(value: unknown, state: Record<string, unknown>): unknown {
  if (Array.isArray(value)) return value.map(item => valueOf(item, state));
  if (!isRecord(value) || value.type === 'element') return value;
  if (typeof value.k === 'string') return evaluate(value as ASTNode, {
    getState: name => state[name], resolveRef: () => undefined,
    reportError: () => { throw new Error('Invalid expression'); },
  });
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, valueOf(item, state)]));
}

const svgTags = new Set(['Svg', 'Circle', 'Ellipse', 'Rect', 'Path', 'Polygon', 'Polyline', 'Line', 'G', 'SvgText']);
function diagram(item: unknown, state: Record<string, unknown>): string {
  if (!isRecord(item) || !svgTags.has(String(item.typeName))) return '';
  const tag = item.typeName === 'SvgText' ? 'text' : String(item.typeName).toLowerCase();
  const attrs = valueOf(item.props, state) as Record<string, unknown>;
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  const names: Record<string, string> = { size: 'font-size', weight: 'font-weight', anchor: 'text-anchor', strokeWidth: 'stroke-width' };
  for (const [key, val] of Object.entries(attrs)) {
    if (key === 'text') el.textContent = String(val);
    else if (typeof val === 'string' || typeof val === 'number') el.setAttribute(names[key] ?? key, String(val));
  }
  if (!Array.isArray(attrs.children)) return el.outerHTML;
  return el.outerHTML.replace('</' + tag + '>', attrs.children.map(child => diagram(child, state)).join('') + '</' + tag + '>');
}

export default function OpenProgram({ source }: { source: string }) {
  const t = useLanguage();
  const parsed = useMemo(() => parse(source), [source]);
  const [state, setState] = useState<Record<string, unknown>>(parsed?.stateDeclarations ?? {});
  const fallback = <Text size="sm" c="dimmed">{t({ en: 'This component is unavailable.', zh: '暂时无法显示该组件。' })}</Text>;
  if (!parsed) return fallback;
  function draw(item: unknown): ReactNode {
    if (Array.isArray(item)) return item.map((child, i) => <div key={i}>{draw(child)}</div>);
    if (!isRecord(item)) return <RichText text={String(item ?? '')} />;
    if (!isRecord(item.props)) return fallback;
    const raw = item.props;
    const p = valueOf(raw, state) as Record<string, unknown>;
    const label = String(p.label ?? p.title ?? '');
    const bound = raw.value ?? raw.checked ?? raw.index;
    const key = isRecord(bound) && bound.k === 'StateRef' ? String(bound.n) : '';
    const update = (value: unknown) => { if (key) setState(old => ({ ...old, [key]: value })); };
    switch (item.typeName) {
      case 'Col': case 'Box': case 'Card': case 'Form': case 'Carousel': return <Stack gap="xs">{draw(p.children)}</Stack>;
      case 'Row': case 'Grid': return <Group>{draw(p.children)}</Group>;
      case 'Title': return <strong><RichText inline text={String(p.text ?? label)} /></strong>;
      case 'Caption': case 'Text': case 'Badge': case 'Label': return <RichText text={String(p.text ?? label)} />;
      case 'Divider': return <hr />;
      case 'Spacer': return <br />;
      case 'Metric': return <Group><RichText inline text={label} /><strong><RichText inline text={String(p.value)} /></strong></Group>;
      case 'Slider': return <div><Group justify="space-between"><RichText inline text={label} /><span>{String(p.value)} {String(p.unit ?? '')}</span></Group>
        <Slider thumbLabel={label} disabled={!key} value={Number(p.value)} min={Number(p.min ?? 0)} max={Number(p.max ?? 100)}
          step={Number(p.step ?? 1)} onChange={update} /></div>;
      case 'NumberField': return <NumberInput label={label} disabled={!key} value={Number(p.value)} onChange={update} />;
      case 'Input': case 'TextArea': return <TextInput label={label} disabled={!key} value={String(p.value ?? '')} onChange={e => update(e.target.value)} />;
      case 'Checkbox': return <Switch label={label} disabled={!key} checked={!!p.checked} onChange={e => update(e.target.checked)} />;
      case 'Select': case 'RadioGroup': case 'SegmentedControl':
        return <Group>{Array.isArray(p.options) && p.options.map((option, i) => {
          const value = isRecord(option) ? option.value : option;
          return <Button key={i} size="compact-sm" disabled={!key} variant={p.value === value ? 'filled' : 'subtle'}
            onClick={() => update(value)}>{String(isRecord(option) ? option.label : value)}</Button>;
        })}</Group>;
      case 'Flashcard': case 'Disclosure': return <details><summary><RichText inline text={String(p.front ?? label)} /></summary>{draw(p.back ?? p.children)}</details>;
      case 'StepPlayer': case 'ViewSwitcher': {
        const entries = p.steps ?? p.views;
        if (!Array.isArray(entries)) return fallback;
        return <Tabs defaultValue="0" value={key ? String(p.index) : undefined} onChange={v => update(Number(v))}>
          <Tabs.List>{entries.map((row, i) => <Tabs.Tab key={i} value={String(i)}>{String(row.label ?? row.title ?? i + 1)}</Tabs.Tab>)}</Tabs.List>
          {entries.map((row, i) => <Tabs.Panel key={i} value={String(i)}>{draw(row.children ?? row.content ?? row.description ?? row)}</Tabs.Panel>)}
        </Tabs>;
      }
      case 'Table': return <div className={styles.tableScroll}><table><tbody>
        {[p.columns, ...(Array.isArray(p.rows) ? p.rows : [])].map((row, i) => <tr key={i}>
          {Array.isArray(row) && row.map((cell, j) => <td key={j}>{draw(cell)}</td>)}
        </tr>)}
      </tbody></table></div>;
      case 'Svg': return <LiveFigure source={diagram(item, state)} />;
      case 'Simulation': case 'Rayleigh': return <Simulation node={{ id: 'model', type: 'physics', title: label,
        scene: item.typeName === 'Rayleigh' ? 'rayleigh' : 'projectile', parameters: p }} />;
      case 'Visualization': return isRecord(p.payload) ? <Visualization template={String(p.template)} title={label}
        payload={p.payload} caption={String(p.caption ?? '')} accessibilitySummary={String(p.accessibilitySummary ?? '')} /> : fallback;
      default: return fallback;
    }
  }
  try { return draw(parsed.root ?? valueOf(parsed.rootExpression, state)); }
  catch { return fallback; }
}
