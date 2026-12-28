import { Select as HeroSelectField } from '../../../../ui/Select';
import { Separator } from '@heroui/react/separator';
import { Typography } from '@heroui/react/typography';

import { NumberInput } from '../../../../ui/NumberInput';
import { Button } from '@heroui/react/button';
import { Checkbox, Radio, SegmentedControl } from '../../../../ui/ChoiceControls';
import { TextInput } from '../../../../ui/Fields';

import { Children, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { Components } from 'react-markdown';
import { z } from 'zod/v4';
import {
  ACTION_STEPS,
  FormNameContext,
  createLibrary,
  defineComponent,
  reactive,
  useStateField,
  useTriggerAction,
  type ComponentRenderProps,
  type ComponentRenderer,
} from '@openuidev/react-lang';
import type { LibraryJSONSchema } from '@openuidev/lang-core';
import { functions } from './vendor/functions';
import { svgComponents } from './vendor/svg';
import { bg, fg, radius, size, space } from './vendor/style';
import { OPENUI_CATALOG_SCHEMA } from './catalog';
import { useLanguage } from '../../../../lib/language';
import { TranscriptReadOnlyContext } from '../../sessionContext';
import { FigureStatus } from '../../viz/FigureCard';
import Visualization from '../../viz/Visualization';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  LinkIcon,
  PlayIcon,
  PlusIcon,
  ReloadIcon,
  SearchIcon,
} from '../../../../ui/icons';
import SurfaceSlider from '../SurfaceSlider';
import { RichText } from '../../../../ui/RichText';
import { isRecord } from '../runtime';
import styles from '../../chat.module.css';
import {
  CalculatorView,
  ComparisonView,
  DatePickerView,
  FlashcardView,
  ImageView,
  LinkView,
  MeterView,
  PhysicsView,
  StepPlayerView,
  SwitcherView,
  TableView,
  TextAreaView,
  TimerView,
} from './advanced';
import { MapView, SearchImageView } from './media';

const shape = z.object({}).catchall(z.unknown());
const component = (name: string, View: ComponentRenderer<Record<string, unknown>>) =>
  defineComponent({ name, description: name, props: shape, component: View });
const binding = (name: string, key: string, View: ComponentRenderer<Record<string, unknown>>) =>
  defineComponent({
    name,
    description: name,
    props: z.object({ [key]: reactive(z.unknown()) }).catchall(z.unknown()),
    component: View,
  });
const row = (value: unknown) => (isRecord(value) ? value : {});
const list = (value: unknown) => (Array.isArray(value) ? (value as unknown[]) : []);
const str = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const number = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/* The schema advertises registry glyph names. Map the common action glyphs
   onto the shared icon set; an unknown name simply leaves the button text. */
const openUiIcons: Record<string, typeof CheckIcon> = {
  check: CheckIcon,
  copy: CopyIcon,
  link: LinkIcon,
  play: PlayIcon,
  plus: PlusIcon,
  refresh: ReloadIcon,
  search: SearchIcon,
};

function MathLabel({ value }: { value: unknown }) {
  return (
    <RichText
      inline
      text={str(value)}
      className={styles.markdown}
      skeletonClassName={styles.proseSkeleton}
    />
  );
}

function MarkdownText({ value }: { value: unknown }) {
  const t = useLanguage();
  const components = useMemo<Components>(
    () => ({
      table: ({ children }) => (
        <div
          className={styles.tableScroll}
          role="region"
          tabIndex={0}
          aria-label={t({ en: 'Scrollable table', zh: '可横向滚动的表格' })}
          data-slot="markdown-table"
        >
          <table>{children}</table>
        </div>
      ),
    }),
    [t],
  );
  return (
    <RichText
      text={str(value)}
      className={styles.markdown}
      skeletonClassName={styles.proseSkeleton}
      components={components}
    />
  );
}

