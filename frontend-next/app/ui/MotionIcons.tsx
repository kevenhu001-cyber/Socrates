import type { UiIcon } from './icons';
import { useMotionSuppressed } from '../lib/motionPreference';
import styles from './motionIcons.module.css';

/** The same two strokes survive the drawer's open and close states.
 * These are Socrates' own vector coordinates, rather than video frames. */
export function NavigationMorphIcon({ open, size = 20 }: Readonly<{ open: boolean; size?: number }>) {
  const reduced = useMotionSuppressed();
  return (
    <svg
      className={styles.navigation}
      data-navigation-morph
      data-open={open || undefined}
      data-static={reduced || undefined}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path className={styles.menuUpper} d={open ? 'M9.5 4.5 L4 10 L9.5 15.5' : 'M3.5 6.5 L10 6.5 L16.5 6.5'} />
      <path className={styles.menuLower} d={open ? 'M4 10 L16.5 10' : 'M3.5 13.5 L11.5 13.5'} />
    </svg>
  );
}

type WorkMotionKind = 'web' | 'read' | 'image' | 'code';
type WorkMotionProps = Readonly<{
  tool: string;
  web: boolean;
  visual: boolean;
  code: boolean;
  fallback: UiIcon;
}>;

function workMotionKind({ tool, web, visual, code }: WorkMotionProps): WorkMotionKind | undefined {
  if (visual || /^(image_search|generate_image|render_visualization)$/.test(tool)) return 'image';
  if (web || tool === 'web_search' || tool === 'start_deep_research') return 'web';
  if (code) return 'code';
  if (/(?:^|_)(?:read|library|memory)(?:_|$)/i.test(tool)) return 'read';
  return undefined;
}

/** Only mounted for a real running tool; no timer or synthetic progress.
 * A settled tool returns to the supplied, already-familiar static glyph. */
export function RunningToolIcon(props: WorkMotionProps) {
  const reduced = useMotionSuppressed();
  const kind = workMotionKind(props);
  const Fallback = props.fallback;
  if (!kind) return <Fallback size={16} />;
  if (reduced) return <Fallback size={16} data-motion-glyph={kind} />;
  return (
    <svg
      className={styles.activity}
      data-motion-glyph={kind}
      width={16}
      height={16}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.55}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {kind === 'web' && (
        <>
          <circle cx="10" cy="10" r="7.5" />
          <path d="M2.5 10h15" />
          <ellipse className={styles.meridian} cx="10" cy="10" rx="3.8" ry="7.5" />
        </>
      )}
      {kind === 'read' && (
        <>
          <path d="M10 5.6C8 4.1 5.3 3.7 2.5 4.4V15c2.8-.7 5.5-.3 7.5 1.2 2-1.5 4.7-1.9 7.5-1.2V4.4c-2.8-.7-5.5-.3-7.5 1.2V16.2" />
          <path className={styles.page} d="M10 5.6c2-2.1 3.9-2.8 6.3-2.6v9.4c-2.4-.2-4.3.5-6.3 2.7" />
        </>
      )}
      {kind === 'image' && (
        <>
          <rect x="2.5" y="3.5" width="15" height="13" rx="2.4" />
          <circle cx="13.4" cy="7.1" r="1.45" />
          <path d="m3 13 4.1-4.25 4.45 4.65 2.15-2.15 3.2 3.2" />
          <path className={styles.scan} d="M5 2.5v15" />
        </>
      )}
      {kind === 'code' && (
        <>
          <rect x="2.5" y="3.5" width="15" height="13" rx="2.4" />
          <path d="m5.6 7.5 2.8 2.5-2.8 2.5" />
          <path className={styles.caret} d="M11 12.5h3.4" />
        </>
      )}
    </svg>
  );
}
