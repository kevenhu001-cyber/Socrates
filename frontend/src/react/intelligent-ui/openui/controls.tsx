import { DatePicker as SdkDatePicker } from '@openai/apps-sdk-ui/components/DatePicker';
import { Slider as SdkSlider } from '@openai/apps-sdk-ui/components/Slider';
import { DateTime } from 'luxon';
import { MathText } from '../../rn/useInlineMath';
import { Label as ShadcnLabel } from '../../ui/v3/form';
import { Input as ShadcnInput } from '../../ui/v3/input';
import { Checkbox as UiCheckbox } from '../../ui/v3/checkbox';
import { formatCalendarDate, parseCalendarDate } from '../../ui/v3/calendarDate';
import { Textarea as ShadcnTextarea } from '../../ui/v3/textarea';
import { NativeSelect as ShadcnNativeSelect } from '../../ui/v3/native-select';
import { NativeControl as ShadcnNativeControl } from '../../ui/NativeControl';
import { Button as UiButton } from '../../ui/Button';
import { Button as SurfaceButton } from '../../ui/v3/button';
// Adapted from thesysdev/open-intelligent-ui (MIT); see LICENSE.
import {
  action,
  defineComponent,
  reactive,
  useFormName,
  useIsStreaming,
  useStateField,
  useTriggerAction,
} from '@openuidev/react-lang';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { z } from 'zod/v4';
import { Glyph } from './glyph';
import {
  bg,
  children,
  color,
  onColor,
  cx,
  option,
  radius,
  radiusSchema,
  space,
  textOf,
  toOption,
  type Option,
} from './style';

type Plan = Parameters<ReturnType<typeof useTriggerAction>>[2];

/** Host requests must be explicit; missing actions never send button labels to chat. */
function useRunAction() {
  const trigger = useTriggerAction();
  const formName = useFormName();
  return (message: string, plan: unknown) => {
    if (plan) void trigger(message, formName, plan as Plan);
  };
}

/** The state key of a control: its label, its statement name, or a generated id. */
function useFieldName(label: unknown, statementId?: string) {
  const id = useId();
  return (typeof label === 'string' && label) || statementId || id;
}

interface SliderDisplayProps {
  min: number;
  max: number;
  step?: number;
  unit?: string;
  marks?: { value: number; label: string }[];
}

function sliderDisplay(props: SliderDisplayProps, fieldValue: unknown) {
  const min = Number.isFinite(props.min) ? props.min : 0;
  const max = Number.isFinite(props.max) && props.max > min ? props.max : min + 100;
  const step = props.step && props.step > 0 ? props.step : 1;
  const raw = typeof fieldValue === 'number' ? fieldValue : Number(fieldValue);
  const value = Number.isFinite(raw) ? Math.min(max, Math.max(min, raw)) : min;
  const unit = props.unit ?? '';
  const prefix = /^[$€£¥₹]/.test(unit);
  const [digits, exponent] = String(step).split('e');
  const decimals = (digits.split('.')[1]?.length ?? 0) - Number(exponent ?? 0);
  const formatted = value.toLocaleString('en-US', {
    maximumFractionDigits: Math.min(20, Math.max(2, decimals)),
  });
  const readout = prefix ? `${unit}${formatted}` : `${formatted}${unit}`;
  const marks = (props.marks ?? []).filter(
    (mark) => mark && Number.isFinite(mark.value) && mark.value >= min && mark.value <= max,
  );
  return { min, max, step, value, readout, marks };
}

function Field({ label, children: content }: Readonly<{ label?: string; children: ReactNode }>) {
  if (!label) return <>{content}</>;
  return (
    <ShadcnLabel className="iui-field">
      <span className="iui-label">
        <MathText text={label} />
      </span>
      {content}
    </ShadcnLabel>
  );
}

// Translate the public OpenUI variants into the host design system.
const ACTION_VARIANTS = {
  solid: 'default',
  outline: 'outline',
  soft: 'secondary',
  ghost: 'ghost',
} as const;

