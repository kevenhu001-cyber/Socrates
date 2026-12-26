import type { ComponentType, SVGProps } from 'react';
import {
  Home,
  SidebarMenuMobile,
  DotsVertical,
  Sidebar,
  ComposeEditSquare,
  SidebarCollapseLeft,
  Search,
  GraduationCap,
  Clock,
  Settings,
  PlusComposer,
  ArrowUp,
  ArrowUpLg,
  ChevronDown,
  Collapse,
  DotsHorizontal,
  Paperclip,
  Stop,
  EditPencil,
  X,
  Check,
  ChevronRight,
  ArrowDown,
  SettingsWrench,
  Document,
  ExclamationMarkCircle,
  PlayOutline,
  PauseOutline,
  Trash,
  Link,
  Archive,
  ArrowLeft,
  ArrowRotateCcw,
  AvatarProfile,
  Bell,
  Brain,
  Calendar,
  Camera,
  Chat,
  CheckCircle,
  ChevronLeft,
  ColorTheme,
  Cube,
  DeepSearchTelescope,
  Download,
  ExternalLink,
  Eye,
  FileAudio,
  FileBlank,
  FileCode,
  FileImage,
  FilePresentation,
  FileSpreadsheet,
  FileUpload,
  FileVideo,
  FileZip,
  Help,
  ImageSquare,
  InfoCircle,
  Key,
  Language,
  LinkDisabledBold,
  Logout,
  Mail,
  MicLgDictate,
  Minus,
  Moon,
  Nodes,
  NotebookCheck,
  NotificationOffBell,
  Expand,
  ExpandLarge,
  CollapseLg,
  Pin,
  ShieldCheck,
  SoundOffSpeaker,
  SoundOnReadOutLoudSpeaker,
  Stack,
  Star,
  StarFilled,
  Storage,
  Sun,
  Tag,
  ThumbDown,
  ThumbUp,
  Unarchive,
  Unpin,
  Video,
  Notebook,
  Text as TextGlyph,
  PinFilled,
  SettingsSlider,
  Filter,
  Branch,
  Lightbulb,
  LightbulbGlow,
  Spin,
  EnterLogin,
  Notepad,
  Plus,
} from '@openai/apps-sdk-ui/components/Icon';

type IconProps = Omit<
  SVGProps<SVGSVGElement>,
  'role' | 'aria-label' | 'aria-labelledby' | 'focusable'
> & { size?: number };
export type UiIcon = ComponentType<IconProps>;

// Controls and adjacent text supply the name. Brand marks and data SVGs are separate.
function icon(Component: ComponentType<SVGProps<SVGSVGElement>>): UiIcon {
  return function AppIcon({ size = 20, ...props }: IconProps) {
    return <Component width={size} height={size} {...props} aria-hidden focusable="false" />;
  };
}

// A common 20-unit grid keeps the small transcript glyphs legible at 14–20px.
function outline(path: string): UiIcon {
  return function OutlineIcon({ size = 20, ...props }: IconProps) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth={size < 17 ? 1.75 : 1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        {...props}
        aria-hidden
        focusable="false"
      >
        <path d={path} />
      </svg>
    );
  };
}

function solid(path: string): UiIcon {
  return function SolidIcon({ size = 20, ...props }: IconProps) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="currentColor"
        {...props}
        aria-hidden
        focusable="false"
      >
        <path d={path} />
      </svg>
    );
  };
}

export const WrapCodeIcon = solid(
  'M10.33 12.668c.367 0 .665.298.665.665l.002 3.333a.665.665 0 0 1-1.33.001l-.002-3.334c0-.367.298-.665.665-.665Zm3.364-5.639a.665.665 0 0 1 .94 0l2.5 2.5c.26.26.26.682 0 .942l-2.5 2.5a.666.666 0 0 1-.94-.942l1.365-1.364H3.33a.665.665 0 1 1 0-1.33h11.728l-1.365-1.364a.666.666 0 0 1 0-.942ZM10.33 2.668c.367 0 .665.298.665.665l.002 3.333a.665.665 0 0 1-1.33.001l-.002-3.334c0-.367.298-.665.665-.665Z',
);
export const WrappedCodeIcon = solid(
  'M15.672 2.668c.367 0 .665.298.665.665l-.002 13.333a.665.665 0 0 1-1.33 0l.002-13.333c0-.367.298-.665.665-.665ZM9.586 6.002a3.582 3.582 0 0 1 0 7.163H5.777l.949.948a.665.665 0 1 1-.94.94l-2.084-2.082a.667.667 0 0 1 0-.94l2.083-2.085a.666.666 0 0 1 .94.942l-.947.947h3.808a2.251 2.251 0 0 0 0-4.503H4.169a.666.666 0 0 1 0-1.33h5.417Z',
);

