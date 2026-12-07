/** Composer controls shared by the Web hosts. Keep IDs stable for the
 * editor, layout and streaming integrations. The host supplies the actions. */
import type { ReactNode } from 'react';
import { uiRadius, uiStep } from '@socrates/theme';
import { dataAttributes } from '../domProps';
import { useUiTheme } from '../primitives/theme';
import { UiText } from '../primitives/UiText';
import { UiIcon } from '../primitives/UiIcon';
import { usePressFeedback } from '../primitives/UiButton';

export interface ComposerToolsControl {
  label: string;
  /** Web 宿主的 i18n 键，输出为 data-i18n-title / data-i18n-aria，切换语言时由宿主重新翻译。 */
  i18nKey?: string;
  expanded: boolean;
  onPress: () => void;
}

export interface ComposerEffortControl {
  /** The pill is only drawn when the host wants it (phones, non-default level). */
  visible: boolean;
  /** "Effort" caption; hidden when `compact`. */
  caption: string;
  /** Visible model and reasoning status. */
  value: string;
  mark?: ReactNode;
  /** Mobile home uses the full reasoning label rather than a model chip. */
  quick?: boolean;
  /** Raw level id, mirrored to `data-effort`. */
  level: string;
  accessibilityLabel: string;
  expanded: boolean;
  onPress: () => void;
}

export interface ComposerMicControl {
  label: string;
  /** 同 ComposerToolsControl.i18nKey。 */
  i18nKey?: string;
  listening: boolean;
  /** Recording/transcribing glyph state. Omitted by hosts without dictation. */
  phase?: 'idle' | 'recording' | 'transcribing';
  /** Formatted "Recording 0:12" label shown to the left of the control. */
  timerLabel?: string;
  /** Phones hide the timer; the reference does the same. */
  showTimer?: boolean;
  /** Non-secure contexts cannot open the microphone. */
  disabled?: boolean;
  /** The idle landing promotes the real mic, never a second voice shortcut. */
  emphasized?: boolean;
  onPress: () => void;
}

export interface ComposerPrimaryControl {
  /** `stop` while a turn streams. */
  mode: 'send' | 'stop';
  label: string;
  /** Something to send (draft or attachment). */
  ready: boolean;
  /** Short beat after a submit, before the stream starts. */
  sending: boolean;
  /** The phone landing can hide an inactive send action. */
  hideWhenDisabled?: boolean;
  onPress: () => void;
  /** Empty-draft voice affordance (2026-11-26 phone reference): with nothing
   *  to send and no turn streaming, the action disc shows a waveform and
   *  starts dictation instead of sitting disabled. Omitted, or `null` while
   *  dictation is busy or unavailable, keeps the disabled send disc. */
  voice?: { label: string; onPress: () => void } | null;
}

export interface ComposerControlsProps {
  tools: ComposerToolsControl;
  effort?: ComposerEffortControl;
  mic: ComposerMicControl;
  primary: ComposerPrimaryControl;
  /** Hosts can use their licensed icon set without changing control semantics. */
  glyphs?: {
    plus?: ReactNode;
    effortChevron?: ReactNode;
    microphone?: (color: string) => ReactNode;
  };
  /** Phone rail: compact effort control. */
  compact?: boolean;
  /** Split the rail around the editor: `leading` draws only the tools
   *  control, `trailing` only effort / timer / mic / send. `all` (default)
   *  keeps the single rail used by the stacked composition. */
  part?: 'all' | 'leading' | 'trailing';
}