function FormView({ props, renderNode, statementId }: ComponentRenderProps) {
  const id = useId();
  return (
    <FormNameContext.Provider value={statementId ?? id}>
      <form onSubmit={(event) => event.preventDefault()} className={styles.openUiForm}>
        {renderNode(props.children)}
      </form>
    </FormNameContext.Provider>
  );
}

function SliderView({ props, statementId }: ComponentRenderProps) {
  const t = useLanguage();
  const id = useId();
  const label = str(props.label);
  const field = useStateField(label || statementId || id, props.value);
  const min = number(props.min, 0);
  const requestedMax = number(props.max, 100);
  const max = requestedMax > min ? requestedMax : min + 100;
  if (!Number.isFinite(max - min) || max <= min)
    return (
      <FigureStatus pending={false}>
        {t({ en: 'This slider has an invalid range.', zh: '此滑块的范围无效。' })}
      </FigureStatus>
    );
  const step = number(props.step, 1);
  const value = Math.max(min, Math.min(max, number(field.value, min)));
  const marks = list(props.marks)
    .slice(0, 12)
    .flatMap((mark) => {
      if (!isRecord(mark)) return [];
      const at = number(mark.value, Number.NaN);
      return Number.isFinite(at) && at >= min && at <= max
        ? [{ value: at, label: <MathLabel value={mark.label} /> }]
        : [];
    });
  return (
    <SurfaceSlider
      label={label}
      readout={`${value}${str(props.unit)}`}
      min={min}
      max={max}
      step={step > 0 ? step : 1}
      value={value}
      onChange={field.setValue}
      marks={marks.length ? marks : undefined}
    />
  );
}

function ButtonView({ props }: ComponentRenderProps) {
  const trigger = useTriggerAction();
  const readOnly = useContext(TranscriptReadOnlyContext);
  const label = str(props.label);
  const raw = row(props.action);
  const steps = list(raw.steps).map(row);
  // A declarative local action may stay enabled in a public share. The host also guards prompt events.
  if (
    readOnly &&
    (raw.type === 'continue_conversation' ||
      steps.some((step) => step.type === ACTION_STEPS.ToAssistant))
  )
    return null;
  const kind = str(props.variant);
  const Icon = openUiIcons[str(props.icon).toLowerCase()];
  const variant =
    props.color === 'danger'
      ? 'danger'
      : kind === 'ghost'
        ? 'ghost'
        : kind === 'outline'
          ? 'outline'
          : kind === 'soft'
            ? 'secondary'
            : kind === 'solid' || kind === 'primary'
              ? 'primary'
              : 'tertiary';
  return (
    <Button
      size={props.size === 'sm' ? 'sm' : props.size === 'lg' ? 'lg' : 'md'}
      variant={variant}
      className={styles.openUiButton}
      data-tone={props.color === 'danger' || props.color === 'success' ? props.color : undefined}
      fullWidth={props.block === true}
      style={{ alignSelf: props.block === true ? undefined : 'flex-start' }}
      isDisabled={!props.action || props.disabled === true}
      onPress={() => void trigger(label, undefined, props.action as Parameters<typeof trigger>[2])}
    >
      {Icon ? <Icon size={16} aria-hidden /> : undefined}
      <MathLabel value={label} />
    </Button>
  );
}

function TextInputView({ props, statementId }: ComponentRenderProps) {
  const id = useId();
  const label = str(props.label);
  const field = useStateField(label || statementId || id, props.value);
  const [draft, setDraft] = useState<string | null>(null);
  const numeric = props.type === 'number';
  const current =
    typeof field.value === 'number' ? field.value : field.value == null ? '' : str(field.value);
  const shown = draft ?? current;
  const commit = (value: number | string) => {
    if (typeof value === 'number' && Number.isFinite(value)) {
      setDraft(null);
      field.setValue(value);
    } else {
      setDraft(value == null ? '' : String(value));
    }
  };
  if (numeric) {
    return (
      <NumberInput
        label={label ? <MathLabel value={label} /> : undefined}
        aria-label={label || statementId || 'Value'}
        value={shown}
        onChange={commit}
        onBlur={() => setDraft(null)}
      />
    );
  }
  return (
    <TextInput
      label={label ? <MathLabel value={label} /> : undefined}
      aria-label={label || statementId || 'Value'}
      placeholder={str(props.placeholder)}
      value={str(field.value)}
      onChange={(e) => field.setValue(e.currentTarget.value)}
    />
  );
}

