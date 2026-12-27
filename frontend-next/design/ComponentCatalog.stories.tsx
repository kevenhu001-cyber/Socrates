import { Card } from '@heroui/react/card';
import { Button } from '../app/ui/Button';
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
import { LiveSessionPin } from '../app/features/chat/surface/LiveSessionPin';

const meta = { title: 'Socrates/Component catalog' } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Actions: Story = {
  render: () => (
    <div className="flex flex-wrap gap-4" style={{ alignItems: 'center' }}>
      <HeroButton>Continue</HeroButton>
      <HeroButton variant="secondary">Cancel</HeroButton>
      <HeroButton isDisabled>Unavailable</HeroButton>
      <IconButton aria-label="Copy">
        <CopyIcon />
      </IconButton>
      <IconButton aria-label="Search" compact>
        <SearchIcon />
      </IconButton>
      <IconButton aria-label="Open navigation">
        <PanelIcon size={24} />
      </IconButton>
      <IconButton aria-label="Incognito chat">
        <IncognitoIcon />
      </IconButton>
      <IconButton aria-label="Dictate">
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
        <IconButton aria-label="Search conversations">
          <SearchIcon />
        </IconButton>
      </ActionHint>
      <IconButton aria-label="Copy text" title="Copy text">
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
        padding: 'var(--sc-sp-3)',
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