export const CodeCopiedIcon: UiIcon = function CodeCopiedIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 17 17"
      fill="currentColor"
      {...props}
      aria-hidden
      focusable="false"
    >
      <path d="M12.8961 3.64101C13.1297 3.41418 13.4984 3.37523 13.7779 3.56581C14.0571 3.75635 14.1554 4.11331 14.0299 4.41347L13.9615 4.53847L7.71151 13.7045C7.59411 13.8767 7.4063 13.9877 7.19881 14.0072C6.99136 14.0267 6.78564 13.9533 6.63826 13.806L2.88826 10.056L2.79842 9.9457C2.6192 9.67407 2.64927 9.30496 2.88826 9.06581C3.12738 8.82669 3.49647 8.79676 3.76815 8.97597L3.8785 9.06581L7.03084 12.2182L12.8053 3.74941L12.8961 3.64101Z" />
    </svg>
  );
};

export const ArrowUpRightIcon = outline('M5 15 15 5M5.5 5H15v9.5');
export const GlobeIcon = outline(
  'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM2 10h16M10 2c-4.4 4-4.4 12 0 16 4.4-4 4.4-12 0-16Z',
);
export const CopyIcon: UiIcon = function CopyIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="currentColor"
      {...props}
      aria-hidden
      focusable="false"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M15.094 1.781a3.07 3.07 0 0 1 3.078 3.063v6.047a3.07 3.07 0 0 1-3.078 3.062H14v1.094a3.057 3.057 0 0 1-3.062 3.062H4.906a3.06 3.06 0 0 1-3.078-3.062V9.016a3.07 3.07 0 0 1 3.078-3.063H6v-1.11a3.067 3.067 0 0 1 3.063-3.062zm-10.188 5.5a1.73 1.73 0 0 0-1.734 1.735v6.03a1.72 1.72 0 0 0 1.734 1.735h6.032a1.73 1.73 0 0 0 1.734-1.734V9.016a1.74 1.74 0 0 0-1.735-1.735zM9.063 3.11a1.74 1.74 0 0 0-1.735 1.735v1.11h3.61A3.067 3.067 0 0 1 14 9.015v3.609h1.094a1.73 1.73 0 0 0 1.734-1.734V4.844a1.73 1.73 0 0 0-1.734-1.735z"
      />
    </svg>
  );
};

