import type { ComponentType, SVGProps } from 'react';
import {
  Home,
  Grid,
  SidebarMenuMobile,
  DotsVertical,
  Sidebar,
  ComposeEditSquare,
  SidebarCollapseLeft,
  Search,
  Folder,
  BookOpen,
  Plugin,
  GraduationCap,
  Clock,
  Settings,
  PlusComposer,
  ArrowUp,
  ArrowUpLg,
  ChevronDown,
  DotsHorizontal,
  Paperclip,
  Share,
  Stop,
  Copy,
  ArrowRotateCw,
  EditPencil,
  X,
  Check,
  ChevronRight,
  ArrowDown,
  Globe,
  Terminal,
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
  Code,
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
  ImageSquarePictureLibrary,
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
  ArrowUpRight,
  Filter,
  Branch,
  Lightbulb,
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
      strokeWidth="1.7"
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
/** Reference menu artwork: the multicolor image-creation glyph — light-blue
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
/** Reference menu artwork: the solid-blue deep-research telescope. */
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
/** Reference menu artwork: the teal drawing scribble. */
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
export const ProjectsIcon = icon(Folder);
export const LibraryIcon = icon(BookOpen);
export const PluginsIcon = icon(Plugin);
export const ExamsIcon = icon(GraduationCap);
export const ScheduledIcon = icon(Clock);
export const GearIcon = icon(Settings);
export const PlusIcon = icon(PlusComposer);
export const ArrowUpIcon = icon(ArrowUp);
export const SendIcon = icon(ArrowUpLg);
export const ChevronDownIcon = icon(ChevronDown);
export const EllipsisIcon = icon(DotsHorizontal);
export const PaperclipIcon = icon(Paperclip);
export const ShareIcon = icon(Share);
export const ShareNetworkIcon = icon(Nodes);
export const StopIcon = icon(Stop);
export const CopyIcon = icon(Copy);
export const ReloadIcon = icon(ArrowRotateCw);
export const PencilIcon = icon(EditPencil);
export const XmarkIcon = icon(X);
export const CheckIcon = icon(Check);
export const ChevronRightIcon = icon(ChevronRight);
export const ArrowDownIcon = icon(ArrowDown);
export const GlobeIcon = icon(Globe);
export const TerminalIcon = icon(Terminal);
export const WrenchIcon = icon(SettingsWrench);
export const FileTextIcon = icon(Document);
export const AlertIcon = icon(ExclamationMarkCircle);
export const PlayIcon = icon(PlayOutline);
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
export const CalendarIcon = icon(Calendar);
/** Outline calendar with a check: the scheduled-tasks empty-state glyph from
   the signed-in phone reference (the filled library Calendar reads wrong at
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
export const CodeIcon = icon(Code);
export const DisplayIcon = icon(ColorTheme);
export const ModelIcon = icon(Cube);
export const ResearchIcon = icon(DeepSearchTelescope);
export const DownloadIcon = icon(Download);
export const ExternalLinkIcon = icon(ExternalLink);
export const PreviewIcon = icon(Eye);
/* Incognito: a fedora and glasses, matching the reference temporary-chat
   glyph rather than the SDK's dotted-circle marker. */
export function IncognitoIcon({ size = 20, ...props }: IconProps) {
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
      <path d="M5.6 10.4 7.4 5.7C7.9 4.4 9.1 3.5 10.5 3.5h3c1.4 0 2.6.9 3.1 2.2l1.8 4.7" />
      <path d="M2.8 10.4c2.6 1.2 5.9 1.8 9.2 1.8s6.6-.6 9.2-1.8" />
      <circle cx="7.3" cy="15.9" r="3" />
      <circle cx="16.7" cy="15.9" r="3" />
      <path d="M10.3 15.9c.6-.8 2.8-.8 3.4 0" />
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
export const PhotosIcon = icon(ImageSquarePictureLibrary);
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
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      focusable="false"
      {...props}
    >
      <g transform="translate(0 15.777) scale(1 1.064) translate(0 -15.777)">
        <path
          d="M14.8866 5.88932C14.8866 4.29397 13.5939 3.00024 11.9986 3C10.4031 3 9.10929 4.29384 9.10929 5.88932V10.8893C9.10953 12.4846 10.4033 13.7773 11.9986 13.7773C13.5938 13.7771 14.8865 12.4845 14.8866 10.8893V5.88932ZM16.8866 10.8893C16.8865 13.5891 14.6983 15.7771 11.9986 15.7773C9.29871 15.7773 7.10953 13.5892 7.10929 10.8893V5.88932C7.10929 3.18927 9.29856 1 11.9986 1C14.6985 1.00023 16.8866 3.18941 16.8866 5.88932V10.8893Z"
          fill="currentColor"
        />
      </g>
      <path
        d="M4 12.6c.8 3.2 3.8 5.2 8 5.2s7.2-2 8-5.2"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M12 17.8v4"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}
export const MinusIcon = icon(Minus);
export const MoonIcon = icon(Moon);
export const DiagramIcon = icon(Nodes);
export const LearningIcon = icon(NotebookCheck);
export const ExpandIcon = icon(Expand);
export const UndoIcon = icon(ArrowRotateCcw);
export const SecurityIcon = icon(ShieldCheck);
export const ArrowUpRightIcon = icon(ArrowUpRight);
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

/** Voice-mode waveform shown on the empty composer action disc. */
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

export const HomeIcon = icon(Home);
export const MoreAppsIcon = icon(Grid);
export const MobileMenuIcon = icon(SidebarMenuMobile);
export const MoreActionsIcon = icon(DotsVertical);
export const BranchIcon = icon(Branch);
export const BulbIcon = icon(Lightbulb);
export const FilterIcon = icon(Filter);
export const ListIcon = icon(Notepad);
export const ListFilterIcon = icon(SettingsSlider);
export const VideoIcon = icon(Video);
export const NotebookIcon = icon(Notebook);
export const TextIcon = icon(TextGlyph);
export const PinFilledIcon = icon(PinFilled);
export const SlidersIcon = icon(SettingsSlider);