// Actions
export const Button = defineComponent({
  name: 'Button',
  props: z.object({
    label: z.string(),
    action: action().optional(),
    variant: z.enum(['solid', 'outline', 'soft', 'ghost']).optional(),
    color: z.enum(['primary', 'danger', 'success']).optional(),
    size: z.enum(['sm', 'md', 'lg']).optional(),
    icon: z.string().optional(),
    disabled: z.boolean().optional(),
    block: z.boolean().optional(),
  }),
  description: 'icon is a registry glyph name.',
  component: function ButtonView({ props }) {
    const run = useRunAction();
    const streaming = useIsStreaming();
    const label = String(props.label ?? '');
    return (
      <SurfaceButton
        type="button"
        variant={
          props.color === 'danger' ? 'destructive' : ACTION_VARIANTS[props.variant ?? 'solid']
        }
        size={props.size === 'sm' ? 'sm' : props.size === 'lg' ? 'touch' : 'lg'}
        className={cx('iui-button', props.block && 'iui-block')}
        disabled={!!props.disabled || streaming || !props.action}
        onClick={() => run(label, props.action)}
      >
        {props.icon ? <Glyph name={props.icon} size={props.size === 'sm' ? 14 : 16} /> : null}
        <MathText text={label} />
      </SurfaceButton>
    );
  },
});

export const IconButton = defineComponent({
  name: 'IconButton',
  props: z.object({
    icon: z.string(),
    action: action().optional(),
    label: z.string().optional(),
    variant: z.enum(['outline', 'ghost', 'solid']).optional(),
  }),
  description: 'Round icon-only button; label is read aloud.',
  component: function IconButtonView({ props }) {
    const run = useRunAction();
    const streaming = useIsStreaming();
    const label = props.label || String(props.icon ?? '');
    return (
      <SurfaceButton
        type="button"
        className="iui-icon-button"
        variant={ACTION_VARIANTS[props.variant ?? 'outline']}
        size="icon-sm"
        aria-label={label}
        title={props.label || undefined}
        disabled={streaming || !props.action}
        onClick={() => run(label, props.action)}
      >
        <Glyph name={props.icon} size={16} />
      </SurfaceButton>
    );
  },
});

export const Pressable = defineComponent({
  name: 'Pressable',
  props: z.object({
    children,
    action: action().optional(),
    selected: z.boolean().optional(),
    padding: z.number().optional(),
    background: color.optional(),
    radius: radiusSchema.optional(),
  }),
  description: 'Makes any content clickable, such as a tile or a swatch.',
  component: function PressableView({ props, renderNode }) {
    const run = useRunAction();
    const streaming = useIsStreaming();
    const ref = useRef<HTMLDivElement>(null);
    const press = () => {
      if (!streaming) run(textOf(ref.current), props.action);
    };
    // Clicks meant for a control inside the tile stay with that control.
    const onClick = (event: MouseEvent<HTMLDivElement>) => {
      const target = (event.target as Element).closest(
        'button,a,input,select,textarea,label,[role=button]',
      );
      if (target === event.currentTarget) press();
    };
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' '))
        return;
      event.preventDefault();
      press();
    };
    return (
      <div
        ref={ref}
        role="button"
        tabIndex={0}
        aria-pressed={props.selected === undefined ? undefined : !!props.selected}
        aria-disabled={streaming || undefined}
        className={cx('iui-pressable', props.selected && 'is-selected')}
        style={{
          padding: space(props.padding),
          background: bg(props.background),
          ...onColor(props.background),
          borderRadius: radius(props.radius),
        }}
        onClick={onClick}
        onKeyDown={onKeyDown}
      >
        {renderNode(props.children)}
      </div>
    );
  },
});

