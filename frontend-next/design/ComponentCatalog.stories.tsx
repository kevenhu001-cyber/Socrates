import { Card } from '@heroui/react/card';
import { Button } from '@heroui/react/button';
import { Select } from '../app/ui/Select';
import { SegmentedControl } from '../app/ui/ChoiceControls';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button as HeroButton } from '@heroui/react/button';

import { Menu } from '../app/ui/Menu';
import { TextInput } from '../app/ui/Fields';

import { useState } from 'react';
import { ArcTabs, TabView } from '../app/features/chat/surface/arc/ArcTabs';
import CodeBlock from '../app/ui/ai/CodeBlock';
import { IconButton } from '../app/ui/IconButton';
import { ActionHint } from '../app/ui/ActionHint';
import { MarkdownDownload, OutcomeHeading } from '../app/features/chat/Outcome';
import {
  SearchIcon,
  CopyIcon,
  FileTextIcon,
  PanelIcon,
  IncognitoIcon,
  ComposerMicIcon,
} from '../app/ui/icons';
import {
  DirectoryEmpty,
  DirectoryRowsSkeleton,
  DirectorySearch,
} from '../app/features/workspace/DirectoryFrame';
import { Spinner } from '../app/ui/Spinner';
import { EmptyState } from '../app/ui/EmptyState';
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
  TraceDescription,
} from '../app/ui/ai/Trace';
import { FigureCard, FigureStatus } from '../app/features/chat/viz/FigureCard';
import { ExpandableSurface } from '../app/features/chat/surface/ExpandableSurface';
import {
  SurfaceAction,
  SurfaceMetric,
  SurfaceSegments,
} from '../app/features/chat/surface/SurfaceControls';
import { SurfaceStepper } from '../app/features/chat/surface/SurfaceNumberInput';
import SurfaceSlider from '../app/features/chat/surface/SurfaceSlider';
import chat from '../app/features/chat/chat.module.css';
import { LiveSessionPin } from '../app/features/chat/surface/LiveSessionPin';
import OpenUiView from '../app/features/chat/surface/openui/OpenUiView';
import Surface from '../app/features/chat/surface/Surface';

const meta = { title: 'Socrates/Component catalog' } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Actions: Story = {
  render: () => (
    <div className="flex flex-wrap gap-4" style={{ alignItems: 'center' }}>
      <HeroButton>Continue</HeroButton>
      <HeroButton variant="secondary">Cancel</HeroButton>
      <HeroButton isDisabled>Unavailable</HeroButton>
      <IconButton label="Copy">
        <CopyIcon />
      </IconButton>
      <IconButton label="Search" compact>
        <SearchIcon />
      </IconButton>
      <IconButton label="Open navigation">
        <PanelIcon size={24} />
      </IconButton>
      <IconButton label="Incognito chat">
        <IncognitoIcon />
      </IconButton>
      <IconButton label="Dictate">
        <ComposerMicIcon />
      </IconButton>
    </div>
  ),
};

function DirectoryStatesExample() {
  const [query, setQuery] = useState('');
  return (
    <div className="flex flex-col gap-4">
      <DirectorySearch label="Search files" value={query} onChange={setQuery} />
      <DirectoryRowsSkeleton label="Loading files" />
      <DirectoryEmpty
        icon={<SearchIcon />}
        title="No files found"
        description="Try a different search or add a file."
        action={<HeroButton onPress={() => setQuery('')}>Clear search</HeroButton>}
      />
    </div>
  );
}

export const DirectoryStates: Story = { render: () => <DirectoryStatesExample /> };

export const EmptyStates: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      <EmptyState
        icon={<SearchIcon />}
        title="No matching files"
        description="Clear the search to see every file in your library."
        action={<HeroButton>Clear search</HeroButton>}
      />
      <EmptyState
        size="panel"
        icon={<SearchIcon />}
        title="No results"
        description="Try another search term, or open the original page in a new tab."
      />
    </div>
  ),
};

