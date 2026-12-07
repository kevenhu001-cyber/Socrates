import { Icon } from '../../icons/Icon';
import { SurfaceButton } from '../v3/button';

/** An applied filter, removed as one action. The caller owns state and focus return. */
export function PageFilterChip({
  label,
  removeLabel,
  onRemove,
}: Readonly<{ label: string; removeLabel: string; onRemove: () => void }>) {
  return (
    <SurfaceButton className="ui-page-filter-chip" aria-label={removeLabel} onClick={onRemove}>
      <span>{label}</span>
      <Icon name="close" size={14} aria-hidden="true" />
    </SurfaceButton>
  );
}