// Inputs
export const Input = defineComponent({
  name: 'Input',
  props: z.object({
    value: reactive(z.union([z.string(), z.number()])),
    label: z.string().optional(),
    type: z.enum(['text', 'number']).optional(),
    placeholder: z.string().optional(),
  }),
  description: 'Text or number field; a number field stores numbers.',
  component: function InputView({ props, statementId }) {
    const field = useStateField(useFieldName(props.label, statementId), props.value);
    const numeric = props.type === 'number';
    // A number field shows what is typed ("1." or "-") until it parses.
    const [draft, setDraft] = useState<string | null>(null);
    const shown =
      draft ??
      (numeric
        ? typeof field.value === 'number'
          ? String(field.value)
          : String(field.value ?? '')
        : String(field.value ?? ''));
    return (
      <Field label={props.label}>
        <ShadcnInput
          variant="plain"
          className="iui-input"
          type="text"
          inputMode={numeric ? 'decimal' : undefined}
          value={shown}
          placeholder={props.placeholder}
          aria-label={props.label ? undefined : props.placeholder}
          onChange={(event) => {
            const text = event.target.value;
            if (!numeric) return field.setValue(text);
            setDraft(text);
            const parsed = Number(text.replace(/,/g, ''));
            if (text.trim() === '') field.setValue(null as unknown as number);
            else if (Number.isFinite(parsed)) field.setValue(parsed);
          }}
          onBlur={() => setDraft(null)}
        />
      </Field>
    );
  },
});

export const NumberField = defineComponent({
  name: 'NumberField',
  props: z.object({
    value: reactive(z.number()),
    label: z.string(),
    min: z.number().optional(),
    max: z.number().optional(),
    step: z.number().positive().optional(),
  }),
  description:
    'Precise numeric input with keyboard stepping. Bind the first argument to numeric state. Initial value must be within the optional inclusive bounds. Omit bounds with null and put units in the label.',
  component: function NumberFieldView({ props, statementId }) {
    const field = useStateField(useFieldName(props.label, statementId), props.value);
    const [draft, setDraft] = useState<string | null>(null);
    return (
      <Field label={props.label}>
        <ShadcnInput
          variant="plain"
          className="iui-input iui-number-field"
          type="number"
          value={draft ?? field.value ?? ''}
          min={props.min}
          max={props.max}
          step={props.step ?? 1}
          aria-invalid={draft !== null || undefined}
          onChange={(event) => {
            const { value, valueAsNumber, validity } = event.currentTarget;
            if (
              !Number.isFinite(valueAsNumber) ||
              validity.rangeUnderflow ||
              validity.rangeOverflow
            ) {
              setDraft(value);
              return;
            }
            setDraft(null);
            field.setValue(valueAsNumber);
          }}
          onBlur={() => setDraft(null)}
        />
      </Field>
    );
  },
});

export const TextArea = defineComponent({
  name: 'TextArea',
  props: z.object({
    value: reactive(z.string()),
    label: z.string().optional(),
    placeholder: z.string().optional(),
    rows: z.number().optional(),
  }),
  description: '',
  component: function TextAreaView({ props, statementId }) {
    const field = useStateField(useFieldName(props.label, statementId), props.value);
    return (
      <Field label={props.label}>
        <ShadcnTextarea
          variant="plain"
          className="iui-input iui-textarea"
          rows={Math.min(20, Math.max(2, Math.round(props.rows ?? 3)))}
          value={String(field.value ?? '')}
          placeholder={props.placeholder}
          aria-label={props.label ? undefined : props.placeholder}
          onChange={(event) => field.setValue(event.target.value)}
        />
      </Field>
    );
  },
});

const options = z.array(option);
const optionList = (value: unknown) =>
  Array.isArray(value) ? (value.flat() as Option[]).filter((o) => o != null).map(toOption) : [];