export const Loading: Story = {
  render: () => (
    <div className="flex flex-wrap" style={{ gap: '1.25rem', alignItems: 'center' }}>
      <Spinner label="Loading your library" />
      <Spinner size="xs" label="Loading the page" />
      <div className="flex items-center flex-wrap" style={{ gap: '0.5rem' }}>
        <Spinner size="xs" />
        <span>Deleting project…</span>
      </div>
    </div>
  ),
};

export const ActionHints: Story = {
  render: () => (
    <div className="flex items-center flex-wrap gap-4">
      <ActionHint label="Search conversations" side="bottom">
        <IconButton label="Search conversations">
          <SearchIcon />
        </IconButton>
      </ActionHint>
      <IconButton label="Copy text" tooltip="Copy text">
        <CopyIcon />
      </IconButton>
    </div>
  ),
};

export const ResultHeading: Story = {
  render: () => (
    <div className="flex items-center gap-4" style={{ flexWrap: 'nowrap' }}>
      <OutcomeHeading icon={FileTextIcon} title="新型电力系统：课程报告与复习计划">
        Markdown · 4 KB
      </OutcomeHeading>
      <MarkdownDownload title="课程报告与复习计划" body="# 课程报告与复习计划" />
    </div>
  ),
};

export const ActionMenu: Story = {
  render: () => (
    <Menu width="target">
      <Menu.Target>
        <HeroButton variant="secondary">File actions</HeroButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item leftSection={<FileTextIcon />}>Open preview</Menu.Item>
        <Menu.Item leftSection={<CopyIcon />}>Copy link</Menu.Item>
        <Menu.Divider />
        <Menu.Item color="red">Remove from library</Menu.Item>
      </Menu.Dropdown>
    </Menu>
  ),
};

export const TraceActivity: Story = {
  render: () => (
    <div className="flex flex-col gap-4" style={{ maxWidth: '34rem' }}>
      <Trace>
        <TraceCollapsible defaultOpen>
          <TraceCollapsibleTrigger>
            <TraceLine status="running">
              <TraceIcon>
                <SearchIcon size={16} />
              </TraceIcon>
              <TraceTitle>Searching the web</TraceTitle>
              <TraceDescription>2 sources</TraceDescription>
            </TraceLine>
          </TraceCollapsibleTrigger>
          <TraceCollapsibleContent>
            <TraceLine>
              <TraceIcon>
                <FileTextIcon size={16} />
              </TraceIcon>
              <TraceTitle>Example source title</TraceTitle>
              <TraceDescription>example.com</TraceDescription>
            </TraceLine>
          </TraceCollapsibleContent>
        </TraceCollapsible>
      </Trace>
      <TraceLine>
        <TraceIcon>
          <FileTextIcon size={16} />
        </TraceIcon>
        <TraceTitle>Read example.com</TraceTitle>
        <TraceDescription>1 page</TraceDescription>
      </TraceLine>
    </div>
  ),
};

export const Figures: Story = {
  render: () => (
    <div className="flex flex-col gap-4" style={{ maxWidth: '32rem' }}>
      <FigureCard
        title="Derivative at a point"
        caption="The tangent line meets the curve at x = 1."
      >
        <div
          style={{ height: 120, display: 'grid', placeItems: 'center', color: 'var(--sc-dimmed)' }}
        >
          Figure stage
        </div>
      </FigureCard>
      <FigureCard title="Loading figure">
        <FigureStatus>Rendering…</FigureStatus>
      </FigureCard>
    </div>
  ),
};

export const InteractiveSurfaceExpansion: Story = {
  render: () => (
    <div className="flex flex-col gap-4" style={{ maxWidth: '32rem' }}>
      <ExpandableSurface label="Interactive result">
        <FigureCard
          title="Study hours"
          caption="Controls and charts keep their state when expanded."
        >
          <div
            style={{
              height: 140,
              display: 'grid',
              placeItems: 'center',
              color: 'var(--sc-dimmed)',
            }}
          >
            Interactive figure stage
          </div>
        </FigureCard>
      </ExpandableSurface>
    </div>
  ),
};

