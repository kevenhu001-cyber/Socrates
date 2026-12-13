import type { ComponentType, SVGProps } from 'react';
import {
  Home, Grid, SidebarMenuMobile, DotsVertical, Sidebar, ComposeEditSquare, SidebarCollapseLeft, Search, Folder, BookOpen, Plugin, GraduationCap, Clock, Settings, PlusComposer, ArrowUp,
  ChevronDown, DotsHorizontal, Paperclip, Share, Stop, Copy, ArrowRotateCw, EditPencil, X, Check, ChevronRight, ArrowDown,
  Globe, Terminal, SettingsWrench, Document, ExclamationMarkCircle, PlayOutline, PauseOutline, Trash, Link,
  Archive, ArrowLeft, ArrowRotateCcw, AvatarProfile, Bell, Brain, Calendar, Camera, Chat, CheckCircle, ChevronLeft,
  Code, ColorTheme, Cube, DeepSearchTelescope, Download, ExternalLink, Eye, FileAudio, FileBlank, FileCode, FileImage,
  FileSpreadsheet, FileUpload, FileVideo, FileZip, Help, ImageSquare, ImageSquarePictureLibrary, InfoCircle, Key, Language,
  LinkDisabledBold, Logout, Mail, Minus, Moon, Nodes, NotebookCheck, NotificationOffBell, Expand, Pin, ShieldCheck,
  SoundOffSpeaker, SoundOnReadOutLoudSpeaker,
  Stack, Star, StarFilled, Storage, Sun, Tag, ThumbDown, ThumbUp, Unarchive, Unpin,
} from '@openai/apps-sdk-ui/components/Icon';
import { Funnel, GitBranch, HatGlasses, Lightbulb, LoaderCircle, LogIn, ZoomIn, ZoomOut } from 'lucide-react';

type IconProps = Omit<SVGProps<SVGSVGElement>, 'role' | 'aria-label' | 'aria-labelledby' | 'focusable'> & { size?: number };
export type UiIcon = ComponentType<IconProps>;

// Controls and adjacent text supply the name. Brand marks and data SVGs are separate.
function icon(Component: ComponentType<SVGProps<SVGSVGElement>>): UiIcon {
  return function AppIcon({ size = 20, ...props }: IconProps) {
    return <Component width={size} height={size} {...props} aria-hidden focusable="false" />;
  };
}

export const SidebarIcon = icon(Sidebar);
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
export const SendIcon = icon(ArrowUp);
export const ChevronDownIcon = icon(ChevronDown);
export const EllipsisIcon = icon(DotsHorizontal);
export const PaperclipIcon = icon(Paperclip);
export const ShareIcon = icon(Share);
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
export const IncognitoIcon = icon(HatGlasses);
export const FileAudioIcon = icon(FileAudio);
export const FileIcon = icon(FileBlank);
export const FileCodeIcon = icon(FileCode);
export const FileImageIcon = icon(FileImage);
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
export const SignInIcon = icon(LogIn);
export const SignOutIcon = icon(Logout);
export const MailIcon = icon(Mail);
/* The SDK mic draws a nested double capsule plus a detailed stem-and-base
   stand — busy at 24px between the flat + and ↑ controls. This slimmer solid
   capsule on a thin cradle reads as the same dictation affordance at the
   weight of its neighbours. */
export function MicIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden focusable="false" {...props}>
      <rect x="9" y="2.5" width="6" height="12" rx="3" fill="currentColor" />
      <path d="M5.75 11.75a6.25 6.25 0 0 0 12.5 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M12 19.25v2.25" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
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
export const SpinnerIcon = icon(LoaderCircle);
export const ZoomInIcon = icon(ZoomIn);
export const ZoomOutIcon = icon(ZoomOut);

export const HomeIcon = icon(Home);
export const MoreAppsIcon = icon(Grid);
export const MobileMenuIcon = icon(SidebarMenuMobile);
export const MoreActionsIcon = icon(DotsVertical);
export const BranchIcon = icon(GitBranch);
export const BulbIcon = icon(Lightbulb);
export const FilterIcon = icon(Funnel);
