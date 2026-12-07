import { Icon, type IconName } from '../../icons/Icon';

const icons = {
  'arrow-right': 'arrowRight',
  check: 'check',
  'chevron-down': 'chevronDown',
  copy: 'copy',
  info: 'info',
  pause: 'pause',
  play: 'play',
  plus: 'plus',
  'rotate-ccw': 'rotateCcw',
  x: 'close',
} satisfies Record<string, IconName>;

/** A small local icon registry keeps arbitrary icon names out of the boot graph. */
export function Glyph({
  name,
  size = 18,
  className,
}: {
  name: unknown;
  size?: number;
  className?: string;
}) {
  const role = typeof name === 'string' ? icons[name as keyof typeof icons] : null;
  return role ? <Icon name={role} size={size} className={className} aria-hidden /> : null;
}
