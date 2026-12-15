/**
 * Exam form and answer controls.
 *
 * @internal — these are exam-specific. If the settings surface needs the same
 * inputs, promote them to `primitives/` with native a11y review first.
 *
 * Grammar: hairline inset rings, `R.row` corners, the `H.row` 36px rung and
 * `look.ts` tokens only. Selection is a deeper ink ring plus the subtle fill;
 * no hue, no dots.
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import { uiType } from '@socrates/theme';
import { dataAttributes } from '../domProps';
import { domStyle } from '../domStyle';
import { UiIcon, type UiGlyphName } from '../primitives';
import { useUiTheme } from '../primitives/theme';
import { UiText } from '../primitives/UiText';
import { usePressFeedback } from '../primitives/UiButton';
import { H, R, S, insetRing, transition } from '../look';

const BUTTON_RESET: CSSProperties = {
  appearance: 'none',
  margin: 0,
  padding: 0,
  border: 0,
  background: 'transparent',
  color: 'inherit',
  font: 'inherit',
  cursor: 'pointer',
};

export function ExamLabel({ children }: { children: string }) {
  return (
    <UiText variant="labelSm" tone="secondary">
      {children}
    </UiText>
  );
}

function fieldBox(colors: ReturnType<typeof useUiTheme>['colors'], focused: boolean): object {
  return {
    borderRadius: R.row,
    backgroundColor: colors.card,
    boxShadow: focused ? insetRing(colors.hairlineFocus, 1.5) : insetRing(colors.hairlineStrong),
  };
}

export function ExamTextField({
  id,
  label,
  value,
  placeholder,
  autoComplete,
  onChange,
}: {
  id?: string;
  label: string;
  value: string;
  placeholder?: string;
  autoComplete?: 'off' | 'name' | 'url' | 'email';
  onChange(value: string): void;
}) {
  const { colors, fontFamily, typeScale } = useUiTheme();
  const [focused, setFocused] = useState(false);
  const step = uiType.body;
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: S[50] }}>
      <ExamLabel>{label}</ExamLabel>
      <input
        id={id}
        type="text"
        autoComplete={autoComplete}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.currentTarget.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={domStyle({
          ...fieldBox(colors, focused),
          boxSizing: 'border-box',
          width: '100%',
          height: H.option,
          borderWidth: 0,
          outline: 'none',
          paddingLeft: S[100],
          paddingRight: S[100],
          color: colors.ink,
          fontFamily,
          fontSize: Math.round(step.size * typeScale * 10) / 10,
        })}
      />
    </label>
  );
}

export function ExamTextArea({
  id,
  label,
  value,
  placeholder,
  onChange,
}: {
  id?: string;
  label: string;
  value: string;
  placeholder?: string;
  onChange(value: string): void;
}) {
  const { colors, fontFamily, typeScale } = useUiTheme();
  const [focused, setFocused] = useState(false);
  const step = uiType.body;
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: S[50] }}>
      <ExamLabel>{label}</ExamLabel>
      <textarea
        id={id}
        rows={3}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.currentTarget.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={domStyle({
          ...fieldBox(colors, focused),
          boxSizing: 'border-box',
          width: '100%',
          minHeight: 88,
          borderWidth: 0,
          outline: 'none',
          resize: 'vertical',
          paddingLeft: S[100],
          paddingRight: S[100],
          paddingTop: S[75],
          paddingBottom: S[75],
          color: colors.ink,
          fontFamily,
          fontSize: Math.round(step.size * typeScale * 10) / 10,
        })}
      />
    </label>
  );
}

function ChoiceButton({
  selected,
  children,
  onPress,
  role,
  checked,
}: {
  selected: boolean;
  children: ReactNode;
  onPress(): void;
  role: 'radio' | 'checkbox';
  checked: boolean;
}) {
  const { colors } = useUiTheme();
  const { hovered, handlers } = usePressFeedback();
  return (
    <button
      type="button"
      role={role}
      aria-checked={checked}
      onClick={onPress}
      {...handlers}
      style={BUTTON_RESET}
    >
      <span
        style={{
          display: 'flex',
          height: H.row,
          paddingLeft: S[200],
          paddingRight: S[200],
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: R.row,
          backgroundColor: selected ? colors.subtle : hovered ? colors.fill : colors.card,
          boxShadow: insetRing(selected ? colors.ink : colors.hairlineStrong, selected ? 1.5 : 1),
          ...transition('background-color, box-shadow', false),
        }}
      >
        <UiText variant="labelSm" tone={selected ? 'ink' : 'secondary'}>
          {children}
        </UiText>
      </span>
    </button>
  );
}

export function ExamSegmented<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id?: string;
  label: string;
  value: T;
  options: readonly { id: T; label: string }[];
  onChange(value: T): void;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: S[50] }}>
      <ExamLabel>{label}</ExamLabel>
      <div
        id={id}
        role="radiogroup"
        aria-label={label}
        style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', gap: S[50] }}
      >
        {options.map((option) => (
          <ChoiceButton
            key={option.id}
            role="radio"
            checked={option.id === value}
            selected={option.id === value}
            onPress={() => onChange(option.id)}
          >
            {option.label}
          </ChoiceButton>
        ))}
      </div>
    </div>
  );
}

export function ExamTypes({
  label,
  hint,
  selection,
  options,
  onChange,
}: {
  label: string;
  hint: string;
  selection: { mc: boolean; fb: boolean; sa: boolean };
  options: readonly { id: 'mc' | 'fb' | 'sa'; label: string }[];
  onChange(next: { mc: boolean; fb: boolean; sa: boolean }): void;
}) {
  const { colors } = useUiTheme();
  const count = Object.values(selection).filter(Boolean).length;
  return (
    <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      <legend style={{ padding: 0 }}>
        <ExamLabel>{label}</ExamLabel>
      </legend>
      <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: S[200] }}>
        {options.map((option) => (
          <label
            key={option.id}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: S[75],
              minHeight: H.option,
            }}
          >
            <input
              type="checkbox"
              checked={selection[option.id]}
              disabled={selection[option.id] && count === 1}
              onChange={(event) => onChange({ ...selection, [option.id]: event.target.checked })}
              style={{ appearance: 'auto', width: 16, height: 16, accentColor: colors.ink }}
            />
            <UiText variant="bodySm">{option.label}</UiText>
          </label>
        ))}
      </div>
      <UiText variant="labelSm" tone="secondary">
        {hint}
      </UiText>
    </fieldset>
  );
}

export function ExamIconButton({
  label,
  icon,
  onPress,
  disabled,
}: {
  label: string;
  icon: UiGlyphName;
  onPress(): void;
  disabled?: boolean;
}) {
  const { colors } = useUiTheme();
  const { hovered, handlers } = usePressFeedback();
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={disabled || undefined}
      disabled={disabled}
      onClick={onPress}
      {...handlers}
      style={{ ...BUTTON_RESET, cursor: disabled ? 'default' : 'pointer' }}
    >
      <span
        style={{
          display: 'flex',
          width: H.option,
          height: H.option,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: R.row,
          backgroundColor: hovered && !disabled ? colors.fill : colors.card,
          boxShadow: insetRing(colors.hairlineStrong),
          opacity: disabled ? 0.4 : 1,
        }}
      >
        <UiIcon name={icon} size={16} color={colors.inkSecondary} />
      </span>
    </button>
  );
}

export function ExamStepper({
  valueId,
  value,
  min,
  max,
  fewerLabel,
  moreLabel,
  onChange,
}: {
  valueId?: string;
  value: number;
  min: number;
  max: number;
  fewerLabel: string;
  moreLabel: string;
  onChange(value: number): void;
}) {
  const { colors } = useUiTheme();
  const clamp = (next: number) => Math.max(min, Math.min(max, next));
  return (
    <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: S[75] }}>
      <ExamIconButton
        label={fewerLabel}
        icon="minus"
        disabled={value <= min}
        onPress={() => onChange(clamp(value - 1))}
      />
      <UiText
        nativeID={valueId}
        variant="body"
        style={{ minWidth: 24, textAlign: 'center', color: colors.ink }}
      >
        {String(value)}
      </UiText>
      <ExamIconButton
        label={moreLabel}
        icon="plus"
        disabled={value >= max}
        onPress={() => onChange(clamp(value + 1))}
      />
    </div>
  );
}

export function ExamSelect({
  id,
  label,
  value,
  placeholder,
  options,
  emptyLabel,
  onChange,
}: {
  id?: string;
  label: string;
  value: string;
  placeholder: string;
  options: readonly { id: string; label: string }[];
  emptyLabel: string;
  onChange(id: string): void;
}) {
  const { colors, fontFamily, typeScale } = useUiTheme();
  const selectedId = options.find((option) => option.id === value)?.id ?? '';
  return (
    <label style={{ display: 'grid', gap: S[50] }}>
      <ExamLabel>{label}</ExamLabel>
      <select
        id={id}
        value={selectedId}
        disabled={!options.length}
        onChange={(event) => onChange(event.target.value)}
        {...dataAttributes({ examModelTrigger: 1 })}
        style={{
          boxSizing: 'border-box',
          width: '100%',
          minHeight: H.option,
          appearance: 'auto',
          border: `1px solid ${colors.hairlineStrong}`,
          borderRadius: R.row,
          background: colors.card,
          paddingInline: S[100],
          fontFamily,
          fontSize: uiType.body.size * typeScale,
          color: selectedId ? colors.ink : colors.inkSecondary,
        }}
      >
        {!selectedId && (
          <option value="" disabled>
            {options.length ? placeholder : emptyLabel}
          </option>
        )}
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ExamChoiceRow({
  letter,
  selected,
  disabled,
  verdict,
  onPress,
  children,
}: {
  letter: string;
  selected: boolean;
  disabled: boolean;
  verdict?: 'correct' | 'wrong';
  onPress?(): void;
  children: ReactNode;
}) {
  const { colors } = useUiTheme();
  const { hovered, handlers } = usePressFeedback();
  const ring =
    verdict === 'correct'
      ? colors.ink
      : verdict === 'wrong'
        ? colors.inkSecondary
        : selected
          ? colors.ink
          : colors.hairlineStrong;
  return (
    <button
      type="button"
      role={disabled ? undefined : 'radio'}
      aria-checked={disabled ? undefined : selected}
      aria-disabled={disabled || undefined}
      disabled={disabled}
      onClick={onPress}
      {...handlers}
      style={{ ...BUTTON_RESET, cursor: disabled ? 'default' : 'pointer' }}
    >
      <span
        style={{
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          gap: S[75],
          minHeight: H.option,
          paddingLeft: S[100],
          paddingRight: S[100],
          paddingTop: S[75],
          paddingBottom: S[75],
          borderRadius: R.row,
          backgroundColor:
            selected || verdict === 'correct'
              ? colors.subtle
              : hovered && !disabled
                ? colors.fill
                : colors.card,
          boxShadow: insetRing(ring, selected || verdict ? 1.5 : 1),
        }}
      >
        <UiText variant="labelSm" tone="secondary" style={{ width: 20 }}>
          {letter}
        </UiText>
        <span style={{ display: 'flex', flex: 1, minWidth: 0, flexDirection: 'column' }}>
          {children}
        </span>
        {verdict === 'correct' ? (
          <UiText variant="labelSm" tone="secondary">
            ✓
          </UiText>
        ) : null}
        {verdict === 'wrong' ? (
          <UiText variant="labelSm" tone="secondary">
            ✕
          </UiText>
        ) : null}
      </span>
    </button>
  );
}

/** Answer input inside a question card: aria-label only, no visible label. */
export function ExamAnswerField({
  label,
  value,
  placeholder,
  multiline,
  data,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  multiline?: boolean;
  data?: Record<string, string | number | undefined>;
  onChange(value: string): void;
}) {
  const { colors, fontFamily, typeScale } = useUiTheme();
  const [focused, setFocused] = useState(false);
  const step = uiType.body;
  const style: CSSProperties = domStyle({
    ...fieldBox(colors, focused),
    boxSizing: 'border-box',
    width: '100%',
    minHeight: multiline ? 88 : H.row,
    borderWidth: 0,
    outline: 'none',
    resize: multiline ? 'vertical' : 'none',
    paddingLeft: S[100],
    paddingRight: S[100],
    paddingTop: multiline ? S[75] : 0,
    paddingBottom: multiline ? S[75] : 0,
    color: colors.ink,
    fontFamily,
    fontSize: Math.round(step.size * typeScale * 10) / 10,
  });
  const shared = {
    'aria-label': label,
    value,
    placeholder,
    onChange: (event: { currentTarget: { value: string } }) => onChange(event.currentTarget.value),
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
    ...dataAttributes(data ?? {}),
    style,
  };
  return multiline ? <textarea rows={3} {...shared} /> : <input type="text" {...shared} />;
}

/** Read-only answer (results page and the share view). */
export function ExamAnswerDisplay({
  value,
  data,
}: {
  value: string;
  data?: Record<string, string | number | undefined>;
}) {
  const { colors } = useUiTheme();
  return (
    <div
      {...dataAttributes(data ?? {})}
      style={{
        display: 'flex',
        flexDirection: 'column',
        minHeight: H.row,
        justifyContent: 'center',
        paddingLeft: S[100],
        paddingRight: S[100],
        paddingTop: S[75],
        paddingBottom: S[75],
        borderRadius: R.row,
        backgroundColor: colors.subtle,
        boxShadow: insetRing(colors.hairlineStrong),
      }}
    >
      <UiText variant="body">{value}</UiText>
    </div>
  );
}