export const Select = defineComponent({
  name: 'Select',
  props: z.object({
    value: reactive(z.string()),
    options,
    label: z.string().optional(),
    placeholder: z.string().optional(),
  }),
  description: 'Dropdown, for long option lists.',
  component: function SelectView({ props, statementId }) {
    const field = useStateField(useFieldName(props.label, statementId), props.value);
    const choices = optionList(props.options);
    const value = field.value == null ? '' : String(field.value);
    return (
      <Field label={props.label}>
        <ShadcnNativeSelect
          className="iui-input iui-select"
          value={value}
          aria-label={props.label ? undefined : props.placeholder}
          onChange={(event) => field.setValue(event.target.value)}
        >
          {(props.placeholder || !choices.some((o) => o.value === value)) && (
            <option value="" disabled>
              {props.placeholder ?? 'Choose…'}
            </option>
          )}
          {choices.map((o, i) => (
            <option key={`${o.value}-${i}`} value={o.value}>
              {o.label}
            </option>
          ))}
        </ShadcnNativeSelect>
      </Field>
    );
  },
});

export const SegmentedControl = defineComponent({
  name: 'SegmentedControl',
  props: z.object({ value: reactive(z.string()), options, block: z.boolean().optional() }),
  description: '2 to 4 short choices in a row.',
  component: function SegmentedView({ props, statementId }) {
    const field = useStateField(useFieldName(undefined, statementId), props.value);
    const value = field.value == null ? '' : String(field.value);
    const choices = optionList(props.options);
    const selected = choices.findIndex((o) => o.value === value);
    return (
      <div
        className={cx('iui-segmented', props.block && 'iui-block')}
        role="radiogroup"
        onKeyDown={(event) => {
          const buttons = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
          );
          const current = buttons.indexOf(event.target as HTMLButtonElement);
          if (current < 0 || !choices.length) return;
          const offset =
            event.key === 'ArrowRight' || event.key === 'ArrowDown'
              ? 1
              : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                ? -1
                : 0;
          if (!offset && event.key !== 'Home' && event.key !== 'End') return;
          event.preventDefault();
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? choices.length - 1
                : (current + offset + choices.length) % choices.length;
          field.setValue(choices[next].value);
          buttons[next]?.focus();
        }}
      >
        {choices.map((o, i) => (
          <UiButton
            key={`${o.value}-${i}`}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            tabIndex={i === Math.max(0, selected) ? 0 : -1}
            className={cx(o.value === value && 'is-selected')}
            onClick={() => field.setValue(o.value)}
          >
            <MathText text={o.label} />
          </UiButton>
        ))}
      </div>
    );
  },
});

export const Slider = defineComponent({
  name: 'Slider',
  props: z.object({
    value: reactive(z.number()),
    min: z.number(),
    max: z.number(),
    step: z.number().optional(),
    label: z.string().optional(),
    unit: z.string().optional(),
    marks: z.array(z.object({ value: z.number(), label: z.string() })).optional(),
  }),
  description: 'Shows label and value; unit like "%" or "$" formats the value.',
  component: function SliderView({ props, statementId }) {
    const field = useStateField(useFieldName(props.label, statementId), props.value);
    const { min, max, step, value, readout, marks } = sliderDisplay(props, field.value);
    const labelId = useId();
    const railRef = useRef<HTMLSpanElement>(null);
    useLayoutEffect(() => {
      const rail = railRef.current;
      const thumb = rail?.querySelector('[role="slider"]');
      rail?.setAttribute('data-iui-slider-track', '');
      // The pinned SDK forwards the root ref, not ARIA props to the thumb.
      if (props.label) {
        thumb?.setAttribute('aria-labelledby', labelId);
        thumb?.removeAttribute('aria-label');
      } else {
        thumb?.removeAttribute('aria-labelledby');
        thumb?.setAttribute('aria-label', displayLanguage() === 'zh-CN' ? '数值' : 'Value');
      }
      thumb?.setAttribute('aria-valuetext', readout);
    }, [labelId, props.label, readout]);

    return (
      <div className="iui-slider">
        {(props.label || props.unit) && (
          <div className="iui-slider-head">
            <span id={labelId} className="iui-label">
              <MathText text={props.label} />
            </span>
            <output>{readout}</output>
          </div>
        )}
        <SdkSlider
          ref={railRef}
          className="iui-slider-rail"
          min={min}
          max={max}
          step={step}
          value={value}
          trackColor="var(--ui-bg-control)"
          rangeColor="var(--ui-text-secondary)"
          onChange={(next) => field.setValue(next)}
        />
        {marks.length > 0 && (
          <div className="iui-slider-marks" aria-hidden>
            {marks.map((m, i) => {
              const at = (m.value - min) / (max - min);
              return (
                <span
                  key={i}
                  className={cx(at <= 0.02 && 'is-start', at >= 0.98 && 'is-end')}
                  style={{
                    left: `calc(var(--ui-space-sm) + (100% - var(--ui-space-sm) * 2) * ${at})`,
                  }}
                >
                  <MathText text={m.label} />
                </span>
              );
            })}
          </div>
        )}
      </div>
    );
  },
});