function NumberInputView({ props, statementId }: ComponentRenderProps) {
  const id = useId();
  const label = str(props.label);
  const field = useStateField(label || statementId || id, props.value);
  const [draft, setDraft] = useState<string | null>(null);
  const min = typeof props.min === 'number' && Number.isFinite(props.min) ? props.min : undefined;
  const max = typeof props.max === 'number' && Number.isFinite(props.max) ? props.max : undefined;
  const step = number(props.step, 1);
  const current =
    typeof field.value === 'number' ? field.value : field.value == null ? '' : str(field.value);
  return (
    <NumberInput
      label={label ? <MathLabel value={label} /> : undefined}
      aria-label={label || statementId || 'Value'}
      value={draft ?? current}
      min={min}
      max={max}
      step={step > 0 ? step : 1}
      onChange={(value) => {
        if (typeof value === 'number' && Number.isFinite(value)) {
          setDraft(null);
          field.setValue(value);
        } else {
          setDraft(value == null ? '' : String(value));
        }
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

function choiceOptions(value: unknown) {
  const seen = new Set<string>();
  const options: { value: string; label: string; description?: string }[] = [];
  for (const item of list(value).slice(0, 24)) {
    const option =
      typeof item === 'string'
        ? { label: item, value: item }
        : isRecord(item)
          ? {
              value: str(item.value),
              label: str(item.label ?? item.value),
              description: str(item.description) || undefined,
            }
          : null;
    if (!option || !option.value || seen.has(option.value)) continue;
    seen.add(option.value);
    options.push(option);
  }
  return options;
}

type ChoiceKind = 'select' | 'radio' | 'segmented';

function ChoiceView({ props, statementId, kind }: ComponentRenderProps & { kind: ChoiceKind }) {
  const id = useId();
  const t = useLanguage();
  const label = str(props.label);
  const field = useStateField(label || statementId || id, props.value);
  const options = choiceOptions(props.options);
  const accessibleLabel = label || statementId || t({ en: 'Choice', zh: '选项' });
  const current = str(field.value);
  if (!options.length) return null;
  const value = options.some((option) => option.value === current) ? current : '';
  if (kind === 'select') {
    return (
      <HeroSelectField
        allowDeselect={false}
        onChange={(next) => {
          if (next === null) return;
          field.setValue(next);
        }}
        data={
          value
            ? options
            : [
                {
                  value: '',
                  label: str(props.placeholder) || t({ en: 'Choose an option', zh: '请选择' }),
                  disabled: true,
                },
                ...options,
              ]
        }
        label={label ? <MathLabel value={label} /> : undefined}
        aria-label={accessibleLabel}
        value={value}
      />
    );
  }
  if (kind === 'radio') {
    const variant = str(props.variant);
    if (variant === 'pills') {
      return (
        <SegmentedControl
          size="sm"
          className={styles.openUiSegmented}
          aria-label={accessibleLabel}
          value={value}
          onChange={(next) => field.setValue(next)}
        >
          {options.map((option) => (
            <SegmentedControl.Option key={option.value} value={option.value}>
              <MathLabel value={option.label} />
            </SegmentedControl.Option>
          ))}
        </SegmentedControl>
      );
    }
    if (variant === 'cards') {
      return (
        <div
          className={styles.openUiChoiceCards}
          role="radiogroup"
          aria-label={accessibleLabel}
          onKeyDown={(event) => {
            const buttons = Array.from(
              event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="radio"]'),
            );
            const index = buttons.findIndex((button) => button === event.target);
            const step =
              event.key === 'ArrowRight' || event.key === 'ArrowDown'
                ? 1
                : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                  ? -1
                  : 0;
            if (!step || index < 0) return;
            event.preventDefault();
            const next = (index + step + buttons.length) % buttons.length;
            field.setValue(options[next].value);
            buttons[next].focus();
          }}
        >
          {options.map((option, index) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={option.value === value}
              tabIndex={option.value === value || (!value && index === 0) ? 0 : -1}
              className={styles.openUiChoiceCard}
              data-selected={option.value === value || undefined}
              onClick={() => field.setValue(option.value)}
            >
              <span className={styles.openUiChoiceCardLabel}>
                <MathLabel value={option.label} />
              </span>
              {option.description && (
                <Typography.Paragraph size="xs" color="muted">
                  <MathLabel value={option.description} />
                </Typography.Paragraph>
              )}
            </button>
          ))}
        </div>
      );
    }
    return (
      <Radio.Group
        label={label ? <MathLabel value={label} /> : undefined}
        aria-label={accessibleLabel}
        value={value}
        onChange={(next) => field.setValue(next)}
      >
        <div className={styles.openUiRadios} data-list={variant === 'list' || undefined}>
          {options.map((option) => (
            <Radio
              key={option.value}
              value={option.value}
              label={
                option.description ? (
                  <>
                    <span>
                      <MathLabel value={option.label} />
                    </span>
                    <Typography.Paragraph size="xs" color="muted">
                      <MathLabel value={option.description} />
                    </Typography.Paragraph>
                  </>
                ) : (
                  <MathLabel value={option.label} />
                )
              }
            />
          ))}
        </div>
      </Radio.Group>
    );
  }
  return (
    <SegmentedControl
      size="sm"
      className={styles.openUiSegmented}
      block={props.block === true}
      aria-label={accessibleLabel}
      value={value}
      onChange={(next) => field.setValue(next)}
    >
      {options.map((option) => (
        <SegmentedControl.Option key={option.value} value={option.value}>
          <MathLabel value={option.label} />
        </SegmentedControl.Option>
      ))}
    </SegmentedControl>
  );
}

function ToggleView({ props, statementId }: ComponentRenderProps) {
  const id = useId();
  const t = useLanguage();
  const label = str(props.label);
  const field = useStateField(label || statementId || id, props.checked);
  const checked = field.value === true;
  const content = <MathLabel value={label} />;
  const text = props.lineThrough === true && checked ? <span>{content}</span> : content;
  return (
    <Checkbox
      label={label ? text : undefined}
      aria-label={label || statementId || t({ en: 'Toggle', zh: '开关' })}
      checked={checked}
      onChange={(event) => field.setValue(event.currentTarget.checked)}
    />
  );
}

const chartTypes = new Set(['bar', 'line', 'area', 'pie', 'donut', 'scatter']);

function chartValue(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function chartPayload(props: ComponentRenderProps['props']) {
  const rows = list(props.data).slice(0, 200).filter(isRecord);
  const type = str(props.type);
  const scatter = type === 'scatter';
  const share = type === 'pie' || type === 'donut';
  const columns = [...new Set(rows.flatMap(Object.keys))];
  const x =
    str(props.x) ||
    columns.find((key) =>
      rows.some((entry) => typeof entry[key] === (scatter ? 'number' : 'string')),
    ) ||
    columns[0];
  const requested = list(props.series);
  const keys = [
    ...new Set(
      requested.length
        ? requested.map(str)
        : columns.filter((key) => rows.some((entry) => typeof entry[key] === 'number')),
    ),
  ]
    .filter((key) => key && key !== x && columns.includes(key))
    .slice(0, 8);
  const series = (share ? keys.slice(0, 1) : keys)
    .map((key) => ({
      name: key,
      ...(type === 'area' ? { kind: 'area' } : {}),
      data: scatter
        ? rows.flatMap((entry) => {
            const horizontal = chartValue(entry[x]);
            const y = chartValue(entry[key]);
            return horizontal == null || y == null ? [] : [[horizontal, y]];
          })
        : rows.map((entry) => {
            const value = chartValue(entry[key]);
            return share && value != null && value <= 0 ? null : value;
          }),
    }))
    .filter(({ data }) => data.some((value) => value != null));
  if (!x || !chartTypes.has(type) || !series.length) return null;
  return {
    ...(scatter
      ? { xLabel: x }
      : { categories: rows.map((entry, index) => str(entry[x]) || String(index + 1)) }),
    ...(type === 'area' && props.stacked === true ? { stacked: true } : {}),
    series,
    valueFormat: props.format,
    currency: props.currency,
  };
}

function ChartView({ props }: ComponentRenderProps) {
  const t = useLanguage();
  const { data, type, x, series, stacked, format, currency } = props;
  const payload = useMemo(
    () => chartPayload({ data, type, x, series, stacked, format, currency }),
    [data, type, x, series, stacked, format, currency],
  );
  if (!payload)
    return (
      <FigureStatus pending={false}>{t({ en: 'No chart data', zh: '暂无图表数据' })}</FigureStatus>
    );
  const title = t({ en: 'Chart', zh: '图表' });
  return (
    <Visualization
      template={type === 'bar' && stacked === true ? 'stacked_bar' : str(type)}
      title={title}
      showTitle={false}
      chartHeight={Math.min(480, Math.max(140, number(props.height, 240)))}
      payload={payload}
    />
  );
}

const alignments = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  stretch: 'stretch',
  between: 'space-between',
};
function layout(name: 'Col' | 'Row' | 'Box' | 'Card') {
  return component(name, ({ props, renderNode }) => {
    if (name === 'Card') {
      return (
        <div
          className={styles.openUiLayout}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: space(props.gap) ?? 8,
            paddingBlock: space(props.padding) ?? 0,
            maxWidth: '100%',
          }}
        >
          {renderNode(props.children)}
        </div>
      );
    }
    const horizontal = name === 'Row' || (name === 'Box' && props.direction === 'row');
    const align = alignments[str(props.align) as keyof typeof alignments];
    const justify = alignments[str(props.justify) as keyof typeof alignments];
    const box = name === 'Box';
    return (
      <div
        className={styles.openUiLayout}
        data-row={horizontal || undefined}
        style={{
          flexDirection: horizontal ? 'row' : 'column',
          gap: space(props.gap) ?? (horizontal ? 8 : 12),
          alignItems: align,
          justifyContent: justify,
          flexWrap: horizontal && props.wrap !== false ? 'wrap' : undefined,
          maxWidth: '100%',
          width: box ? size(props.width) : undefined,
          height: box ? size(props.height) : undefined,
          flex:
            box && typeof props.flex === 'number' ? `${Math.max(0, props.flex)} 1 0%` : undefined,
          padding: space(props.padding),
          background: box
            ? bg(props.background)
            : props.variant === 'soft'
              ? 'var(--surface)'
              : undefined,
          borderRadius: box ? radius(props.radius) : undefined,
          overflow: box && props.radius != null ? 'clip' : undefined,
        }}
      >
        {renderNode(props.children)}
      </div>
    );
  });
}