export const CodeCopyIcon: UiIcon = function CodeCopyIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 21 21"
      fill="currentColor"
      {...props}
      aria-hidden
      focusable="false"
    >
      <path d="M13.468 11.1216C13.468 10.4107 13.468 9.91717 13.4367 9.53369C13.4137 9.25191 13.3758 9.0622 13.3244 8.91846L13.2687 8.78858C13.1148 8.48652 12.8803 8.23344 12.593 8.05713L12.466 7.98584C12.308 7.90546 12.0963 7.84854 11.7209 7.81787C11.3374 7.78656 10.8439 7.78662 10.133 7.78662H7.29999C6.58895 7.78662 6.09562 7.78654 5.7121 7.81787C5.43015 7.84091 5.24064 7.87872 5.09686 7.93018L4.96698 7.98584C4.66487 8.13977 4.41184 8.37419 4.23554 8.66162L4.16522 8.78858C4.08477 8.94657 4.02794 9.15811 3.99725 9.53369C3.96594 9.91718 3.96503 10.4107 3.96503 11.1216V13.9546C3.96503 14.6656 3.96592 15.159 3.99725 15.5425C4.02796 15.9182 4.08471 16.1296 4.16522 16.2876L4.23554 16.4136C4.41185 16.7012 4.66472 16.9353 4.96698 17.0894L5.09686 17.146C5.24061 17.1974 5.43024 17.2343 5.7121 17.2573C6.09562 17.2887 6.58895 17.2896 7.29999 17.2896H10.133C10.8439 17.2896 11.3374 17.2886 11.7209 17.2573C12.0965 17.2266 12.308 17.1698 12.466 17.0894L12.593 17.019C12.8804 16.8427 13.1148 16.5897 13.2687 16.2876L13.3244 16.1577C13.3759 16.0139 13.4137 15.8244 13.4367 15.5425C13.468 15.159 13.468 14.6656 13.468 13.9546V11.1216ZM14.798 13.1196C15.2528 13.118 15.6011 13.1147 15.8879 13.0913C16.2634 13.0606 16.475 13.0038 16.633 12.9233L16.759 12.8521C17.0466 12.6757 17.2808 12.4228 17.4348 12.1206L17.4914 11.9907C17.5428 11.847 17.5797 11.6572 17.6027 11.3755C17.634 10.992 17.6349 10.4985 17.6349 9.7876V6.95459C17.6349 6.24355 17.6341 5.75022 17.6027 5.3667C17.5797 5.08484 17.5428 4.89522 17.4914 4.75147L17.4348 4.62158C17.2807 4.31933 17.0466 4.06645 16.759 3.89014L16.633 3.81982C16.475 3.73932 16.2636 3.68256 15.8879 3.65186C15.5044 3.62052 15.011 3.61963 14.3 3.61963H11.467C10.7561 3.61963 10.2626 3.62054 9.87909 3.65186C9.59738 3.67487 9.40759 3.71179 9.26386 3.76318L9.13397 3.81982C8.83175 3.97382 8.57885 4.20802 8.40253 4.49561L8.33124 4.62158C8.25079 4.77957 8.19396 4.99114 8.16327 5.3667C8.13984 5.65352 8.13561 6.00178 8.13397 6.45654H10.133C10.822 6.45654 11.3791 6.4559 11.8293 6.49268C12.2873 6.5301 12.6937 6.6093 13.0705 6.80127L13.2883 6.92334C13.7839 7.22739 14.1878 7.66313 14.4533 8.18408L14.5197 8.32666C14.6642 8.66318 14.7291 9.02433 14.7619 9.42529C14.7987 9.8755 14.798 10.4326 14.798 11.1216V13.1196ZM18.965 9.7876C18.965 10.4766 18.9657 11.0337 18.9289 11.4839C18.8961 11.8848 18.8311 12.246 18.6867 12.5825L18.6203 12.7251C18.3548 13.246 17.9509 13.6818 17.4553 13.9858L17.2365 14.1079C16.8599 14.2998 16.4541 14.3791 15.9963 14.4165C15.6592 14.444 15.2624 14.4481 14.7951 14.4497C14.7935 14.917 14.7894 15.3138 14.7619 15.6509C14.7292 16.0516 14.664 16.4122 14.5197 16.7485L14.4533 16.8911C14.1878 17.4122 13.7841 17.8487 13.2883 18.1528L13.0705 18.2749C12.6937 18.4669 12.2873 18.5461 11.8293 18.5835C11.3791 18.6203 10.822 18.6196 10.133 18.6196H7.29999C6.6109 18.6196 6.05394 18.6203 5.6037 18.5835C5.20305 18.5508 4.84233 18.4855 4.50604 18.3413L4.36347 18.2749C3.84243 18.0094 3.40584 17.6056 3.10175 17.1099L2.97968 16.8911C2.78787 16.5145 2.70849 16.1087 2.67108 15.6509C2.6343 15.2006 2.63495 14.6437 2.63495 13.9546V11.1216C2.63495 10.4326 2.63431 9.8755 2.67108 9.42529C2.7085 8.96729 2.78771 8.56084 2.97968 8.18408L3.10175 7.96631C3.40585 7.47049 3.84235 7.06679 4.36347 6.80127L4.50604 6.73486C4.84236 6.59059 5.20302 6.52542 5.6037 6.49268C5.9405 6.46516 6.33707 6.4601 6.80389 6.4585C6.8055 5.99167 6.81056 5.5951 6.83807 5.2583C6.87549 4.80047 6.95482 4.39471 7.14667 4.01807L7.26874 3.79932C7.5728 3.30371 8.00855 2.89973 8.52948 2.63428L8.67206 2.56787C9.00854 2.42345 9.36978 2.35844 9.77069 2.32568C10.2209 2.28891 10.778 2.28955 11.467 2.28955H14.3C14.9891 2.28955 15.546 2.2889 15.9963 2.32568C16.4541 2.3631 16.8599 2.44247 17.2365 2.63428L17.4553 2.75635C17.951 3.06044 18.3548 3.49703 18.6203 4.01807L18.6867 4.16065C18.8309 4.49694 18.8962 4.85765 18.9289 5.2583C18.9657 5.70854 18.965 6.2655 18.965 6.95459V9.7876Z" />
    </svg>
  );
};
export const ShareIcon = outline(
  'M10 12V2m-4 4 4-4 4 4M3 10v5a2.5 2.5 0 0 0 2.5 2.5h9A2.5 2.5 0 0 0 17 15v-5',
);
export const ReloadIcon = outline(
  'M17 3v5h-5M17 8a7.2 7.2 0 1 0-.5 5',
);
export const SuggestionArrowIcon = outline('M4 6v3.5A3.5 3.5 0 0 0 7.5 13H16m-3.5-3.5L16 13l-3.5 3.5');

