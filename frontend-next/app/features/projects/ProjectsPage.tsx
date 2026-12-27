import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { Link as HeroLink } from '@heroui/react/link';
import { Typography } from '@heroui/react/typography';
import { Surface } from '@heroui/react/surface';

import { Alert } from '../../ui/Alert';
import {
  DirectoryEmpty,
  DirectoryHeader,
  DirectoryRowsSkeleton,
  DirectorySearch,
} from '../workspace/DirectoryFrame';
import directory from '../workspace/directory.module.css';
import projectStyles from './ProjectsPage.module.css';
import { useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { Card } from '@heroui/react/card';
import { Badge, Skeleton } from '../../ui/Status';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { useMediaQuery } from '@mantine/hooks';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  useNavigate,
  useParams,
  useOutletContext,
  useSearchParams,
  type ShouldRevalidateFunction,
} from 'react-router';
import { useLanguage } from '../../lib/language';
import { warmRoute } from '../../lib/routeWarmup';
import { useCreateIntent } from '../../lib/useCreateIntent';
import { IconButton } from '../../ui/IconButton';
import {
  AlertIcon,
  ArrowLeftIcon,
  ChatIcon,
  ChevronDownIcon,
  EllipsisIcon,
  NewChatIcon,
  PencilIcon,
  PlusIcon,
  ProjectsIcon,
  SearchIcon,
  TrashIcon,
} from '../../ui/icons';
import { Spinner } from '../../ui/Spinner';
import { createProjectChat, deleteProject, fetchProjects, fetchRecentSessions } from './api';
import { ProjectFormModal } from './ProjectFormModal';
import type { Project, SessionSummary, Translate } from './types';
import type { WorkspaceOutletContext } from '../../routes/workspace';

const PROJECTS_QUERY_KEY = ['projects'] as const;
const RECENT_SESSIONS_QUERY_KEY = ['sessions', 'recent'] as const;

type ProjectSortKey = 'name' | 'updated';
type ProjectSort = { key: ProjectSortKey; direction: 'ascending' | 'descending' };

const isProjects = (path: string) => path === '/projects' || path.startsWith('/projects/');

export const shouldRevalidate: ShouldRevalidateFunction = ({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}) => {
  const mutation = formMethod && formMethod.toUpperCase() !== 'GET';
  if (
    !mutation &&
    isProjects(currentUrl.pathname) &&
    isProjects(nextUrl.pathname) &&
    (currentUrl.pathname !== nextUrl.pathname || currentUrl.search !== nextUrl.search)
  )
    return false;
  return defaultShouldRevalidate;
};

export function clientLoader({ request }: { request: Request }) {
  return warmRoute(request, (client) =>
    client.query({ queryKey: PROJECTS_QUERY_KEY, queryFn: fetchProjects }).catch(() => undefined),
  );
}

function readableError(error: unknown, t: Translate): string {
  return error instanceof Error && error.message
    ? error.message
    : t({ en: 'Something went wrong. Please try again.', zh: '出了点问题，请重试。' });
}