function RoundControl({
  id,
  control,
  label,
  i18nKey,
  expanded,
  pressed: ariaPressed,
  haspopup,
  voicePhase,
  filled,
  disabled,
  children,
  onPress,
}: {
  id: string;
  control: string;
  label: string;
  i18nKey?: string;
  expanded?: boolean;
  pressed?: boolean;
  haspopup?: 'menu' | 'dialog';
  voicePhase?: 'idle' | 'recording' | 'transcribing';
  filled?: boolean;
  disabled?: boolean;
  children: ReactNode;
  onPress: () => void;
}) {
  const { colors } = useUiTheme();
  const { pressed, hovered, handlers } = usePressFeedback();
  const active = expanded === true || ariaPressed === true;
  return (
    <button
      type="button"
      id={id}
      aria-label={label}
      aria-expanded={expanded}
      aria-pressed={ariaPressed}
      aria-haspopup={haspopup}
      aria-disabled={disabled}
      disabled={disabled}
      onClick={onPress}
      {...handlers}
      {...dataAttributes({
        composerControl: control,
        i18nTitle: i18nKey,
        i18nAria: i18nKey,
        voicePhase,
      })}
      style={{
        display: 'flex',
        width: 'var(--ui-composer-disc, 36px)',
        height: 'var(--ui-composer-disc, 36px)',
        margin: 0,
        padding: 0,
        border: 0,
        borderRadius: uiRadius.pill,
        alignItems: 'center',
        justifyContent: 'center',
        color: 'inherit',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 'var(--ui-opacity-disabled, 0.45)' : 1,
        backgroundColor: disabled
          ? 'transparent'
          : filled
            ? colors.action
            : pressed
              ? colors.fillPressed
              : active
                ? /* An open menu fills its trigger (the reference's filled
                     + disc while the attach sheet is up). */
                  colors.fillPressed
                : hovered
                  ? colors.fillHover
                  : 'transparent',
        transitionProperty: 'background-color, opacity',
        transitionDuration: '150ms',
      }}
    >
      {children}
    </button>
  );
}

