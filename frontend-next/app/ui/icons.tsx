import type { ComponentType, SVGProps } from 'react';
import { ICON_GLYPHS, type IconGlyph, type IconGlyphName } from './iconGlyphs';

type IconProps = Omit<
  SVGProps<SVGSVGElement>,
  'role' | 'aria-label' | 'aria-labelledby' | 'focusable'
> & { size?: number };
export type UiIcon = ComponentType<IconProps>;

/* Controls and adjacent text supply the name. Every glyph is the measured
   reference outline (see `iconGlyphs.ts`); brand marks and data artwork are
   separate components. */
function glyph(name: IconGlyphName): UiIcon {
  const data: IconGlyph = ICON_GLYPHS[name];
  return function AppIcon({ size = 20, ...props }: IconProps) {
    return (
      <svg
        width={size}
        height={size}
        viewBox={data.vb}
        fill={data.fill}
        fillRule={data.rule}
        clipRule={data.clip}
        {...props}
        aria-hidden
        focusable="false"
      >
        {data.paths.map((path, index) => (
          <path
            key={index}
            d={path.d}
            fillRule={path.rule}
            clipRule={path.clip}
            fill={path.fill}
            stroke={path.stroke}
            strokeWidth={path.sw}
          />
        ))}
      </svg>
    );
  };
}

