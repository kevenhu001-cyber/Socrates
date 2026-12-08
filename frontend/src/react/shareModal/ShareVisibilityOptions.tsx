import { RadioGroup } from '@openai/apps-sdk-ui/components/RadioGroup';
import type { ShareVisibility } from '../../state/shareState';
import { shareText } from './shareText';

/* The SDK forwards unknown props to Radix but omits `orientation` from its
   public type; a vertical group still needs Up/Down to move the selection. */
const verticalKeyboard = { orientation: 'vertical' as const };

export function ShareVisibilityOptions({
  visibility,
  onSelect,
  disabled,
}: {
  visibility: ShareVisibility;
  onSelect: (visibility: ShareVisibility) => void;
  disabled?: boolean;
}) {
  const choices = [
    {
      value: 'public',
      label: shareText('share.publicTitle', 'Anyone with the link'),
      description: shareText(
        'share.publicDesc',
        'No sign-in required. Anyone who has the link can view this conversation.',
      ),
    },
    {
      value: 'private',
      label: shareText('share.privateTitle', 'Only you'),
      description: shareText(
        'share.privateDesc',
        'Must be logged into your account to view. Still shared via link.',
      ),
    },
  ] as const;

  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="share-field-label">{shareText('share.visibilityLabel', 'Link visibility')}</legend>
      <RadioGroup
        {...verticalKeyboard}
        direction="col"
        className="share-visibility"
        disabled={disabled}
        aria-label={shareText('share.visibilityLabel', 'Link visibility')}
        value={visibility}
        onChange={(next) => {
          if (next === 'public' || next === 'private') onSelect(next);
        }}
      >
        {choices.map(({ value, label, description }) => (
          <RadioGroup.Item
            key={value}
            value={value}
            block
            className="share-choice"
          >
            <div className="flex flex-col gap-0.5 text-left">
              <span className="text-sm font-medium text-foreground">{label}</span>
              <span className="text-xs text-muted-foreground">{description}</span>
            </div>
          </RadioGroup.Item>
        ))}
      </RadioGroup>
    </fieldset>
  );
}