export function ComposerControls({
  tools,
  effort,
  mic,
  primary,
  glyphs,
  compact = false,
  part = 'all',
}: ComposerControlsProps) {
  const { colors } = useUiTheme();
  const effortPress = usePressFeedback();
  const primaryPress = usePressFeedback();
  const stop = primary.mode === 'stop';
  const voiceDisc = !stop && !primary.ready && primary.voice ? primary.voice : null;
  const enabled = stop || primary.ready || voiceDisc !== null;
  const primaryDisabled = !enabled;
  const primaryHidden = primaryDisabled && primary.hideWhenDisabled;
  const micFilled = mic.phase === 'recording' || Boolean(mic.emphasized && !mic.disabled);
  const micColor = micFilled ? colors.onAction : mic.disabled ? colors.inkTertiary : colors.ink;
  const leading = part !== 'trailing';
  const trailing = part !== 'leading';
  return (
    <>
      {leading ? (
        <>
          <RoundControl
            id="composerToolsBtn"
            control="tools"
            label={tools.label}
            i18nKey={tools.i18nKey}
            expanded={tools.expanded}
            haspopup="menu"
            onPress={tools.onPress}
          >
            {glyphs?.plus ?? <UiIcon name="plus" size={20} color={colors.ink} />}
          </RoundControl>

          {part === 'all' ? (
            <div style={{ flex: 1, minWidth: 0 }} {...dataAttributes({ composerSpacer: '' })} />
          ) : null}
        </>
      ) : null}

      {trailing ? (
        <>
          {effort?.visible ? (
            <div
              {...dataAttributes({
                composerControl: 'effort',
                effort: effort.level,
                visible: 'true',
              })}
              style={{ display: 'flex', flexDirection: 'row' }}
            >
              <button
                type="button"
                id="effortTrigger"
                aria-label={effort.accessibilityLabel}
                aria-haspopup="dialog"
                aria-expanded={effort.expanded}
                onClick={effort.onPress}
                {...effortPress.handlers}
                {...dataAttributes({
                  chatConfigTrigger: '',
                  effortChip: effort.quick ? 'quick' : undefined,
                })}
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: compact ? uiStep[50] : uiStep[50] + 2,
                  height: 'var(--ui-composer-disc, 36px)',
                  margin: 0,
                  paddingTop: 0,
                  paddingBottom: 0,
                  paddingLeft: compact ? uiStep[50] : uiStep[75],
                  paddingRight: uiStep[50],
                  borderRadius: uiRadius.pill,
                  borderWidth: 0,
                  borderStyle: 'solid',
                  borderColor: 'transparent',
                  /* The closed home shortcut reads as text, even after a touch. */
                  backgroundColor:
                    effort.expanded || (!effort.quick && effortPress.pressed)
                      ? colors.fillPressed
                      : !effort.quick && effortPress.hovered
                        ? colors.fillHover
                        : 'transparent',
                  color: 'inherit',
                  font: 'inherit',
                  cursor: 'pointer',
                  transitionProperty: 'background-color, border-color',
                  transitionDuration: '150ms',
                }}
              >
                {effort.mark}
                {compact || !effort.caption ? null : (
                  <UiText variant="labelSm" tone="secondary" numberOfLines={1}>
                    {effort.caption}
                  </UiText>
                )}
                {effort.value ? (
                  <UiText
                    variant={effort.quick ? 'body' : 'labelSm'}
                    tone={compact ? (effort.expanded ? 'ink' : 'secondary') : 'ink'}
                    numberOfLines={1}
                    style={compact ? { lineHeight: '18px' } : undefined}
                    aria-hidden
                    {...dataAttributes({ effortValue: '' })}
                  >
                    {effort.value}
                  </UiText>
                ) : null}
                {effort.quick && !effort.expanded
                  ? null
                  : (glyphs?.effortChevron ?? (
                      <UiIcon
                        name="chevron-down"
                        size={14}
                        color={effort.expanded ? colors.ink : colors.inkSecondary}
                      />
                    ))}
              </button>
            </div>
          ) : null}

          {mic.phase === 'recording' && mic.showTimer && mic.timerLabel ? (
            <UiText
              variant="eyebrow"
              tone="secondary"
              numberOfLines={1}
              aria-hidden
              {...dataAttributes({ composerVoiceTimer: '' })}
              style={{
                fontVariant: ['tabular-nums'],
                paddingHorizontal: uiStep[75],
                paddingVertical: uiStep[25],
                borderRadius: uiRadius.pill,
                backgroundColor: colors.fill,
              }}
            >
              {mic.timerLabel}
            </UiText>
          ) : null}

          {voiceDisc ? null : (
            <RoundControl
              id="composerMicBtn"
              control="mic"
              label={mic.label}
              i18nKey={mic.i18nKey}
              pressed={mic.listening}
              voicePhase={mic.phase}
              filled={micFilled}
              disabled={mic.disabled}
              onPress={mic.onPress}
            >
              {glyphs?.microphone?.(micColor) ?? <UiIcon name="mic" size={20} color={micColor} />}
            </RoundControl>
          )}

          <button
            type="button"
            id="composerPrimaryBtn"
            aria-label={voiceDisc ? voiceDisc.label : primary.label}
            aria-disabled={!enabled}
            disabled={!enabled}
            onClick={voiceDisc ? voiceDisc.onPress : primary.onPress}
            {...primaryPress.handlers}
            {...dataAttributes({
              composerControl: 'send',
              stop: stop ? '1' : '0',
              ready: primary.ready ? 'true' : 'false',
              sending: primary.sending ? 'true' : 'false',
              voice: voiceDisc ? 'true' : 'false',
            })}
            style={{
              // Keep the empty landing's send slot out of focus and hit testing
              // without moving the neighbouring microphone on the first letter.
              display: 'flex',
              visibility: primaryHidden ? 'hidden' : undefined,
              width: 'var(--ui-composer-disc, 36px)',
              height: 'var(--ui-composer-disc, 36px)',
              /* No margin shorthand here: the phone rail widens the gap
                 around this control so its hit slop meets the mic's instead
                 of overlapping it. */
              padding: 0,
              border: 0,
              borderRadius: uiRadius.pill,
              alignItems: 'center',
              justifyContent: 'center',
              /* The action accent carries the primary affordance, matching the
                 reference's blue send/voice disc. The disabled state keeps a
                 quiet but readable fill instead of the accent. */
              backgroundColor: primaryDisabled ? colors.fill : colors.action,
              color: 'inherit',
              cursor: enabled ? 'pointer' : 'default',
              opacity: primaryDisabled
                ? primaryHidden
                  ? 0
                  : 1
                : primaryPress.pressed || primary.sending
                  ? 0.78
                  : primaryPress.hovered
                    ? 0.9
                    : 1,
              transitionProperty: 'background-color, opacity',
              transitionDuration: '150ms',
            }}
          >
            <div id="composerPrimaryBtnContent">
              <UiIcon
                name={stop ? 'stop' : voiceDisc ? 'waveform' : 'arrow-up'}
                size={voiceDisc ? 20 : 18}
                color={primaryDisabled ? colors.inkTertiary : colors.onAction}
              />
            </div>
          </button>
        </>
      ) : null}
    </>
  );
}