export const SidebarIcon = icon(Sidebar);
/** Outlined panel toggle used by the mobile chat header. */
export function PanelIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      {...props}
    >
      <rect x="3.25" y="4.25" width="17.5" height="15.5" rx="4" />
      <path d="M8.75 4.5v15" />
    </svg>
  );
}
/** Split-pane workspace glyph: distinct from the navigation SidebarIcon. */
export function WorkspaceIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      {...props}
    >
      <rect x="3.25" y="4.25" width="17.5" height="15.5" rx="3.5" />
      <path d="M13.75 4.5v15" />
      <path d="M7 9h3.5M7 12h3.5" opacity="0.55" />
    </svg>
  );
}
export function ProjectScopeIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      {...props}
    >
      <g transform="translate(0.8 0)">
        <path d="M6.7 6h2.3M15 6h2.3" fill="none" opacity="0.45" />
        <path d="M10.2 8.6c-3 .1-3.2.6-2.5 3.7" fill="none" opacity="0.45" />
        <path d="M13.8 8.6c3 .1 3.2.6 2.5 3.7" fill="none" opacity="0.45" />
        <circle cx="4.6" cy="6" r="2.1" stroke="none" />
        <circle cx="19.4" cy="6" r="2.1" stroke="none" />
        <rect x="9.1" y="3.4" width="5.8" height="5.8" rx="1.8" stroke="none" />
        <rect x="4.2" y="11.7" width="5.6" height="5.9" rx="1.8" stroke="none" />
        <rect x="14.2" y="11.7" width="5.6" height="5.9" rx="1.8" stroke="none" />
      </g>
    </svg>
  );
}
/** Capability menu artwork: the multicolor image-creation glyph — light-blue
   sky tile, pale sun and golden hills — drawn as data artwork, not a control. */
export function ImageCreateColorIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      focusable="false"
      {...props}
    >
      <defs>
        <clipPath id="sc-image-tile">
          <rect x="4" y="4" width="16" height="16" rx="4.4" />
        </clipPath>
      </defs>
      <rect x="4" y="4" width="16" height="16" rx="4.4" fill="#73c4e9" />
      <g clipPath="url(#sc-image-tile)">
        <circle cx="15.4" cy="9.1" r="2.5" fill="#f6f7e2" />
        <path d="M2 20.4v-4.1c2.6-3.5 5-5.9 7.2-3.9l3.2 3.1c1.9 1.9 4.7 2 9.6 1.2v3.7z" fill="#f8de8e" />
        <path d="M11.4 20.4c1.5-2.6 3.2-4.7 5.1-3.4l5.5 3.4z" fill="#eed084" />
      </g>
    </svg>
  );
}
/** Capability menu artwork: the solid-blue deep-research telescope. */
export function ResearchTelescopeColorIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      focusable="false"
      {...props}
    >
      <g transform="rotate(-32 12 11)">
        <rect x="5.1" y="8.8" width="11.9" height="4.5" rx="2.25" fill="#4890f0" />
        <rect x="15.4" y="8.2" width="3.5" height="5.7" rx="1.75" fill="#78c0f0" />
        <rect x="3.7" y="9.9" width="2.1" height="2.3" rx="1.05" fill="#4890f0" />
      </g>
      <circle cx="12.2" cy="13.9" r="1.3" fill="#4890f0" />
      <path
        d="M12.2 14.6v1.1m0 0-3 4.5m3-4.5 3 4.5m-3-4.5v4.7"
        stroke="#4890f0"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