function CarouselView({ props, renderNode }: ComponentRenderProps) {
  const t = useLanguage();
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });
  useEffect(() => {
    const root = track.current;
    if (!root) return;
    const measure = () => {
      const start = Math.abs(root.scrollLeft) < 1;
      const end = root.scrollWidth - root.clientWidth - Math.abs(root.scrollLeft) < 1;
      setEdges((old) => old.start === start && old.end === end ? old : { start, end });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    for (const item of root.children) observer.observe(item);
    root.addEventListener('scroll', measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      root.removeEventListener('scroll', measure);
    };
  }, [props.children]);
  const move = (direction: number) => {
    const root = track.current;
    if (!root) return;
    const offset = Math.abs(root.scrollLeft);
    const items = Array.from(root.children);
    const first = items[0]?.getBoundingClientRect().left ?? 0;
    const stops = items.map((item) => Math.abs(item.getBoundingClientRect().left - first));
    const next = (direction > 0 ? stops : stops.reverse()).find((x) => direction * (x - offset) > 1);
    if (next != null) root.scrollTo({ left: getComputedStyle(root).direction === 'rtl' ? -next : next });
  };
  return (
    <div className={styles.carouselRegion}>
      <div ref={track} className={styles.openUiCarousel} tabIndex={0}>
        {Children.toArray(renderNode(props.children)).map((child, index) => (
          <div key={index} className={styles.openUiCarouselItem}>
            {child}
          </div>
        ))}
      </div>
      {!edges.start && (
        <Button isIconOnly size="sm" className={styles.carouselPrevious}
          aria-label={t({ en: 'Previous item', zh: '上一项' })} onPress={() => move(-1)}>
          <ChevronLeftIcon size={16} />
        </Button>
      )}
      {!edges.end && (
        <Button isIconOnly size="sm" className={styles.carouselNext}
          aria-label={t({ en: 'Next item', zh: '下一项' })} onPress={() => move(1)}>
          <ChevronRightIcon size={16} />
        </Button>
      )}
    </div>
  );
}

