// Shape and stroke come from the official Apps SDK UI icon set.
import type { ComponentType, SVGProps } from 'react';
import {
  Sidebar, ComposeEditSquare, SidebarCollapseLeft, Search, Folder, BookOpen, Plugin, GraduationCap, Clock, Settings, PlusComposer, ArrowUp,
  ChevronDown, DotsHorizontal, Paperclip, Share, Stop, Copy, ArrowRotateCw, EditPencil, X, Check, ChevronRight, ArrowDown,
  Globe, Terminal, SettingsWrench, Document, ExclamationMarkCircle, Play, Pause, Trash, Link,
} from '@openai/apps-sdk-ui/components/Icon';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function icon(Component: ComponentType<SVGProps<SVGSVGElement>>) {
  return function AppIcon({ size = 20, ...props }: IconProps) {
    return <Component width={size} height={size} aria-hidden focusable="false" {...props} />;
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
export const BookOpenIcon = icon(BookOpen);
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
export const PlayIcon = icon(Play);
export const PauseIcon = icon(Pause);
export const TrashIcon = icon(Trash);
export const LinkIcon = icon(Link);