export const Checkbox = defineComponent({
  name: 'Checkbox',
  props: z.object({
    checked: reactive(z.boolean()),
    label: z.string(),
    lineThrough: z.boolean().optional(),
  }),
  description: 'lineThrough strikes the label when checked, for to-do lists.',
  component: function CheckboxView({ props, statementId }) {
    const field = useStateField(useFieldName(props.label, statementId), props.checked);
    const checked = field.value === true;
    return (
      <UiCheckbox
        className={cx('iui-check', checked && props.lineThrough && 'is-done')}
        checked={checked}
        label={
          <span>
            <MathText text={props.label} />
          </span>
        }
        onCheckedChange={(next) => field.setValue(next)}
      />
    );
  },
});

const choice = z.union([
  z.string(),
  z.object({ value: z.string(), label: z.string(), description: z.string().optional() }),
]);
type Choice = { value: string; label: string; description?: string };
const choiceList = (value: unknown): Choice[] =>
  Array.isArray(value)
    ? (value.flat() as (string | Choice)[])
        .filter((o) => o != null)
        .map((o) => (typeof o === 'string' ? { value: o, label: o } : o))
    : [];

export const RadioGroup = defineComponent({
  name: 'RadioGroup',
  props: z.object({
    value: reactive(z.string()),
    options: z.array(choice),
    label: z.string().optional(),
    variant: z.enum(['list', 'pills', 'cards']).optional(),
  }),
  description: 'pills for short choices; cards for choices that need a description line.',
  component: function RadioGroupView({ props, statementId }) {
    const field = useStateField(useFieldName(props.label, statementId), props.value);
    const name = useId();
    const value = field.value == null ? '' : String(field.value);
    const variant = props.variant ?? 'list';
    return (
      <fieldset className={cx('iui-radio-group', `iui-radio-${variant}`)}>
        {props.label ? (
          <legend className="iui-label">
            <MathText text={props.label} />
          </legend>
        ) : null}
        <div>
          {choiceList(props.options).map((o, i) => (
            <ShadcnLabel
              key={`${o.value}-${i}`}
              className={cx(
                variant === 'list' ? 'iui-check' : 'iui-choice',
                o.value === value && 'is-selected',
              )}
            >
              <ShadcnNativeControl
                type="radio"
                name={name}
                checked={o.value === value}
                onChange={() => field.setValue(o.value)}
              />
              <span className="iui-choice-text">
                <span>
                  <MathText text={o.label} />
                </span>
                {o.description ? (
                  <span className="iui-choice-description">
                    <MathText text={o.description} />
                  </span>
                ) : null}
              </span>
            </ShadcnLabel>
          ))}
        </div>
      </fieldset>
    );
  },
});

function displayLanguage() {
  return globalThis.document?.documentElement.lang.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
}

const ENGLISH_WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const CHINESE_WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

function translateCalendarWeekdays(calendar: Element) {
  const weekdays = calendar.querySelector(':scope > div:first-of-type');
  for (const day of weekdays?.children ?? []) {
    const index = ENGLISH_WEEKDAYS.indexOf(day.textContent ?? '');
    if (index !== -1) day.textContent = CHINESE_WEEKDAYS[index];
  }
}