/** Capability menu artwork: the teal drawing scribble. */
export function CanvasScribbleColorIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="#58c9a2"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      {...props}
    >
      <path d="M5.6 8.2c.8-2.3 3-3.6 5-3.1 2.2.6 2.3 2.8.7 4.4-2 2-5.6 3-6.5 5.6-.7 2 .5 3.9 2.6 4.2 2.5.3 4.6-1.2 5.6-2.9.8-1.4 1.9-3.4 3.9-3.7 1.5-.2 2.9.8 2.9 2.4 0 2-2.1 3.2-3.9 3" />
    </svg>
  );
}
export const NewChatIcon = icon(ComposeEditSquare);
export const SidebarCollapseIcon = icon(SidebarCollapseLeft);
export const SearchIcon = icon(Search);
export const ProjectsIcon = outline(
  'M2 15V5a2 2 0 0 1 2-2h3l2.5 2.5H15a2 2 0 0 1 2 2v1M2 15l2.5-5a2 2 0 0 1 1.8-1.1h11a1.3 1.3 0 0 1 1.2 1.9l-2.4 5a2 2 0 0 1-1.8 1.1H4A2 2 0 0 1 2 15Z',
);
export const LibraryIcon = outline(
  'M7 4a2 2 0 0 1 2-2l6.5.4A2 2 0 0 1 17.4 4.5l-.5 8a2 2 0 0 1-1.6 1.9M4 6l5.6-.4 4.1 3.5.5 6.1a2 2 0 0 1-1.9 2.2l-7.2.5A2 2 0 0 1 3 16l-.7-7.9A2 2 0 0 1 4 6ZM9.6 5.6l.2 2.6a1.3 1.3 0 0 0 1.4 1.2l2.5-.3',
);
export function PluginsIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="currentColor"
      fillRule="evenodd"
      clipRule="evenodd"
      aria-hidden
      focusable="false"
      {...props}
    >
      <path d="M10.3123 1.85547C15.2771 1.85547 18.391 5.73725 18.0809 10.1797C17.9647 11.8429 17.0564 13.0834 15.8231 13.5879C14.7326 14.0337 13.47 13.8674 12.4461 13.0293C11.7934 13.5786 11.0359 13.9386 10.2449 14.0049C9.32652 14.0816 8.42804 13.757 7.70197 13.0029L7.66389 12.9639C7.642 12.9408 7.61006 12.9054 7.57014 12.8633C7.49037 12.7791 7.3782 12.6616 7.24982 12.5264C6.99227 12.2551 6.66818 11.9143 6.40217 11.6367L6.34357 11.5684C6.06899 11.2168 6.099 10.707 6.42756 10.3906L6.63459 10.1904L5.89533 9.4209C5.64063 9.15629 5.64831 8.73517 5.91291 8.48047C6.17753 8.22606 6.59874 8.23452 6.85334 8.49902L7.59357 9.26758L9.38557 7.54297L8.64533 6.77344C8.39063 6.50883 8.39831 6.08771 8.66291 5.83301C8.92752 5.57835 9.34866 5.58697 9.60334 5.85156L10.3436 6.62012L10.5604 6.41309C10.9126 6.07453 11.4734 6.08657 11.8104 6.44043L13.1072 7.80371C13.8503 8.56878 14.1444 9.47864 14.0252 10.3955C13.9486 10.9833 13.7041 11.5416 13.3485 12.0479C13.9958 12.5468 14.7208 12.6019 15.3192 12.3574C16.0315 12.0661 16.6687 11.3039 16.7537 10.0869C17.0141 6.35655 14.4499 3.18555 10.3123 3.18555C6.6529 3.18579 3.49073 5.98227 3.24494 9.50195C2.97008 13.4404 5.75621 16.7634 9.99787 16.7637C11.4792 16.7637 12.9444 16.412 13.9949 15.668C14.2945 15.4561 14.7094 15.527 14.9217 15.8262C15.134 16.1259 15.0632 16.5416 14.7635 16.7539C13.4191 17.7061 11.6557 18.0938 9.99787 18.0938C4.9396 18.0934 1.5924 14.0706 1.91779 9.40918C2.21615 5.13666 6.01184 1.85571 10.3123 1.85547ZM7.67072 11.04C7.8573 11.2357 8.04954 11.4365 8.21369 11.6094C8.34275 11.7453 8.45587 11.8647 8.53596 11.9492C8.57591 11.9914 8.60776 12.0257 8.62971 12.0488L8.66389 12.084C9.12159 12.5574 9.62959 12.7208 10.1336 12.6787C10.6588 12.6348 11.2424 12.3601 11.785 11.8379C12.3336 11.3098 12.6385 10.7414 12.7059 10.2246C12.77 9.7323 12.6301 9.21889 12.1502 8.72656L12.1444 8.7207L11.1571 7.68457L7.67072 11.04Z" />
    </svg>
  );
}
export const ExamsIcon = icon(GraduationCap);
export const ScheduledIcon = icon(Clock);
export const GearIcon = icon(Settings);
export const ComposerPlusIcon = solid(
  'M10 2.453c.484 0 .875.39.875.875v5.797h5.797c.484 0 .875.39.875.875 0 .484-.39.875-.875.875h-5.797v5.797c0 .484-.39.875-.875.875a.874.874 0 0 1-.875-.875v-5.797H3.328A.874.874 0 0 1 2.453 10c0-.484.39-.875.875-.875h5.797V3.328c0-.484.39-.875.875-.875',
);
export const ComposerSendIcon = solid(
  'M9.33467 16.6663V4.93978L4.6374 9.63704L4.1667 9.16634L3.69599 8.69661L9.52998 2.86263L9.63447 2.77767C9.8925 2.60753 10.2433 2.63564 10.4704 2.86263L16.3034 8.69661L16.3884 8.80111C16.5588 9.05922 16.5306 9.40982 16.3034 9.63704C16.0762 9.86414 15.7255 9.89242 15.4675 9.722L15.363 9.63704L10.6647 4.9388V16.6663C10.6647 17.0336 10.367 17.3314 9.99971 17.3314C9.63259 17.3312 9.33467 17.0335 9.33467 16.6663ZM4.6374 9.63704C4.3777 9.89674 3.95569 9.89674 3.69599 9.63704C3.43657 9.37744 3.43668 8.95628 3.69599 8.69661L4.6374 9.63704Z',
);
export const PlusIcon = icon(PlusComposer);
export const ArrowUpIcon = icon(ArrowUp);
export const SendIcon = icon(ArrowUpLg);
export const ChevronDownIcon = icon(ChevronDown);
export const EllipsisIcon = icon(DotsHorizontal);
export const PaperclipIcon = icon(Paperclip);
export const ShareNetworkIcon = icon(Nodes);
export const StopIcon = icon(Stop);
export const PencilIcon = icon(EditPencil);
export const XmarkIcon = icon(X);
export const CheckIcon = icon(Check);
export const ChevronRightIcon = icon(ChevronRight);
export const ArrowDownIcon = icon(ArrowDown);
export const TerminalIcon = outline(
  'M5 2.5h10A2.5 2.5 0 0 1 17.5 5v10a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 15V5A2.5 2.5 0 0 1 5 2.5ZM6 7.5 8.5 10 6 12.5m4.5 0H14',
);
export const WrenchIcon = icon(SettingsWrench);
export const FileTextIcon = icon(Document);
export const AlertIcon = icon(ExclamationMarkCircle);
export const PlayIcon = icon(PlayOutline);
export const RunCodeIcon = solid(
  'M5.422 2.906a2.06 2.06 0 0 1 1.969.078l8.78 5.36.126.078c1.203.844 1.172 2.734-.11 3.515h-.015l-8.797 5.157c-.625.375-1.375.343-1.953.062-.563-.265-1.031-.797-1.078-1.515l-.016-.141V4.578c0-.797.5-1.39 1.094-1.672m.25 12.594c0 .188.11.36.328.469a.76.76 0 0 0 .688-.016l.015-.015 8.781-5.141c.485-.297.485-1.031 0-1.313L6.688 4.125A.72.72 0 0 0 6 4.109c-.219.11-.328.282-.328.47z',
);
export const ScrollBottomIcon = solid(
  'M10 2.672c.375 0 .672.297.672.656v11.735l4.687-4.704a.68.68 0 0 1 .938 0 .65.65 0 0 1 0 .938l-5.531 5.547a1.085 1.085 0 0 1-1.532 0l-5.53-5.547a.65.65 0 0 1 0-.938.68.68 0 0 1 .937 0l4.687 4.704V3.328c0-.36.313-.656.672-.656',
);
export const PauseIcon = icon(PauseOutline);
export const TrashIcon = icon(Trash);
export const LinkIcon = icon(Link);
export const UnlinkIcon = icon(LinkDisabledBold);
export const ArchiveIcon = icon(Archive);
export const RestoreIcon = icon(Unarchive);
export const PinIcon = icon(Pin);
export const UnpinIcon = icon(Unpin);
export const ArrowLeftIcon = icon(ArrowLeft);
export const ChevronLeftIcon = icon(ChevronLeft);
export const AccountIcon = icon(AvatarProfile);
export const NotificationIcon = icon(Bell);
export const NotificationOffIcon = icon(NotificationOffBell);
export const MemoryIcon = icon(Brain);
export function ThinkingIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="currentColor"
      aria-hidden
      focusable="false"
      {...props}
    >
      <path d="M12.5 1.625a3.5 3.5 0 0 1 2.297.797 3.07 3.07 0 0 1 1.031 1.812c2.328.797 3.25 3.704 1.938 5.704 1.187 1.828.578 4.421-1.391 5.468-.516 1.703-1.922 2.813-3.437 2.953a3.3 3.3 0 0 1-2.36-.687 4 4 0 0 1-.578-.578 4 4 0 0 1-.578.578 3.3 3.3 0 0 1-2.36.687c-1.515-.14-2.921-1.25-3.437-2.953-1.969-1.047-2.578-3.64-1.39-5.468-1.313-2-.391-4.907 1.937-5.704.14-.75.5-1.359 1.031-1.812A3.5 3.5 0 0 1 7.5 1.625c.813.016 1.64.281 2.297.844l.203.203.203-.203c.656-.563 1.485-.828 2.297-.844M9.125 4.969c0-.563-.219-.938-.484-1.188a1.82 1.82 0 0 0-1.157-.406c-.453 0-.859.14-1.14.375-.282.234-.485.594-.485 1.156a.924.924 0 0 1-.765.907c-1.563.234-2.25 2.218-1.235 3.39a1.12 1.12 0 0 1 0 1.485c-.89 1.015-.515 2.718.735 3.25.297.124.515.359.61.64l.046.14.047.204c.328 1.031 1.172 1.625 1.937 1.703.391.031.782-.078 1.094-.328.313-.234.625-.672.797-1.39zm1.75 9.937c.172.719.484 1.156.797 1.39.312.25.703.36 1.094.329.828-.078 1.718-.75 1.984-1.906l.047-.14a1.07 1.07 0 0 1 .61-.642l.109-.046c1.156-.594 1.484-2.22.625-3.203a1.12 1.12 0 0 1 0-1.485l.093-.11c.891-1.187.188-3.046-1.328-3.28a.924.924 0 0 1-.765-.907c0-.562-.203-.922-.485-1.156s-.687-.375-1.14-.375-1.14-.375-.86.156-1.157.406a1.44 1.44 0 0 0-.468.985l-.016.203z" />
    </svg>
  );
}
export const CalendarIcon = icon(Calendar);
/** Outline calendar with a check: the scheduled-tasks empty-state glyph from
   mobile directory usage (the filled library Calendar reads wrong at
   empty-state sizes). */