export const WrapCodeIcon = glyph('text-wrap-light-20');
export const WrappedCodeIcon = glyph('text-wrap-light-20');
export const CodeCopiedIcon = glyph('checkmark-md-light-16');
export const ArrowUpRightIcon = glyph('arrow-up-right-md-light-16');
export const GlobeIcon = glyph('globe-light-20');
export const CopyIcon = glyph('square-on-square-light-20');
export const CodeCopyIcon = glyph('square-on-square-light-20');
export const ShareIcon = glyph('arrow-up-open-base-light-20');
export const ReloadIcon = glyph('arrow-rotate-clockwise-light-20');
export const SuggestionArrowIcon = glyph('arrow-curved-right-large-typographic-light-20');
export const SidebarIcon = glyph('sidebar-light-20');
export const PanelIcon = glyph('sidebar-light-20');
export const WorkspaceIcon = glyph('dock-light-16');
export const ProjectScopeIcon = glyph('node-to-node-path-light-20');
export const NewChatIcon = glyph('newChat');
export const SidebarCollapseIcon = glyph('sidebar-hidden-light-20');
export const SearchIcon = glyph('magnifying-glass-lg-light-20');
export const ProjectsIcon = glyph('folder-light-20');
export const LibraryIcon = glyph('books-light-20');
export const PluginsIcon = glyph('plugins');
export const ExamsIcon = glyph('graduation-cap-regular-20');
export const ScheduledIcon = glyph('clock-light-20');
export const GearIcon = glyph('gear-light-20');
export const ComposerPlusIcon = glyph('plus-lg-regular-20');
export const ComposerSendIcon = glyph('send');
export const PlusIcon = glyph('plus-md-light-16');
export const ArrowUpIcon = glyph('arrow-up-md-light-16');
export const SendIcon = glyph('arrow-up-lg-light-20');
export const ChevronDownIcon = glyph('chevron-down-md-light-16');
export const EllipsisIcon = glyph('ellipsis-horizontal-light-16');
export const PaperclipIcon = glyph('paperclip-light-20');
export const ShareNetworkIcon = glyph('node-to-node-path-light-20');
export const StopIcon = glyph('stop-fill-light-20');
export const PencilIcon = glyph('pencil-light-16');
export const XmarkIcon = glyph('xmark-md-light-16');
export const CheckIcon = glyph('checkmark-md-light-16');
export const ChevronRightIcon = glyph('chevron-right-md-light-16');
export const ActivitySearchIcon = glyph('magnifying-glass-md-light-16');
export const ActivityTerminalIcon = glyph('terminal-light-16');
export const ActivityWrenchIcon = glyph('wrench-light-16');
export const ActivityVisualIcon = glyph('photo-sparkle-light-16');
export const ArrowDownIcon = glyph('arrow-down-lg-light-16');
export const TerminalIcon = glyph('terminal-light-20');
export const WrenchIcon = glyph('wrench-light-20');
export const FileTextIcon = glyph('document-text-light-20');
export const AlertIcon = glyph('circle-exclamationmark-light-20');
export const PlayIcon = glyph('play-light-20');
export const RunCodeIcon = glyph('play-fill-light-16');
export const ScrollBottomIcon = glyph('arrow-down-lg-light-20');
export const PauseIcon = glyph('circle-pause-light-20');
export const TrashIcon = glyph('trash-light-16');
export const LinkIcon = glyph('link-light-20');
export const UnlinkIcon = glyph('unlink-light-16');
export const ArchiveIcon = glyph('archive-light-20');
export const RestoreIcon = glyph('tray-light-20');
export const PinIcon = glyph('pin-light-16');
export const UnpinIcon = glyph('pin-slash-light-16');
export const ArrowLeftIcon = glyph('arrow-left-lg-light-20');
export const ChevronLeftIcon = glyph('chevron-left-md-light-20');
export const AccountIcon = glyph('person-circle-light-20');
export const NotificationIcon = glyph('bell-light-20');
export const NotificationOffIcon = glyph('bell-light-20');
export const MemoryIcon = glyph('brain-regular-20');
export const ThinkingIcon = glyph('brain-regular-20');
export const CalendarIcon = glyph('calendar-light-20');
export const CalendarCheckIcon = glyph('calendar-checkmark-light-20');
export const CameraIcon = glyph('camera-light-20');
export const ChatIcon = glyph('chat-bubble-light-20');
export const CheckCircleIcon = glyph('checkmark-circle-light-20');
export const CodeIcon = glyph('code-light-20');
export const RawOutputIcon = glyph('code-light-21');
export const DisplayIcon = glyph('moon-sun-light-20');
export const ModelIcon = glyph('cube-light-20');
export const ResearchIcon = glyph('telescope-regular-20');
export const DownloadIcon = glyph('arrow-down-line-horizontal-light-20');
export const ExternalLinkIcon = glyph('open-link-light-20');
export const PreviewIcon = glyph('eye-light-20');
export const EyeOffIcon = glyph('eye-slash-light-20');
export const IncognitoIcon = glyph('incognito-light-20');
export const FileAudioIcon = glyph('voice-memo-light-20');
export const FileIcon = glyph('document-light-20');
export const FileCodeIcon = glyph('square-code-light-20');
export const FileImageIcon = glyph('photo-light-20');
export const FilePresentationIcon = glyph('slides-light-20');
export const FileSpreadsheetIcon = glyph('spreadsheet-light-20');
export const FileVideoIcon = glyph('video-light-20');
export const FileArchiveIcon = glyph('stack-light-20');
export const UploadIcon = glyph('arrow-up-line-horizontal-light-20');
export const HelpIcon = glyph('help-light-20');
export const ImageIcon = glyph('photo-light-20');
export const PhotosIcon = glyph('images');
export const InfoIcon = glyph('circle-info-light-20');
export const KeyIcon = glyph('key-light-20');
export const LanguageIcon = glyph('translate-light-20');
export const SignInIcon = glyph('arrow-right-md-light-20');
export const SignOutIcon = glyph('arrow-left-lg-light-20');
export const MailIcon = glyph('envelope-light-20');
export const MicIcon = glyph('microphone-light-20');
export const ComposerMicIcon = glyph('microphone-light-20');
export const WaveformIcon = glyph('wavelength-light-20');
export const MinusIcon = glyph('minus-lg-light-20');
export const MoonIcon = glyph('moon-sun-light-20');
export const DiagramIcon = glyph('node-to-node-path-light-20');
export const LearningIcon = glyph('notebook-badge-checkmark-regular-20');
export const ExpandIcon = glyph('resize-window-light-20');
export const CollapseIcon = glyph('minimize-window-light-16');
export const ExpandArrowsIcon = glyph('resize-light-16');
export const CollapseArrowsIcon = glyph('minimize-window-light-16');
export const UndoIcon = glyph('arrow-rotate-counterclockwise-light-16');
export const SecurityIcon = glyph('shield-checkmark-light-20');
export const ReadAloudIcon = glyph('readAloud');
export const StopReadingIcon = glyph('speaker-sound-wave-2-slash-light-16');
export const StackIcon = glyph('stack-light-20');
export const StarIcon = glyph('star-light-12');
export const StarFilledIcon = glyph('star-fill-light-16');
export const DataIcon = glyph('hard-drive-connector-light-20');
export const SunIcon = glyph('sun-light-20');
export const TagIcon = glyph('tag-light-16');
export const ThumbsUpIcon = glyph('thumb-up-light-20');
export const ThumbsDownIcon = glyph('thumb-down-light-20');
export const SpinnerIcon = glyph('circle-spinner-three-quarter-light-16');
export const ZoomInIcon = glyph('plus-md-light-16');
export const ZoomOutIcon = glyph('minus-md-light-16');
export const HomeIcon = glyph('home-light-20');
export const MoreAppsIcon = glyph('more');
export const MobileMenuIcon = glyph('sidebar-menu-light-20');
export const MoreActionsIcon = glyph('ellipsis-vertical-light-16');
export const BranchIcon = glyph('branch-light-20');
export const BulbIcon = glyph('lightbulb-light-20');
export const BulbRaysIcon = glyph('lightbulb-rays-light-20');
export const FilterIcon = glyph('filter-light-20');
export const ListIcon = glyph('list-bullet-light-20');
export const ListFilterIcon = glyph('sliders-light-16');
export const VideoIcon = glyph('video-light-20');
export const NotebookIcon = glyph('notebook-light-20');
export const TextIcon = glyph('text-format-light-20');
export const PinFilledIcon = glyph('pin-fill-light-16');
export const SlidersIcon = glyph('sliders-light-16');
export const DisclosureChevronIcon = glyph('disclosure');
export const ModelChevronIcon = glyph('chevron-down-md-light-12');
export const CopyMessageIcon = glyph('square-on-square-light-20');
export const EditMessageIcon = glyph('edit');
export const ThumbFeedbackIcon = glyph('thumb-up-thumb-down-light-20');
export const PinChatIcon = glyph('pin-light-16');
export const ChatActionsIcon = glyph('ellipsis-horizontal-light-16');
export const SectionOptionsIcon = glyph('sliders-light-16');
export const SectionAddIcon = glyph('plus-md-light-16');
export const TemporaryChatIcon = glyph('incognito-light-20');
export const ShareOpenIcon = glyph('arrow-up-open-base-light-20');
export const ThreadDisclosureIcon = glyph('chevron-right-lg-light-16');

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
        <path
          d="M2 20.4v-4.1c2.6-3.5 5-5.9 7.2-3.9l3.2 3.1c1.9 1.9 4.7 2 9.6 1.2v3.7z"
          fill="#f8de8e"
        />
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