function nameCalendarDays(calendar: Element, language: string) {
  const monthLabel = calendar.querySelector('p')?.textContent ?? '';
  const month = [language, 'en', DateTime.local().locale]
    .map((locale) => DateTime.fromFormat(monthLabel, 'LLLL yyyy', { locale }))
    .find((date) => date.isValid);
  for (const day of calendar.querySelectorAll('button')) {
    const date = month?.set({ day: Number(day.textContent) }).setLocale(language);
    const name = date?.isValid ? date.toLocaleString(DateTime.DATE_FULL) : (day.textContent ?? '');
    day.setAttribute('aria-label', name);
    day.setAttribute('aria-pressed', String(Boolean(day.closest('[data-is-selected]'))));
  }
}

/** The pinned SDK doesn't expose slots for names or localized weekday headers.
 * Add them to the one calendar that belongs to this trigger, not other portals. */
function nameCalendar(dialog: HTMLElement, language: 'zh-CN' | 'en') {
  const zh = language === 'zh-CN';
  dialog.setAttribute('aria-label', zh ? '选择日期' : 'Choose date');
  const [previous, next] = Array.from(dialog.querySelectorAll('button')).filter(
    (button) => !button.closest('[data-calendar]'),
  );
  previous?.setAttribute('aria-label', zh ? '上一月' : 'Previous month');
  next?.setAttribute('aria-label', zh ? '下一月' : 'Next month');
  for (const calendar of dialog.querySelectorAll('[data-calendar]')) {
    if (zh) translateCalendarWeekdays(calendar);
    nameCalendarDays(calendar, language);
  }
}

export const DatePicker = defineComponent({
  name: 'DatePicker',
  props: z.object({
    value: reactive(z.string()),
    label: z.string().optional(),
    min: z.string().optional(),
    max: z.string().optional(),
  }),
  description: 'Dates are "YYYY-MM-DD".',
  component: function DatePickerView({ props, statementId }) {
    const field = useStateField(useFieldName(props.label, statementId), props.value);
    const language = displayLanguage();
    const zh = language === 'zh-CN';
    const id = useId();
    const labelId = useId();
    const root = useRef<HTMLDivElement>(null);
    const value = parseCalendarDate(field.value, language);
    const dateLabel = formatCalendarDate(value);
    const min = parseCalendarDate(props.min, language);
    const max = parseCalendarDate(props.max, language)?.endOf('day');
    const invalidRange = min && max && min.toMillis() > max.toMillis();

    useLayoutEffect(() => {
      const trigger = root.current?.querySelector<HTMLElement>('[role="button"]');
      if (!trigger) return;
      trigger.setAttribute('aria-labelledby', labelId);
      trigger.setAttribute(
        'aria-description',
        dateLabel || (zh ? '未选择日期' : 'No date selected'),
      );
      trigger.querySelector('button')?.setAttribute('aria-label', zh ? '清除日期' : 'Clear date');

      let dialog: HTMLElement | null = null;
      const calendarObserver = new MutationObserver(() => {
        if (dialog) nameCalendar(dialog, language);
      });
      const update = () => {
        const controls = trigger.getAttribute('aria-controls');
        const panel =
          trigger.getAttribute('aria-expanded') === 'true' && controls
            ? trigger.ownerDocument.querySelector<HTMLElement>(
                `[role="dialog"]#${CSS.escape(controls)}`,
              )
            : null;
        if (dialog === panel) return;
        calendarObserver.disconnect();
        dialog = panel;
        if (panel) {
          nameCalendar(panel, language);
          calendarObserver.observe(panel, { childList: true, subtree: true });
        }
      };
      let measure = 0;
      const triggerObserver = new MutationObserver(() => {
        cancelAnimationFrame(measure);
        measure = requestAnimationFrame(update);
      });
      triggerObserver.observe(trigger, { attributeFilter: ['aria-expanded', 'aria-controls'] });
      update();
      return () => {
        cancelAnimationFrame(measure);
        triggerObserver.disconnect();
        calendarObserver.disconnect();
      };
    }, [dateLabel, labelId, language, zh]);

    return (
      <div className="iui-field" ref={root}>
        <span id={labelId} className={props.label ? 'iui-label' : 'sr-only'}>
          <MathText text={props.label || (zh ? '日期' : 'Date')} />
        </span>
        <SdkDatePicker
          id={id}
          value={value}
          min={invalidRange ? undefined : (min ?? undefined)}
          max={invalidRange ? undefined : (max ?? undefined)}
          disabled={Boolean(invalidRange)}
          onChange={(date) => {
            field.setValue(formatCalendarDate(date));
            // The SDK does not always return focus after choosing a day with
            // a pointer (including reselecting the current value).
            requestAnimationFrame(() =>
              root.current
                ?.querySelector<HTMLElement>('[role="button"]')
                ?.focus({ preventScroll: true }),
            );
          }}
          align="start"
          size="2xl"
          pill={false}
          block
          clearable
          triggerDateFormat="yyyy-MM-dd"
          dropdownIconType="chevronDown"
          placeholder={zh ? '请选择日期' : 'Choose a date'}
        />
      </div>
    );
  },
});