export function CalendarCheckIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      {...props}
    >
      <rect x="3.75" y="5.25" width="16.5" height="15" rx="4" />
      <path d="M8.25 2.75v4M15.75 2.75v4" />
      <path d="m8.7 12.9 2.3 2.3 4.3-4.7" />
    </svg>
  );
}
export const CameraIcon = icon(Camera);
export const ChatIcon = icon(Chat);
export const CheckCircleIcon = icon(CheckCircle);
export const CodeIcon = solid(
  'M4.469 6.266a.687.687 0 0 1 .937-.141c.282.219.344.64.14.938l-2.218 3 2.203 2.953a.65.65 0 0 1-.125.921.656.656 0 0 1-.937-.124l-2.422-3.25a.845.845 0 0 1-.016-.985zM14.61 6.125a.683.683 0 0 1 .921.14l2.438 3.313a.82.82 0 0 1 0 .985l-2.438 3.25a.67.67 0 0 1-.937.124.665.665 0 0 1-.125-.921l2.203-2.953-2.203-3a.67.67 0 0 1 .14-.938M11.063 6.375a.674.674 0 0 1 .89-.312.673.673 0 0 1 .297.89l-3.312 6.735a.674.674 0 0 1-.891.312c-.328-.172-.469-.562-.297-.89z',
);
export const DisplayIcon = icon(ColorTheme);
export const ModelIcon = icon(Cube);
export const ResearchIcon = icon(DeepSearchTelescope);
export const DownloadIcon = icon(Download);
export const ExternalLinkIcon = icon(ExternalLink);
export const PreviewIcon = icon(Eye);
/* Incognito: a fedora and glasses rather than the SDK's dotted-circle marker. */
export function IncognitoIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="currentColor"
      fillRule="evenodd"
      clipRule="evenodd"
      aria-hidden
      focusable="false"
      {...props}
    >
      <path d="M14.172 11a3.16 3.16 0 0 1 3.156 3.172 3.15 3.15 0 0 1-3.156 3.156 3.17 3.17 0 0 1-3.156-2.828c-.203-.156-.547-.297-1.016-.297s-.812.14-1.016.297a3.17 3.17 0 0 1-3.156 2.828 3.15 3.15 0 0 1-3.156-3.156A3.16 3.16 0 0 1 5.828 11c1.375 0 2.547.875 2.985 2.094A3.4 3.4 0 0 1 10 12.875c.453 0 .86.094 1.188.219A3.17 3.17 0 0 1 14.172 11m-8.344 1.328A1.834 1.834 0 0 0 4 14.172 1.82 1.82 0 0 0 5.828 16a1.834 1.834 0 0 0 1.844-1.828 1.847 1.847 0 0 0-1.844-1.844m8.344 0a1.847 1.847 0 0 0-1.844 1.844c0 1.015.828 1.828 1.844 1.828A1.82 1.82 0 0 0 16 14.172a1.834 1.834 0 0 0-1.828-1.844M12.734 2.672a2.35 2.35 0 0 1 2.313 1.969L15.64 8.5c.765.25 1.5.547 2.172.906a.675.675 0 0 1 .28.906c-.187.329-.577.454-.905.266C15.234 9.547 12.64 9 10 9s-5.234.547-7.187 1.578a.635.635 0 0 1-.891-.265c-.188-.329-.063-.72.266-.907.671-.36 1.406-.656 2.171-.906l.594-3.86a2.35 2.35 0 0 1 2.313-1.968zM7.266 4c-.5 0-.922.36-.985.844l-.515 3.281c1.359-.312 2.797-.453 4.234-.453 1.438 0 2.875.14 4.234.453l-.5-3.281a1.01 1.01 0 0 0-1-.844z" />
    </svg>
  );
}
export const FileAudioIcon = icon(FileAudio);
export const FileIcon = icon(FileBlank);
export const FileCodeIcon = icon(FileCode);
export const FileImageIcon = icon(FileImage);
export const FilePresentationIcon = icon(FilePresentation);
export const FileSpreadsheetIcon = icon(FileSpreadsheet);
export const FileVideoIcon = icon(FileVideo);
export const FileArchiveIcon = icon(FileZip);
export const UploadIcon = icon(FileUpload);
export const HelpIcon = icon(Help);
export const ImageIcon = icon(ImageSquare);
export const PhotosIcon = outline(
  'M7.5 5.8 8 3.5a2 2 0 0 1 2.3-1.6l6.2 1A2 2 0 0 1 18 5.2l-1.1 7a2 2 0 0 1-2.3 1.6l-.9-.2M3.6 6.5l6.5-1a2 2 0 0 1 2.3 1.7l1.1 7a2 2 0 0 1-1.7 2.3l-6.5 1A2 2 0 0 1 3 15.8l-1.1-7a2 2 0 0 1 1.7-2.3ZM3 15l2.4-3.2q.8-1 1.8-.3l5.3 4M9.5 9h.01',
);
export const InfoIcon = icon(InfoCircle);
export const KeyIcon = icon(Key);
export const LanguageIcon = icon(Language);
export const SignInIcon = icon(EnterLogin);
export const SignOutIcon = icon(Logout);
export const MailIcon = icon(Mail);
export const MicIcon = icon(MicLgDictate);
export function ComposerMicIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="currentColor"
      aria-hidden
      focusable="false"
      {...props}
    >
      <path d="M3.563 10.844a.68.68 0 0 1 .874.36A6 6 0 0 0 10 14.953a6 6 0 0 0 5.563-3.75.68.68 0 0 1 .874-.36c.329.14.5.531.36.86a7.32 7.32 0 0 1-6.125 4.562v2.03c0 .36-.313.657-.672.657a.664.664 0 0 1-.672-.656v-2.031a7.32 7.32 0 0 1-6.125-4.563c-.14-.328.031-.719.36-.86" />
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M10 1.203c2.203 0 4 1.797 4 4v3.734c0 2.22-1.797 4-4 4s-4-1.78-4-4V5.204c0-2.203 1.797-4 4-4m0 1.344a2.667 2.667 0 0 0-2.672 2.656v3.734A2.67 2.67 0 0 0 10 11.61a2.67 2.67 0 0 0 2.672-2.671V5.203A2.667 2.667 0 0 0 10 2.547"
      />
    </svg>
  );
}
export function WaveformIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden
      focusable="false"
      {...props}
    >
      <path d="M5 10.5v3" />
      <path d="M8.5 8v8" />
      <path d="M12 5.5v13" />
      <path d="M15.5 8v8" />
      <path d="M19 10.5v3" />
    </svg>
  );
}
export const MinusIcon = icon(Minus);
export const MoonIcon = icon(Moon);
export const DiagramIcon = icon(Nodes);
export const LearningIcon = icon(NotebookCheck);
export const ExpandIcon = icon(Expand);
export const CollapseIcon = icon(Collapse);
export const ExpandArrowsIcon = icon(ExpandLarge);
export const CollapseArrowsIcon = icon(CollapseLg);
export const UndoIcon = icon(ArrowRotateCcw);
export const SecurityIcon = icon(ShieldCheck);
export const ReadAloudIcon = icon(SoundOnReadOutLoudSpeaker);
export const StopReadingIcon = icon(SoundOffSpeaker);
export const StackIcon = icon(Stack);
export const StarIcon = icon(Star);
export const StarFilledIcon = icon(StarFilled);
export const DataIcon = icon(Storage);
export const SunIcon = icon(Sun);
export const TagIcon = icon(Tag);
export const ThumbsUpIcon = icon(ThumbUp);
export const ThumbsDownIcon = icon(ThumbDown);
export const SpinnerIcon = icon(Spin);
export const ZoomInIcon = icon(Plus);
export const ZoomOutIcon = icon(Minus);

export const HomeIcon = icon(Home);
export const MoreAppsIcon = outline(
  'M8 5.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM17 5.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM8 14.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM17 14.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
);
export const MobileMenuIcon = icon(SidebarMenuMobile);
export const MoreActionsIcon = icon(DotsVertical);
export const BranchIcon = icon(Branch);
export const BulbIcon = icon(Lightbulb);
export const BulbRaysIcon = icon(LightbulbGlow);
export const FilterIcon = icon(Filter);
export const ListIcon = icon(Notepad);
export const ListFilterIcon = icon(SettingsSlider);
export const VideoIcon = icon(Video);
export const NotebookIcon = icon(Notebook);
export const TextIcon = icon(TextGlyph);
export const PinFilledIcon = icon(PinFilled);
export const SlidersIcon = icon(SettingsSlider);
