/* Flat colorful launcher glyphs for the More grid, drawn as SVG so they
   render identically on every platform (emoji do not). Two-tone shapes give
   the depth the reference design gets from its 3D icons. */

function FolderIcon({ back, front }: Readonly<{ back: string; front: string }>) {
  return (
    <svg viewBox="0 0 48 48" width="38" height="38" aria-hidden>
      <path
        d="M7 11a4 4 0 0 1 4-4h8.6c1 0 2 .4 2.7 1.1l3 3.3c.7.7 1.7 1.1 2.7 1.1h9a4 4 0 0 1 4 4v18.5a4 4 0 0 1-4 4H11a4 4 0 0 1-4-4Z"
        fill={back}
      />
      <path
        d="M7 20a4 4 0 0 1 4-4h26a4 4 0 0 1 4 4v15a4 4 0 0 1-4 4H11a4 4 0 0 1-4-4Z"
        fill={front}
      />
    </svg>
  );
}

export function LibraryGlyph() {
  return <FolderIcon back="#e8a83e" front="#f7cd67" />;
}

export function ProjectsGlyph() {
  return <FolderIcon back="#2f86d8" front="#54b0f2" />;
}

export function PluginsGlyph() {
  /* Classic jigsaw silhouette: crown knob, right knob, waist and foot
     sockets — the shape reads as "plugin" even at small sizes. */
  return (
    <svg viewBox="0 0 24 24" width="36" height="36" aria-hidden>
      <path
        fill="#43d494"
        d="M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"
      />
    </svg>
  );
}

export function ExamsGlyph() {
  return (
    <svg viewBox="0 0 48 48" width="38" height="38" aria-hidden>
      <rect x="12" y="6" width="24" height="34" rx="4" fill="#e9edf4" />
      <rect x="17" y="13" width="14" height="2.6" rx="1.3" fill="#aeb6c4" />
      <rect x="17" y="19.5" width="14" height="2.6" rx="1.3" fill="#aeb6c4" />
      <rect x="17" y="26" width="9" height="2.6" rx="1.3" fill="#c4cad6" />
      <g transform="rotate(40 33 33)">
        <rect x="30.7" y="22" width="4.6" height="13" rx="1.2" fill="#f5a83d" />
        <path d="M30.7 35h4.6l-2.3 5.4Z" fill="#f7d9a8" />
        <path d="M31.9 38.9h2.2l-1.1 2.5Z" fill="#5b4a36" />
        <rect x="30.7" y="22" width="4.6" height="2.6" rx="1.2" fill="#e2597a" />
      </g>
    </svg>
  );
}

export function ScheduledGlyph() {
  return (
    <svg viewBox="0 0 48 48" width="38" height="38" aria-hidden>
      <circle cx="24" cy="24" r="17" fill="#a78bfa" />
      <circle cx="24" cy="24" r="13" fill="#8b5cf6" />
      <path
        d="M24 16.5V24l5.5 3.5"
        stroke="#fff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}