const clock = (seconds: number) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
};

export const Timer = defineComponent({
  name: 'Timer',
  props: z.object({
    seconds: reactive(z.number()),
    label: z.string().optional(),
  }),
  description:
    'Countdown with start, pause and reset. It counts the bound seconds down to 0, so other statements can react, e.g. $left == 0.',
  component: function TimerView({ props, statementId }) {
    const field = useStateField(useFieldName(props.label, statementId), props.seconds);
    const streaming = useIsStreaming();
    const raw = typeof field.value === 'number' ? field.value : Number(field.value);
    const left = Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
    const [running, setRunning] = useState(false);
    // The ticking interval reads the latest value and setter, not the ones from when it started
    const live = useRef({ left, setValue: field.setValue });
    live.current = { left, setValue: field.setValue };
    // What Reset goes back to: the value when the countdown first started
    const [startedAt, setStartedAt] = useState<number | null>(null);

    useEffect(() => {
      if (!running) return;
      const id = setInterval(() => {
        const next = Math.max(0, live.current.left - 1);
        live.current.left = next;
        live.current.setValue(next);
        if (next === 0) setRunning(false);
      }, 1000);
      return () => clearInterval(id);
    }, [running]);

    const toggle = () => {
      if (!running && startedAt === null) setStartedAt(left);
      setRunning(!running);
    };
    const reset = () => {
      setRunning(false);
      if (startedAt !== null) field.setValue(startedAt);
      setStartedAt(null);
    };
    const done = left === 0 && startedAt !== null;
    return (
      <div
        className={cx('iui-timer', running && 'is-running', done && 'is-done')}
        role="timer"
        aria-label={props.label || 'Timer'}
      >
        <div className="iui-timer-read">
          {props.label && (
            <span className="iui-label">
              <MathText text={props.label} />
            </span>
          )}
          <span className="iui-timer-time">{clock(left)}</span>
        </div>
        <div className="iui-timer-actions">
          <SurfaceButton
            type="button"
            className="iui-button"
            variant="default"
            size="sm"
            disabled={streaming || left === 0}
            onClick={toggle}
          >
            <Glyph name={running ? 'pause' : 'play'} size={14} />
            {running ? 'Pause' : startedAt === null || left === 0 ? 'Start' : 'Resume'}
          </SurfaceButton>
          <SurfaceButton
            type="button"
            className="iui-button"
            variant="ghost"
            size="sm"
            disabled={streaming || startedAt === null}
            onClick={reset}
          >
            <Glyph name="rotate-ccw" size={14} />
            Reset
          </SurfaceButton>
        </div>
      </div>
    );
  },
});