const components: Parameters<typeof createLibrary>[0]['components'] = [
  layout('Col'),
  layout('Box'),
  layout('Card'),
  layout('Row'),
  component('Form', FormView),
  component('Grid', ({ props, renderNode }) => (
    <div
      className={styles.surfaceGrid}
      style={
        {
          '--surface-columns': Math.min(6, Math.max(1, Math.round(number(props.columns, 2)))),
          '--surface-grid-gap': space(props.gap),
        } as CSSProperties
      }
    >
      {renderNode(props.children)}
    </div>
  )),
  component('Disclosure', ({ props, renderNode }) => (
    <details className={styles.surfaceAccordionItem} open={props.defaultOpen === true || undefined}>
      <summary>
        <MathLabel value={props.label} />
      </summary>
      <div className={styles.surfaceAccordionBody}>{renderNode(props.children)}</div>
    </details>
  )),
  component('Divider', () => <Separator />),
  component('Spacer', () => <div style={{ flex: '1 1 auto' }} aria-hidden />),
  ...['Text', 'Caption', 'Label', 'Title'].map((name) =>
    component(name, ({ props }) => {
      if (name === 'Text' || name === 'Caption') {
        const preset =
          name === 'Caption'
            ? { fontSize: '0.75rem', lineHeight: '1.0625rem' }
            : props.size === 'xs'
              ? { fontSize: '0.6875rem', lineHeight: '0.9375rem' }
              : props.size === 'sm'
                ? { fontSize: '0.75rem', lineHeight: '1.0625rem' }
                : props.size === 'lg'
                  ? { fontSize: '1rem', lineHeight: '1.5625rem' }
                  : { fontSize: '0.875rem', lineHeight: '1.3125rem' };
        return (
          <div
            className={name === 'Caption' ? styles.openUiCaption : styles.openUiText}
            style={{
              color: fg(props.color),
              fontSize: preset.fontSize,
              lineHeight: preset.lineHeight,
              fontWeight: props.weight === 'semibold' ? 600 : props.weight === 'medium' ? 500 : 400,
            }}
          >
            <MarkdownText value={props.text} />
          </div>
        );
      }
      if (name === 'Label') {
        return (
          <Typography.Paragraph
            className={styles.openUiLabel}
            style={{ color: fg(props.color), fontSize: '0.875rem', lineHeight: '1.125rem', fontWeight: 500 }}
          >
            <MathLabel value={props.text} />
          </Typography.Paragraph>
        );
      }
      const titleSize =
        props.size === '3xl'
          ? { fontSize: '3rem', lineHeight: '3.625rem' }
          : props.size === '2xl'
            ? { fontSize: '2.25rem', lineHeight: '3rem' }
            : props.size === 'xl'
              ? { fontSize: '1.75rem', lineHeight: '2.4375rem' }
              : props.size === 'lg'
                ? { fontSize: '1.375rem', lineHeight: '1.75rem' }
                : props.size === 'md'
                  ? { fontSize: '1rem', lineHeight: '1.5625rem' }
                  : props.size === 'sm'
                    ? { fontSize: '0.875rem', lineHeight: '1.25rem' }
                    : { fontSize: '1.125rem', lineHeight: '1.5rem' };
      return (
        <Typography.Paragraph
          className={styles.openUiTitle}
          style={{
            color: fg(props.color),
            fontSize: titleSize.fontSize,
            lineHeight: titleSize.lineHeight,
            fontWeight: 600,
          }}
        >
          <MathLabel value={props.text} />
        </Typography.Paragraph>
      );
    }),
  ),
  component('Badge', ({ props }) => (
    <span className={styles.surfaceBadge} data-tone={str(props.color) || undefined}>
      <MathLabel value={props.text} />
    </span>
  )),
  component('Metric', ({ props }) => (
    <div className={styles.surfaceMetric}>
      <Typography.Paragraph className={styles.surfaceMetricLabel}>
        <MathLabel value={props.label} />
      </Typography.Paragraph>
      <Typography.Paragraph
        className={styles.surfaceMetricValue}
        data-highlight={props.highlight === true || undefined}
      >
        <MathLabel value={props.value} />
      </Typography.Paragraph>
      {str(props.detail) && (
        <Typography.Paragraph size="xs" color="muted">
          <MathLabel value={props.detail} />
        </Typography.Paragraph>
      )}
    </div>
  )),
  component('Visualization', ({ props }) => (
    <Visualization
      template={str(props.template)}
      title={str(props.title)}
      payload={row(props.payload)}
      accessibilitySummary={str(props.accessibilitySummary) || undefined}
      caption={str(props.caption) || undefined}
      showTitle
    />
  )),
  component('Chart', ChartView),
  component('Button', ButtonView),
  binding('Slider', 'value', SliderView),
  binding('Input', 'value', TextInputView),
  binding('NumberField', 'value', NumberInputView),
  binding('Checkbox', 'checked', ToggleView),
  binding('Select', 'value', (props) => <ChoiceView {...props} kind="select" />),
  binding('RadioGroup', 'value', (props) => <ChoiceView {...props} kind="radio" />),
  binding('SegmentedControl', 'value', (props) => <ChoiceView {...props} kind="segmented" />),
  binding('TextArea', 'value', TextAreaView),
  binding('DatePicker', 'value', DatePickerView),
  binding('Timer', 'seconds', TimerView),
  binding('StepPlayer', 'index', StepPlayerView),
  component('Calculator', CalculatorView),
  component('Table', TableView),
  component('ViewSwitcher', SwitcherView),
  component('Flashcard', FlashcardView),
  component('Meter', MeterView),
  component('ComparisonBars', ComparisonView),
  component('Link', LinkView),
  component('Image', ImageView),
  component('SearchImage', SearchImageView),
  component('Carousel', CarouselView),
  component('Rayleigh', (props) => <PhysicsView {...props} scene="rayleigh" />),
  component('Simulation', (props) => <PhysicsView {...props} scene="projectile" />),
  binding('Map', 'selected', MapView),
  component('MapMarker', () => null),
  ...svgComponents,
];
export const openUiSchema = OPENUI_CATALOG_SCHEMA as unknown as LibraryJSONSchema;
export const openUiLibrary = {
  ...createLibrary({ root: 'Col', components, functions }),
  toJSONSchema: () => openUiSchema,
};