export const LiveSessionPictureInPicture: Story = {
  render: () => (
    <div
      data-chat-viewport
      style={{
        height: '22rem',
        overflowY: 'auto',
        border: '1px solid var(--sc-line)',
        borderRadius: 'var(--sc-radius-dialog)',
        padding: '0.75rem',
      }}
    >
      <p style={{ height: '17rem', margin: 0, color: 'var(--sc-dimmed)' }}>
        Scroll this transcript frame to pin the live session.
      </p>
      <LiveSessionPin active label="Pendulum simulation">
        <FigureCard
          title="Pendulum simulation"
          caption="Playback stays available while the conversation scrolls."
        >
          <div
            style={{
              height: 150,
              display: 'grid',
              placeItems: 'center',
              color: 'var(--sc-dimmed)',
            }}
          >
            Live simulation stage
          </div>
        </FigureCard>
      </LiveSessionPin>
      <div style={{ height: '28rem' }} />
    </div>
  ),
  play: ({ canvasElement }) => {
    canvasElement
      .querySelector('[data-chat-viewport]')
      ?.scrollTo({ top: 520, behavior: 'instant' });
  },
};

export const CodeReading: Story = {
  render: () => (
    <CodeBlock
      language="python"
      code={
        'def slope(x):\n    return 2 * x\n\nprint([(position, slope(position)) for position in range(0, 101, 5)])'
      }
    />
  ),
};

function TabDraftExample() {
  const [active, select] = useState('a');
  const tabs = [
    { id: 'a', label: 'Observation' },
    { id: 'b', label: 'Prediction' },
  ];
  return (
    <ArcTabs active={active} onChange={select} label="Experiment" tabs={tabs}>
      {tabs.map(({ id, label }) => (
        <TabView key={id} visible={active === id}>
          <TextInput label={label} defaultValue={id === 'a' ? '12' : ''} />
        </TabView>
      ))}
    </ArcTabs>
  );
}

export const TabDrafts: Story = { render: () => <TabDraftExample /> };

function MotionExample() {
  const [direction, setDirection] = useState('right');
  const [start, setStart] = useState(2);
  const [speed, setSpeed] = useState(1.5);
  const [duration, setDuration] = useState(4);
  const distance = speed * duration;
  const end = start + (direction === 'right' ? distance : -distance);
  return (
    <div lang="zh" style={{ maxWidth: '48rem', marginInline: 'auto' }}>
      <ExpandableSurface label="匀速直线运动" expandable={false}>
        <div className={chat.surfacePanel}>
          <h2 className={chat.surfacePanelTitle}>匀速直线运动</h2>
          <div className={chat.surfacePanelContent}>
            <SurfaceSegments
              label="运动方向"
              aria-label="运动方向"
              options={[
                { label: '向左', value: 'left' },
                { label: '向右', value: 'right' },
              ]}
              value={direction}
              onChange={setDirection}
            />
            <SurfaceStepper
              label="起始位置（米）"
              aria-label="起始位置（米）"
              value={start}
              min={-10}
              max={10}
              step={0.5}
              onChange={setStart}
            />
            <SurfaceSlider
              label="速率"
              unit="m/s"
              value={speed}
              min={0}
              max={5}
              step={0.5}
              onChange={setSpeed}
            />
            <SurfaceSlider
              label="时间"
              unit="s"
              value={duration}
              min={0}
              max={10}
              step={1}
              onChange={setDuration}
            />
            <div className={chat.surfaceMetricRow}>
              <SurfaceMetric label="最终位置" value={end} unit="m" highlight />
              <SurfaceMetric label="移动距离" value={distance} unit="m" />
            </div>
          </div>
          <div className={chat.surfacePanelActions}>
            <SurfaceAction
              isDisabled={start === 2 && direction === 'right' && speed === 1.5 && duration === 4}
              onPress={() => {
                setStart(2);
                setDirection('right');
                setSpeed(1.5);
                setDuration(4);
              }}
            >
              重置参数
            </SurfaceAction>
          </div>
        </div>
      </ExpandableSurface>
    </div>
  );
}