function formatDate(value: string | undefined, t: Translate): string {
  if (!value) return t({ en: 'Unknown date', zh: '未知日期' });
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return t({ en: 'Unknown date', zh: '未知日期' });
  return new Intl.DateTimeFormat(t({ en: 'en-US', zh: 'zh-CN' }), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

function formatProjectUpdated(value: string | undefined, t: Translate): string {
  if (!value) return '—';
  const then = new Date(value).getTime();
  if (!Number.isFinite(then)) return '—';
  const now = Date.now();
  if (now - then < 60_000) return t({ en: 'just now', zh: '刚刚' });
  const minutes = Math.max(1, Math.floor((now - then) / 60_000));
  if (minutes < 60) return t({ en: `${minutes}m`, zh: `${minutes}分钟` });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t({ en: `${hours}h`, zh: `${hours}小时` });
  const startOfDay = (time: number) => {
    const date = new Date(time);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
  };
  const days = Math.max(1, Math.round((startOfDay(now) - startOfDay(then)) / 86_400_000));
  if (days >= 365) {
    const years = Math.floor(days / 365);
    return t({ en: `${years}y`, zh: `${years}年` });
  }
  if (days >= 30) {
    const months = Math.floor(days / 30);
    return t({ en: `${months}mo`, zh: `${months}个月` });
  }
  if (days >= 7) {
    const weeks = Math.floor(days / 7);
    return t({ en: `${weeks}w`, zh: `${weeks}周` });
  }
  return t({ en: `${days}d`, zh: `${days}天` });
}

function safeColor(color: string | null | undefined): string | null {
  return color && /^#[0-9a-f]{3,8}$/i.test(color) ? color : null;
}

function memoryLabel(project: Project, t: Translate): string {
  return project.memoryMode === 'project-only'
    ? t({ en: 'Project-only memory', zh: '仅项目记忆' })
    : t({ en: 'Personal and project memory', zh: '个人与项目记忆' });
}

function ProjectMenu({
  name,
  t,
  onEdit,
  onDelete,
}: Readonly<{
  name: string;
  t: Translate;
  onEdit: () => void;
  onDelete: () => void;
}>) {
  return (
    <Menu position="bottom-end">
      <Menu.Target>
        <IconButton label={`${name}: ${t({ en: 'Project actions', zh: '项目操作' })}`}>
          <EllipsisIcon size={18} />
        </IconButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item leftSection={<PencilIcon size={16} />} onClick={onEdit}>
          {t({ en: 'Edit project', zh: '编辑项目' })}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item leftSection={<TrashIcon size={16} />} color="red" onClick={onDelete}>
          {t({ en: 'Delete project', zh: '删除项目' })}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

function ProjectCard({
  project,
  t,
  onEdit,
  onDelete,
  onStartChat,
  startingChat,
}: Readonly<{
  project: Project;
  t: Translate;
  onEdit: (project: Project) => void;
  onDelete: (project: Project) => void;
  onStartChat: (project: Project) => void;
  startingChat: boolean;
}>) {
  const color = safeColor(project.color);
  const detailPath = `/projects/${encodeURIComponent(project.id)}`;
  return (
    <div className={projectStyles.projectRowWrapper} data-project-row>
      <div className={projectStyles.projectRow}>
        <div className={projectStyles.rowMain}>
          <span className={projectStyles.rowLeading} aria-hidden="true">
            <ProjectsIcon size={16} style={{ color: color ?? undefined }} />
          </span>
          <div className={projectStyles.rowNameWrap}>
            <HeroLink
              href={detailPath}
              routerOptions={{ viewTransition: true }}
              className={['no-underline', `${projectStyles.rowName} ${directory.interactive}`]
                .filter(Boolean)
                .join(' ')}
              style={{ color: 'inherit' }}
            >
              {project.name}
            </HeroLink>
          </div>
        </div>
        <div className={projectStyles.rowUpdated}>
          {formatProjectUpdated(project.updatedAt || project.createdAt, t)}
        </div>
        <div className={projectStyles.rowActions}>
          <ProjectMenu
            name={project.name}
            t={t}
            onEdit={() => onEdit(project)}
            onDelete={() => onDelete(project)}
          />
          <IconButton
            className={projectStyles.startChatButton}
            label={t({
              en: `Start new chat in ${project.name}`,
              zh: `在“${project.name}”中开始新对话`,
            })}
            isDisabled={startingChat}
            onClick={(event) => {
              event.stopPropagation();
              onStartChat(project);
            }}
          >
            <NewChatIcon size={16} />
          </IconButton>
        </div>
      </div>
    </div>
  );
}

function SessionRow({ session, t }: Readonly<{ session: SessionSummary; t: Translate }>) {
  const title =
    session.title?.trim() || session.topic?.trim() || t({ en: 'Untitled chat', zh: '未命名对话' });
  return (
    <Card className={directory.row}>
      <HeroLink
        href={`/chat/${encodeURIComponent(session.id)}`}
        routerOptions={{ viewTransition: true }}
        className={['no-underline', directory.interactive].filter(Boolean).join(' ')}
      >
        <div
          className="flex"
          style={{ gap: '0.75rem', alignItems: 'flex-start', flexWrap: 'nowrap' }}
        >
          <Surface
            aria-hidden="true"
            className="inline-grid place-items-center rounded-full"
            style={{ width: 34, height: 34 }}
          >
            <ChatIcon size={18} />
          </Surface>
          <div className="flex flex-col" style={{ gap: 2, minWidth: 0 }}>
            <Typography.Paragraph
              style={{
                fontWeight: 500,
                display: '-webkit-box',
                overflow: 'hidden',
                WebkitBoxOrient: 'vertical',
                WebkitLineClamp: 1,
              }}
            >
              {title}
            </Typography.Paragraph>
            {session.preview ? (
              <Typography.Paragraph
                size="sm"
                color="muted"
                style={{
                  display: '-webkit-box',
                  overflow: 'hidden',
                  WebkitBoxOrient: 'vertical',
                  WebkitLineClamp: 1,
                }}
              >
                {session.preview}
              </Typography.Paragraph>
            ) : null}
            <Typography.Paragraph size="xs" color="muted">
              {formatDate(session.updatedAt || session.createdAt, t)}
            </Typography.Paragraph>
          </div>
        </div>
      </HeroLink>
    </Card>
  );
}

function ProjectDetail({
  project,
  t,
  onEdit,
  onDelete,
}: Readonly<{
  project: Project;
  t: Translate;
  onEdit: () => void;
  onDelete: () => void;
}>) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const sessionsQuery = useQuery({
    queryKey: RECENT_SESSIONS_QUERY_KEY,
    queryFn: fetchRecentSessions,
  });
  const createChat = useMutation({
    mutationFn: (projectId: string) => createProjectChat(projectId),
    onSuccess: (session) => {
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
      void navigate(`/chat/${encodeURIComponent(session.id)}`, { viewTransition: true });
    },
  });

  const sessions = useMemo(
    () => (sessionsQuery.data?.sessions ?? []).filter((entry) => entry.projectId === project.id),
    [sessionsQuery.data, project.id],
  );

  let sessionsBody: ReactNode;
  if (sessionsQuery.isPending) {
    sessionsBody = (
      <DirectoryRowsSkeleton
        rows={3}
        label={t({ en: 'Loading project chats', zh: '正在加载项目对话' })}
      />
    );
  } else if (sessionsQuery.isError) {
    sessionsBody = (
      <Alert
        color="red"
        icon={<AlertIcon size={18} />}
        title={t({ en: 'Could not load chats', zh: '无法加载对话' })}
      >
        <div className="flex flex-col" style={{ gap: '0.5rem', alignItems: 'flex-start' }}>
          <Typography.Paragraph size="sm">
            {readableError(sessionsQuery.error, t)}
          </Typography.Paragraph>
          <HeroButton
            variant="secondary"
            size="sm"
            onPress={() => void sessionsQuery.refetch()}
          >
            {t({ en: 'Retry', zh: '重试' })}
          </HeroButton>
        </div>
      </Alert>
    );
  } else if (sessions.length === 0) {
    sessionsBody = (
      <DirectoryEmpty
        icon={<ChatIcon size={24} />}
        title={t({ en: 'No chats yet', zh: '还没有对话' })}
        description={t({
          en: 'Start a conversation and it will stay grouped with this project.',
          zh: '开始一段对话，它会归入此项目。',
        })}
      />
    );
  } else {
    sessionsBody = (
      <div className="flex flex-col" style={{ gap: 0 }}>
        {sessions.map((session) => (
          <SessionRow key={session.id} session={session} t={t} />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col" style={{ gap: '1.25rem' }}>
      <HeroLink
        href="/projects"
        routerOptions={{ viewTransition: true }}
        className={['text-sm text-muted no-underline', undefined].filter(Boolean).join(' ')}
      >
        <span className="flex items-center flex-wrap" style={{ gap: 4 }}>
          <ArrowLeftIcon size={16} />
          {t({ en: 'All projects', zh: '所有项目' })}
        </span>
      </HeroLink>

      <DirectoryHeader
        title={project.name}
        action={
          <div className="flex items-center flex-wrap" style={{ gap: '0.5rem' }}>
            <HeroButton
              size="lg"
              isPending={createChat.isPending}
              onPress={() => createChat.mutate(project.id)}
            >
              {createChat.isPending ? <HeroSpinner size="sm" color="current" /> : null}
              <NewChatIcon size={18} />
              {t({ en: 'New chat', zh: '新对话' })}
            </HeroButton>
            <ProjectMenu name={project.name} t={t} onEdit={onEdit} onDelete={onDelete} />
          </div>
        }
      />
      <div className="flex flex-col" style={{ gap: 4 }}>
        {project.description && <Typography.Paragraph>{project.description}</Typography.Paragraph>}
        <Typography.Paragraph size="xs" color="muted">
          {memoryLabel(project, t)} · {t({ en: 'Created', zh: '创建于' })}{' '}
          {formatDate(project.createdAt, t)}
        </Typography.Paragraph>
      </div>

      {createChat.isError ? (
        <Alert color="red" icon={<AlertIcon size={18} />}>
          {readableError(createChat.error, t)}
        </Alert>
      ) : null}

      <Card>
        <div className="flex flex-col" style={{ gap: '0.75rem' }}>
          <Typography.Paragraph style={{ fontWeight: 600 }}>
            {t({ en: 'Project instructions', zh: '项目指令' })}
          </Typography.Paragraph>
          {project.systemPrompt ? (
            <Typography.Paragraph size="sm" style={{ whiteSpace: 'pre-wrap' }}>
              {project.systemPrompt}
            </Typography.Paragraph>
          ) : (
            <Typography.Paragraph size="sm" color="muted">
              {t({
                en: 'No project instructions yet. Add them so every chat starts with the same context.',
                zh: '尚未添加项目指令。添加后，每次对话都会从相同背景开始。',
              })}
            </Typography.Paragraph>
          )}
        </div>
      </Card>

      <div className="flex flex-col" style={{ gap: '0.75rem' }}>
        <div
          className="flex items-center flex-wrap gap-4"
          style={{ justifyContent: 'space-between' }}
        >
          <Typography.Heading level={2}>
            {t({ en: 'Chats in this project', zh: '此项目中的对话' })}
          </Typography.Heading>
          {sessionsQuery.isSuccess ? (
            <Badge variant="light" color="gray">
              {sessions.length}
            </Badge>
          ) : null}
        </div>
        {sessionsBody}
        {sessionsQuery.isSuccess && sessionsQuery.data?.nextCursor ? (
          <Typography.Paragraph size="xs" color="muted">
            {t({
              en: 'Showing a recent window of chats. Older chats remain available from the sidebar.',
              zh: '仅显示近期的一部分对话，更早的对话仍可在侧栏中找到。',
            })}
          </Typography.Paragraph>
        ) : null}
      </div>
    </div>
  );
}

function nextSort(current: ProjectSort, key: ProjectSortKey): ProjectSort {
  if (current.key === key) {
    return {
      key,
      direction: current.direction === 'descending' ? 'ascending' : 'descending',
    };
  }
  return { key, direction: key === 'name' ? 'ascending' : 'descending' };
}

function sortAriaLabel(
  label: string,
  active: boolean,
  direction: ProjectSort['direction'],
  t: Translate,
): string | undefined {
  if (!active) return undefined;
  return `${label} ${direction === 'ascending' ? t({ en: 'Ascending', zh: '升序' }) : t({ en: 'Descending', zh: '降序' })}`;
}

function ProjectDetailPane({
  pending,
  isError,
  error,
  onRetry,
  selectedProject,
  t,
  onEdit,
  onDelete,
  onBack,
}: Readonly<{
  pending: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  selectedProject: Project | null;
  t: Translate;
  onEdit: (project: Project) => void;
  onDelete: (project: Project) => void;
  onBack: () => void;
}>) {
  let body: ReactNode;
  if (pending) {
    body = (
      <div className="flex flex-col" style={{ gap: '1rem' }}>
        <Skeleton height={28} width={160} />
        <Skeleton height={120} radius="md" />
        <Skeleton height={200} radius="md" />
      </div>
    );
  } else if (isError) {
    body = (
      <Alert
        color="red"
        icon={<AlertIcon size={18} />}
        title={t({ en: 'Could not load this project', zh: '无法加载此项目' })}
      >
        <div className="flex flex-col" style={{ gap: '0.5rem', alignItems: 'flex-start' }}>
          <Typography.Paragraph size="sm">{readableError(error, t)}</Typography.Paragraph>
          <HeroButton variant="secondary" size="sm" onPress={onRetry}>
            {t({ en: 'Retry', zh: '重试' })}
          </HeroButton>
        </div>
      </Alert>
    );
  } else if (selectedProject) {
    body = (
      <ProjectDetail
        project={selectedProject}
        t={t}
        onEdit={() => onEdit(selectedProject)}
        onDelete={() => onDelete(selectedProject)}
      />
    );
  } else {
    body = (
      <DirectoryEmpty
        icon={<AlertIcon size={24} />}
        title={t({ en: 'Project not found', zh: '未找到项目' })}
        description={t({
          en: 'It may have been deleted. Open the project directory to pick another one.',
          zh: '它可能已被删除。请返回项目目录选择其他项目。',
        })}
        action={
          <HeroButton variant="secondary" onPress={onBack}>
            {<ArrowLeftIcon size={16} />}
            {t({ en: 'Back to projects', zh: '返回项目' })}
          </HeroButton>
        }
      />
    );
  }
  return body;
}

function ProjectListBody({
  pending,
  isError,
  error,
  onRetry,
  projects,
  sortedVisibleProjects,
  query,
  onClearQuery,
  onCreate,
  onCreateWithName,
  sortButton,
  t,
  onEdit,
  onDelete,
  onStartChat,
  startChatPending,
  startChatProjectId,
  showMobileEmpty,
  emptyDescription,
}: Readonly<{
  pending: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  projects: Project[];
  sortedVisibleProjects: Project[];
  query: string;
  onClearQuery: () => void;
  onCreate: () => void;
  onCreateWithName: (name: string) => void;
  sortButton: (key: ProjectSortKey, label: string) => ReactNode;
  t: Translate;
  onEdit: (project: Project) => void;
  onDelete: (project: Project) => void;
  onStartChat: (project: Project) => void;
  startChatPending: boolean;
  startChatProjectId: string | undefined;
  showMobileEmpty: boolean;
  emptyDescription: ReactNode;
}>) {
  let body: ReactNode;
  if (pending) {
    body = (
      <DirectoryRowsSkeleton
        rows={3}
        label={t({ en: 'Loading projects', zh: '正在加载项目' })}
      />
    );
  } else if (isError) {
    body = (
      <Alert
        color="red"
        icon={<AlertIcon size={18} />}
        title={t({ en: 'Could not load projects', zh: '无法加载项目' })}
      >
        <div className="flex flex-col" style={{ gap: '0.5rem', alignItems: 'flex-start' }}>
          <Typography.Paragraph size="sm">{readableError(error, t)}</Typography.Paragraph>
          <HeroButton variant="secondary" size="sm" onPress={onRetry}>
            {t({ en: 'Retry', zh: '重试' })}
          </HeroButton>
        </div>
      </Alert>
    );
  } else if (projects.length === 0) {
    body = (
      <div className={projectStyles.emptyArea}>
        {showMobileEmpty && emptyDescription}
        <HeroButton
          variant="primary"
          size="md"
          className={projectStyles.createButton}
          onPress={onCreate}
        >
          <PlusIcon size={16} />
          {t({ en: 'New project', zh: '新建项目' })}
        </HeroButton>
      </div>
    );
  } else if (sortedVisibleProjects.length === 0) {
    body = (
      <DirectoryEmpty
        icon={<SearchIcon size={24} />}
        title={t({ en: 'No matching projects', zh: '没有匹配的项目' })}
        description={t({
          en: 'Try a different search.',
          zh: '请尝试其他关键词。',
        })}
        action={
          <div
            className="flex items-center flex-wrap"
            style={{ gap: '0.5rem', justifyContent: 'center' }}
          >
            {query.trim().length <= 80 && (
              <HeroButton onPress={() => onCreateWithName(query.trim())}>
                {t({ en: 'Create with this name', zh: '用此名称创建项目' })}
              </HeroButton>
            )}
            <HeroButton variant="ghost" onPress={onClearQuery}>
              {t({ en: 'Clear search', zh: '清除搜索' })}
            </HeroButton>
          </div>
        }
      />
    );
  } else {
    body = (
      <>
        <div className={projectStyles.tableHeader}>
          {sortButton('name', t({ en: 'Name', zh: '名称' }))}
          {sortButton('updated', t({ en: 'Updated', zh: '更新时间' }))}
          <span />
        </div>
        <div className={projectStyles.projectRows}>
          {sortedVisibleProjects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              t={t}
              onEdit={onEdit}
              onDelete={onDelete}
              onStartChat={onStartChat}
              startingChat={startChatPending && startChatProjectId === project.id}
            />
          ))}
        </div>
      </>
    );
  }
  return <div>{body}</div>;
}

function ProjectsIndex({
  mobile,
  mobileHeaderSlot,
  mobileIndexHeader,
  projectsSuccess,
  projectsCount,
  emptyDescription,
  searchControl,
  createControl,
  query,
  startChatError,
  startChatIsError,
  t,
  ...listProps
}: Readonly<{
  mobile: boolean;
  mobileHeaderSlot: HTMLDivElement | null | undefined;
  mobileIndexHeader: ReactNode;
  projectsSuccess: boolean;
  projectsCount: number;
  emptyDescription: ReactNode;
  searchControl: ReactNode;
  createControl: ReactNode;
  query: string;
  startChatError: unknown;
  startChatIsError: boolean;
  t: Translate;
  pending: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  projects: Project[];
  sortedVisibleProjects: Project[];
  onClearQuery: () => void;
  onCreate: () => void;
  onCreateWithName: (name: string) => void;
  sortButton: (key: ProjectSortKey, label: string) => ReactNode;
  onEdit: (project: Project) => void;
  onDelete: (project: Project) => void;
  onStartChat: (project: Project) => void;
  startChatPending: boolean;
  startChatProjectId: string | undefined;
}>) {
  const showMobileEmpty = Boolean(mobile && mobileHeaderSlot);
  return (
    <>
      {showMobileEmpty && mobileHeaderSlot
        ? createPortal(mobileIndexHeader, mobileHeaderSlot)
        : null}
      {!showMobileEmpty ? (
        <header className={projectStyles.indexHeader}>
          <div className={projectStyles.titleGroup}>
            <Typography.Heading level={1} className={projectStyles.title}>
              {t({ en: 'Projects', zh: '项目' })}
            </Typography.Heading>
            {projectsSuccess && projectsCount === 0 ? emptyDescription : null}
          </div>
          <div className={projectStyles.headerActions}>
            {searchControl}
            {createControl}
          </div>
        </header>
      ) : null}
      {showMobileEmpty && searchControl ? (
        <div
          className={projectStyles.mobileSearch}
          onPointerDown={(event) => {
            if (event.target !== event.currentTarget) return;
            event.preventDefault();
            event.currentTarget.querySelector('input')?.focus();
          }}
        >
          {searchControl}
        </div>
      ) : null}
      {startChatIsError ? (
        <Alert
          color="red"
          icon={<AlertIcon size={18} />}
          title={t({ en: 'Could not start the project chat', zh: '无法开始项目对话' })}
          style={{ marginBlockEnd: 16 }}
        >
          {readableError(startChatError, t)}
        </Alert>
      ) : null}
      <ProjectListBody
        {...listProps}
        query={query}
        t={t}
        showMobileEmpty={showMobileEmpty}
        emptyDescription={emptyDescription}
      />
    </>
  );
}

function DeleteProjectModal({
  deleteTarget,
  pending,
  isError,
  error,
  onClose,
  onConfirm,
  t,
}: Readonly<{
  deleteTarget: Project | null;
  pending: boolean;
  isError: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: () => void;
  t: Translate;
}>) {
  let description: string | null = null;
  if (deleteTarget) {
    description = t({
      en: `Deleting “${deleteTarget.name}” permanently removes its chats, files, artifacts, and memories. This cannot be undone.`,
      zh: `删除“${deleteTarget.name}”会永久移除它的对话、文件、产物和记忆。此操作无法撤销。`,
    });
  }
  return (
    <Modal
      opened={Boolean(deleteTarget)}
      onClose={onClose}
      title={t({ en: 'Delete this project?', zh: '删除此项目？' })}
      centered
    >
      <div className="flex flex-col" style={{ gap: '1rem' }}>
        <Typography.Paragraph size="sm">{description}</Typography.Paragraph>
        {isError ? (
          <Alert color="red" icon={<AlertIcon size={18} />}>
            {readableError(error, t)}
          </Alert>
        ) : null}
        {pending ? (
          <div className="flex items-center flex-wrap" style={{ gap: '0.5rem' }}>
            <Spinner size="xs" />
            <Typography.Paragraph size="sm" color="muted">
              {t({ en: 'Deleting project…', zh: '正在删除项目…' })}
            </Typography.Paragraph>
          </div>
        ) : null}
        <div
          className="flex items-center flex-wrap"
          style={{ gap: '0.75rem', justifyContent: 'flex-end' }}
        >
          <HeroButton variant="secondary" onPress={onClose}>
            {t({ en: 'Cancel', zh: '取消' })}
          </HeroButton>
          <HeroButton variant="danger" isPending={pending} onPress={onConfirm}>
            {pending ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Delete project', zh: '删除项目' })}
          </HeroButton>
        </div>
      </div>
    </Modal>
  );
}

export default function ProjectsPage({
  projectId: projectIdProp,
}: Readonly<{ projectId?: string }> = {}) {
  const params = useParams<{ projectId?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const t = useLanguage();
  const mobileHeaderSlot = useOutletContext<WorkspaceOutletContext | undefined>()?.mobileHeaderSlot;
  const mobile = useMediaQuery('(max-width: 47.999em)', undefined, {
    getInitialValueInEffect: false,
  });
  const projectId = projectIdProp ?? params.projectId ?? searchParams.get('projectId') ?? null;
  const createIntent = useCreateIntent();
  const creatingFromSidebar = !projectId && createIntent.requested;

  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<ProjectSort>({ key: 'updated', direction: 'descending' });
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);

  const projectsQuery = useQuery({ queryKey: PROJECTS_QUERY_KEY, queryFn: fetchProjects });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteProject(id),
    onSuccess: (_result, id) => {
      void queryClient.invalidateQueries({ queryKey: PROJECTS_QUERY_KEY });
      setDeleteTarget(null);
      if (projectId === id) void navigate('/projects');
    },
  });

  const startChatMutation = useMutation({
    mutationFn: (project: Project) => createProjectChat(project.id),
    onSuccess: (session) => {
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
      void navigate(`/chat/${encodeURIComponent(session.id)}`, { viewTransition: true });
    },
  });

  const projects = useMemo(() => projectsQuery.data?.projects ?? [], [projectsQuery.data]);
  const visibleProjects = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return projects;
    return projects.filter((project) =>
      [project.name, project.description, project.systemPrompt]
        .filter((value): value is string => Boolean(value))
        .join(' ')
        .toLowerCase()
        .includes(needle),
    );
  }, [projects, query]);
  const sortedVisibleProjects = useMemo(() => {
    const direction = sort.direction === 'ascending' ? 1 : -1;
    const collator = new Intl.Collator(t({ en: 'en-US', zh: 'zh-CN' }));
    return [...visibleProjects].sort((a, b) => {
      if (sort.key === 'name') return collator.compare(a.name, b.name) * direction;
      const aTime = Date.parse(a.updatedAt || a.createdAt || '') || 0;
      const bTime = Date.parse(b.updatedAt || b.createdAt || '') || 0;
      return (aTime - bTime) * direction;
    });
  }, [visibleProjects, sort, t]);

  function toggleSort(key: ProjectSortKey) {
    setSort((current) => nextSort(current, key));
  }

  function sortButton(key: ProjectSortKey, label: string) {
    const active = sort.key === key;
    return (
      <HeroButton
        variant="ghost"
        type="button"
        className={`${projectStyles.sortButton} ${key === 'updated' ? projectStyles.updatedSort : ''}`}
        aria-label={sortAriaLabel(label, active, sort.direction, t)}
        data-active={active || undefined}
        data-direction={active ? sort.direction : undefined}
        onPress={() => toggleSort(key)}
      >
        <span>{label}</span>
        {active ? <ChevronDownIcon size={16} aria-hidden /> : null}
      </HeroButton>
    );
  }

  const selectedProject = projectId
    ? (projects.find((project) => project.id === projectId) ?? null)
    : null;

  const [initialName, setInitialName] = useState('');
  function openCreate() {
    setInitialName('');
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(project: Project) {
    setEditing(project);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
    createIntent.clear();
  }

  const directoryHasEntries = projects.length > 0 || query.trim().length > 0;
  const createControl = directoryHasEntries ? (
    <HeroButton
      variant="primary"
      size="md"
      className={projectStyles.createButton}
      aria-label={t({ en: 'Create project', zh: '创建项目' })}
      onPress={openCreate}
    >
      <PlusIcon size={16} />
      {t({ en: 'Create', zh: '创建' })}
    </HeroButton>
  ) : null;
  const searchControl = directoryHasEntries ? (
    <DirectorySearch
      label={t({ en: 'Search projects', zh: '搜索项目' })}
      value={query}
      onChange={setQuery}
      className={projectStyles.headerSearch}
    />
  ) : null;
  const emptyDescription = (
    <Typography.Paragraph className={projectStyles.subtitle}>
      {t({
        en: 'Create a project to keep related chats, files, and instructions together',
        zh: '创建项目，把相关对话、文件和指令整理在一起',
      })}
    </Typography.Paragraph>
  );
  const mobileIndexHeader = (
    <div className={projectStyles.mobileTopbar} data-directory-header>
      <Typography.Heading level={1} className={projectStyles.mobileTitle}>
        {t({ en: 'Projects', zh: '项目' })}
      </Typography.Heading>
      {createControl}
    </div>
  );

  return (
    <div
      className={`${directory.page} ${projectStyles.page}`}
      data-projects-index={!projectId || undefined}
    >
      <div className="flex flex-col" style={{ gap: projectId ? 'lg' : 0 }}>
        {projectId ? (
          <ProjectDetailPane
            pending={projectsQuery.isPending}
            isError={projectsQuery.isError}
            error={projectsQuery.error}
            onRetry={() => void projectsQuery.refetch()}
            selectedProject={selectedProject}
            t={t}
            onEdit={openEdit}
            onDelete={setDeleteTarget}
            onBack={() => void navigate('/projects')}
          />
        ) : (
          <ProjectsIndex
            mobile={mobile}
            mobileHeaderSlot={mobileHeaderSlot}
            mobileIndexHeader={mobileIndexHeader}
            projectsSuccess={projectsQuery.isSuccess}
            projectsCount={projects.length}
            emptyDescription={emptyDescription}
            searchControl={searchControl}
            createControl={createControl}
            query={query}
            startChatError={startChatMutation.error}
            startChatIsError={startChatMutation.isError}
            t={t}
            pending={projectsQuery.isPending}
            isError={projectsQuery.isError}
            error={projectsQuery.error}
            onRetry={() => void projectsQuery.refetch()}
            projects={projects}
            sortedVisibleProjects={sortedVisibleProjects}
            onClearQuery={() => setQuery('')}
            onCreate={openCreate}
            onCreateWithName={(name) => {
              openCreate();
              setInitialName(name);
            }}
            sortButton={sortButton}
            onEdit={openEdit}
            onDelete={setDeleteTarget}
            onStartChat={(project) => startChatMutation.mutate(project)}
            startChatPending={startChatMutation.isPending}
            startChatProjectId={startChatMutation.variables?.id}
          />
        )}
      </div>

      <ProjectFormModal
        initialName={creatingFromSidebar || editing ? '' : initialName}
        opened={formOpen || creatingFromSidebar}
        project={creatingFromSidebar ? null : editing}
        t={t}
        onClose={closeForm}
      />

      <DeleteProjectModal
        deleteTarget={deleteTarget}
        pending={deleteMutation.isPending}
        isError={deleteMutation.isError}
        error={deleteMutation.error}
        onClose={() => {
          deleteMutation.reset();
          setDeleteTarget(null);
        }}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
        t={t}
      />
    </div>
  );
}