export const IntelligentUIControls: Story = {
  render: () => <MotionExample />,
};

function StudyControlsExample() {
  const [scope, setScope] = useState('topic');
  const [language, setLanguage] = useState<string | null>('中文');
  return (
    <Card className="w-full max-w-md">
      <Card.Header>
        <Card.Title>Review exercises</Card.Title>
        <Card.Description>Choose what to practice.</Card.Description>
      </Card.Header>
      <SegmentedControl aria-label="Exercise filter" value={scope} onChange={setScope}>
        <SegmentedControl.Option value="topic">This topic · 3</SegmentedControl.Option>
        <SegmentedControl.Option value="all">All · 12</SegmentedControl.Option>
      </SegmentedControl>
      <TextInput label="Study goal" variant="secondary" placeholder="复习导数" />
      <Select
        label="Language"
        variant="secondary"
        data={['中文', 'English']}
        value={language}
        onChange={setLanguage}
        allowDeselect={false}
      />
      <Card.Footer>
        <Button
          variant="secondary"
          onPress={() => {
            setScope('topic');
            setLanguage('中文');
          }}
        >
          Reset options
        </Button>
        <Button isPending>Preparing exercises</Button>
      </Card.Footer>
    </Card>
  );
}

export const StudyControls: Story = { render: () => <StudyControlsExample /> };

const mediaCard = (image: string, name: string, score: string, place: string, notes: string) =>
  `Col([Image("https://picsum.photos/seed/${image}/640/640","${name}"),` +
  `Row([Title("${name}","sm"),Badge("${score}","warning")]),` +
  `Caption("${place}"),Caption("${notes}")])`;

export const OpenUiMediaCarousel: Story = {
  render: () => {
    const fixture = `root = Carousel([${[
      mediaCard(
        'pizza1',
        'Little Nona',
        '9.2',
        'Italian · North Beach',
        'Wood-fired pies and a quiet patio.',
      ),
      mediaCard(
        'pizza2',
        'Golden Slice',
        '9.0',
        'Pizza · Mission',
        'Thin crust, late hours, natural wine.',
      ),
      mediaCard(
        'pizza3',
        "Tony's Pizza Napoletana",
        '8.8',
        'Pizza · North Beach',
        'Classic Neapolitan since 2009.',
      ),
      mediaCard(
        'pizza4',
        'Del Popolo',
        '8.7',
        'Pizza · Nob Hill',
        'Mobile oven turned brick and mortar.',
      ),
    ].join(',')}])`;
    const params = new URLSearchParams(window.location.search);
    const source = params.get('openui') ?? fixture;
    return (
      <div style={{ maxWidth: '48rem', marginInline: 'auto', width: '100%' }}>
        <OpenUiView source={source} expandable={false} />
      </div>
    );
  },
};

const entityFixture = JSON.stringify({
  version: 1,
  nodes: [
    {
      id: 'place',
      type: 'entity',
      title: 'Tartine Bakery',
      subtitle: 'Bakery · $ · 4.6 (2,410)',
      badge: '4.6',
      images: [
        { src: 'https://picsum.photos/seed/tartine1/640/640', alt: 'Tartine interior' },
        { src: 'https://picsum.photos/seed/tartine2/640/640', alt: 'Morning buns' },
        { src: 'https://picsum.photos/seed/tartine3/640/640', alt: 'Country bread' },
      ],
      actionLabel: 'Directions',
      primary: true,
    },
  ],
});

export const EntityCard: Story = {
  render: () => (
    <div className="flex flex-col gap-4" style={{ maxWidth: '32rem' }}>
      <Surface source={entityFixture} />
    </div>
  ),
};
