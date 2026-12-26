import { Button as SdkButton } from '@openai/apps-sdk-ui/components/Button';
import {
  DirectoryEmpty,
  DirectoryHeader,
  DirectoryRowsSkeleton,
  DirectorySearch,
} from '../workspace/DirectoryFrame';
import directory from '../workspace/directory.module.css';
import projectStyles from './ProjectsPage.module.css';
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Group,
  Menu,
  Paper,
  Skeleton,
  Stack,
  Text,
  ThemeIcon,
  Title,
} from '@mantine/core';
import { Modal } from '../../ui/Modal';
import { useMediaQuery } from '@mantine/hooks';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Link,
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
    client.prefetchQuery({ queryKey: PROJECTS_QUERY_KEY, queryFn: fetchProjects }),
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
}: {
  name: string;
  t: Translate;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <IconButton aria-label={`${name}: ${t({ en: 'Project actions', zh: '项目操作' })}`}>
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
}: {
  project: Project;
  t: Translate;
  onEdit: (project: Project) => void;
  onDelete: (project: Project) => void;
  onStartChat: (project: Project) => void;
  startingChat: boolean;
}) {
  const navigate = useNavigate();
  const color = safeColor(project.color);
  const detailPath = `/projects/${encodeURIComponent(project.id)}`;
  return (
    <div className={projectStyles.projectRowWrapper} data-project-row>
      <div
        className={projectStyles.projectRow}
        role="presentation"
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest('a,button')) return;
          navigate(detailPath, { viewTransition: true });
        }}
      >
        <div className={projectStyles.rowMain}>
          <span className={projectStyles.rowLeading} aria-hidden="true">
            <ProjectsIcon size={16} style={{ color: color ?? undefined }} />
          </span>
          <div className={projectStyles.rowNameWrap}>
            <Anchor
              component={Link}
              to={detailPath}
              viewTransition
              className={`${projectStyles.rowName} ${directory.interactive}`}
              underline="never"
              style={{ color: 'inherit' }}
            >
              {project.name}
            </Anchor>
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
            aria-label={t({ en: `Start new chat in ${project.name}`, zh: `在“${project.name}”中开始新对话` })}
            disabled={startingChat}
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

function SessionRow({ session, t }: { session: SessionSummary; t: Translate }) {
  const title =
    session.title?.trim() || session.topic?.trim() || t({ en: 'Untitled chat', zh: '未命名对话' });
  return (
    <Paper className={directory.row}>
      <Anchor
        component={Link}
        to={`/chat/${encodeURIComponent(session.id)}`}
        viewTransition
        className={directory.interactive}
        underline="never"
      >
        <Group wrap="nowrap" align="flex-start" gap="sm">
          <ThemeIcon size={34} radius="md" variant="light" color="gray">
            <ChatIcon size={18} />
          </ThemeIcon>
          <Stack gap={2} style={{ minWidth: 0 }}>
            <Text fw={500} lineClamp={1}>
              {title}
            </Text>
            {session.preview ? (
              <Text size="sm" c="dimmed" lineClamp={1}>
                {session.preview}
              </Text>
            ) : null}
            <Text size="xs" c="dimmed">
              {formatDate(session.updatedAt || session.createdAt, t)}
            </Text>
          </Stack>
        </Group>
      </Anchor>
    </Paper>
  );
}

function ProjectDetail({
  project,
  t,
  onEdit,
  onDelete,
}: {
  project: Project;
  t: Translate;
  onEdit: () => void;
  onDelete: () => void;
}) {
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

  return (
    <Stack gap="lg">
      <Anchor
        component={Link}
        to="/projects"
        viewTransition
        underline="never"
        c="dimmed"
        size="sm"
      >
        <Group gap={4} component="span">
          <ArrowLeftIcon size={16} />
          {t({ en: 'All projects', zh: '所有项目' })}
        </Group>
      </Anchor>

      <DirectoryHeader
        title={project.name}
        action={
          <Group gap="xs">
            <SdkButton
              color="primary"
              pill
              size="lg"
              loading={createChat.isPending}
              onClick={() => createChat.mutate(project.id)}
            >
              <NewChatIcon size={18} />
              {t({ en: 'New chat', zh: '新对话' })}
            </SdkButton>
            <ProjectMenu name={project.name} t={t} onEdit={onEdit} onDelete={onDelete} />
          </Group>
        }
      />
      <Stack gap={4}>
        {project.description && <Text>{project.description}</Text>}
        <Text size="xs" c="dimmed">
          {memoryLabel(project, t)} · {t({ en: 'Created', zh: '创建于' })}{' '}
          {formatDate(project.createdAt, t)}
        </Text>
      </Stack>

      {createChat.isError ? (
        <Alert color="red" icon={<AlertIcon size={18} />}>
          {readableError(createChat.error, t)}
        </Alert>
      ) : null}

      <Paper withBorder radius="md" p="md">
        <Stack gap="sm">
          <Text fw={600}>{t({ en: 'Project instructions', zh: '项目指令' })}</Text>
          {project.systemPrompt ? (
            <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
              {project.systemPrompt}
            </Text>
          ) : (
            <Text size="sm" c="dimmed">
              {t({
                en: 'No project instructions yet. Add them so every chat starts with the same context.',
                zh: '尚未添加项目指令。添加后，每次对话都会从相同背景开始。',
              })}
            </Text>
          )}
        </Stack>
      </Paper>

      <Stack gap="sm">
        <Group justify="space-between">
          <Title order={2} size="h4">
            {t({ en: 'Chats in this project', zh: '此项目中的对话' })}
          </Title>
          {sessionsQuery.isSuccess ? (
            <Badge variant="light" color="gray">
              {sessions.length}
            </Badge>
          ) : null}
        </Group>
        {sessionsQuery.isPending ? (
          <DirectoryRowsSkeleton
            rows={3}
            label={t({ en: 'Loading project chats', zh: '正在加载项目对话' })}
          />
        ) : sessionsQuery.isError ? (
          <Alert
            color="red"
            icon={<AlertIcon size={18} />}
            title={t({ en: 'Could not load chats', zh: '无法加载对话' })}
          >
            <Stack gap="xs" align="flex-start">
              <Text size="sm">{readableError(sessionsQuery.error, t)}</Text>
              <Button size="xs" variant="light" onClick={() => void sessionsQuery.refetch()}>
                {t({ en: 'Retry', zh: '重试' })}
              </Button>
            </Stack>
          </Alert>
        ) : sessions.length === 0 ? (
          <DirectoryEmpty
            icon={<ChatIcon size={24} />}
            title={t({ en: 'No chats yet', zh: '还没有对话' })}
            description={t({
              en: 'Start a conversation and it will stay grouped with this project.',
              zh: '开始一段对话，它会归入此项目。',
            })}
          />
        ) : (
          <Stack gap={0}>
            {sessions.map((session) => (
              <SessionRow key={session.id} session={session} t={t} />
            ))}
          </Stack>
        )}
        {sessionsQuery.isSuccess && sessionsQuery.data?.nextCursor ? (
          <Text size="xs" c="dimmed">
            {t({
              en: 'Showing a recent window of chats. Older chats remain available from the sidebar.',
              zh: '仅显示近期的一部分对话，更早的对话仍可在侧栏中找到。',
            })}
          </Text>
        ) : null}
      </Stack>
    </Stack>
  );
}

export default function ProjectsPage({ projectId: projectIdProp }: { projectId?: string } = {}) {
  const params = useParams<{ projectId?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const t = useLanguage();
  const mobileHeaderSlot = useOutletContext<WorkspaceOutletContext | undefined>()?.mobileHeaderSlot;
  const mobile = useMediaQuery('(max-width: 47.999em)', undefined, {
    getInitialValueInEffect: false,
  });
  const rawProjectId = projectIdProp ?? params.projectId ?? searchParams.get('projectId') ?? null;
  const projectId = rawProjectId ? rawProjectId : null;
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
      if (projectId === id) navigate('/projects');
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
    setSort((current) => ({
      key,
      direction:
        current.key === key
          ? current.direction === 'descending'
            ? 'ascending'
            : 'descending'
          : key === 'name'
            ? 'ascending'
            : 'descending',
    }));
  }

  function sortButton(key: ProjectSortKey, label: string) {
    const active = sort.key === key;
    const ariaLabel = active
      ? `${label} ${sort.direction === 'ascending' ? t({ en: 'Ascending', zh: '升序' }) : t({ en: 'Descending', zh: '降序' })}`
      : undefined;
    return (
      <button
        type="button"
        className={`${projectStyles.sortButton} ${key === 'updated' ? projectStyles.updatedSort : ''}`}
        aria-label={ariaLabel}
        data-active={active || undefined}
        data-direction={active ? sort.direction : undefined}
        onClick={() => toggleSort(key)}
      >
        <span>{label}</span>
        {active ? <ChevronDownIcon size={16} aria-hidden /> : null}
      </button>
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
    <SdkButton
      color="primary"
      pill
      size="lg"
      className={projectStyles.createButton}
      aria-label={t({ en: 'Create project', zh: '创建项目' })}
      onClick={openCreate}
    >
      <PlusIcon size={16} />
      {t({ en: 'Create', zh: '创建' })}
    </SdkButton>
  ) : null;
  const searchControl = directoryHasEntries ? (
    <DirectorySearch
      label={t({ en: 'Search projects', zh: '搜索项目' })}
      value={query}
      onChange={setQuery}
      className={projectStyles.headerSearch}
      variant="outline"
      size="lg"
    />
  ) : null;
  const emptyDescription = (
    <Text className={projectStyles.subtitle}>
      {t({
        en: 'Create a project to keep related chats, files, and instructions together',
        zh: '创建项目，把相关对话、文件和指令整理在一起',
      })}
    </Text>
  );
  const mobileIndexHeader = (
    <div className={projectStyles.mobileTopbar} data-directory-header>
      <Title order={1} className={projectStyles.mobileTitle}>
        {t({ en: 'Projects', zh: '项目' })}
      </Title>
      {createControl}
    </div>
  );

  return (
    <div
      className={`${directory.page} ${projectStyles.page}`}
      data-projects-index={!projectId || undefined}
    >
      <Stack gap={projectId ? 'lg' : 0}>
        {projectId ? (
          projectsQuery.isPending ? (
            <Stack gap="md">
              <Skeleton height={28} width={160} />
              <Skeleton height={120} radius="md" />
              <Skeleton height={200} radius="md" />
            </Stack>
          ) : projectsQuery.isError ? (
            <Alert
              color="red"
              icon={<AlertIcon size={18} />}
              title={t({ en: 'Could not load this project', zh: '无法加载此项目' })}
            >
              <Stack gap="xs" align="flex-start">
                <Text size="sm">{readableError(projectsQuery.error, t)}</Text>
                <Button size="xs" variant="light" onClick={() => void projectsQuery.refetch()}>
                  {t({ en: 'Retry', zh: '重试' })}
                </Button>
              </Stack>
            </Alert>
          ) : selectedProject ? (
            <ProjectDetail
              project={selectedProject}
              t={t}
              onEdit={() => openEdit(selectedProject)}
              onDelete={() => setDeleteTarget(selectedProject)}
            />
          ) : (
            <DirectoryEmpty
              icon={<AlertIcon size={24} />}
              title={t({ en: 'Project not found', zh: '未找到项目' })}
              description={t({
                en: 'It may have been deleted. Open the project directory to pick another one.',
                zh: '它可能已被删除。请返回项目目录选择其他项目。',
              })}
              action={
                <Button
                  variant="light"
                  leftSection={<ArrowLeftIcon size={16} />}
                  onClick={() => navigate('/projects')}
                >
                  {t({ en: 'Back to projects', zh: '返回项目' })}
                </Button>
              }
            />
          )
        ) : (
          <>
            {mobile && mobileHeaderSlot ? createPortal(mobileIndexHeader, mobileHeaderSlot) : null}
            {!mobile || !mobileHeaderSlot ? (
              <header className={projectStyles.indexHeader}>
                <div className={projectStyles.titleGroup}>
                  <Title order={1} className={projectStyles.title}>
                    {t({ en: 'Projects', zh: '项目' })}
                  </Title>
                  {projectsQuery.isSuccess && !projects.length && emptyDescription}
                </div>
                <div className={projectStyles.headerActions}>
                  {searchControl}
                  {createControl}
                </div>
              </header>
            ) : null}
            {mobile && mobileHeaderSlot && searchControl ? (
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
            {startChatMutation.isError ? (
              <Alert
                color="red"
                icon={<AlertIcon size={18} />}
                title={t({ en: 'Could not start the project chat', zh: '无法开始项目对话' })}
                style={{ marginBlockEnd: 16 }}
              >
                {readableError(startChatMutation.error, t)}
              </Alert>
            ) : null}
            <div>
              {projectsQuery.isPending ? (
                <DirectoryRowsSkeleton
                  rows={3}
                  label={t({ en: 'Loading projects', zh: '正在加载项目' })}
                />
              ) : projectsQuery.isError ? (
                <Alert
                  color="red"
                  icon={<AlertIcon size={18} />}
                  title={t({ en: 'Could not load projects', zh: '无法加载项目' })}
                >
                  <Stack gap="xs" align="flex-start">
                    <Text size="sm">{readableError(projectsQuery.error, t)}</Text>
                    <Button size="xs" variant="light" onClick={() => void projectsQuery.refetch()}>
                      {t({ en: 'Retry', zh: '重试' })}
                    </Button>
                  </Stack>
                </Alert>
              ) : projects.length === 0 ? (
                <div className={projectStyles.emptyArea}>
                  {mobile && mobileHeaderSlot && emptyDescription}
                  <SdkButton
                    color="primary"
                    pill
                    size="lg"
                    className={projectStyles.createButton}
                    onClick={openCreate}
                  >
                    <PlusIcon size={16} />
                    {t({ en: 'New project', zh: '新建项目' })}
                  </SdkButton>
                </div>
              ) : sortedVisibleProjects.length === 0 ? (
                <DirectoryEmpty
                  icon={<SearchIcon size={24} />}
                  title={t({ en: 'No matching projects', zh: '没有匹配的项目' })}
                  description={t({
                    en: 'Try a different search.',
                    zh: '请尝试其他关键词。',
                  })}
                  action={
                    <Group justify="center" gap="xs">
                      {query.trim().length <= 80 && (
                        <Button
                          onClick={() => {
                            openCreate();
                            setInitialName(query.trim());
                          }}
                        >
                          {t({ en: 'Create with this name', zh: '用此名称创建项目' })}
                        </Button>
                      )}
                      <Button variant="subtle" onClick={() => setQuery('')}>
                        {t({ en: 'Clear search', zh: '清除搜索' })}
                      </Button>
                    </Group>
                  }
                />
              ) : (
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
                        onEdit={openEdit}
                        onDelete={setDeleteTarget}
                        onStartChat={(project) => startChatMutation.mutate(project)}
                        startingChat={
                          startChatMutation.isPending && startChatMutation.variables?.id === project.id
                        }
                      />
                    ))}
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </Stack>

      <ProjectFormModal
        initialName={creatingFromSidebar || editing ? '' : initialName}
        opened={formOpen || creatingFromSidebar}
        project={creatingFromSidebar ? null : editing}
        t={t}
        onClose={closeForm}
      />

      <Modal
        opened={Boolean(deleteTarget)}
        onClose={() => {
          deleteMutation.reset();
          setDeleteTarget(null);
        }}
        title={t({ en: 'Delete this project?', zh: '删除此项目？' })}
        centered
      >
        <Stack gap="md">
          <Text size="sm">
            {deleteTarget
              ? t({
                  en: `Deleting “${deleteTarget.name}” permanently removes its chats, files, artifacts, and memories. This cannot be undone.`,
                  zh: `删除“${deleteTarget.name}”会永久移除它的对话、文件、产物和记忆。此操作无法撤销。`,
                })
              : null}
          </Text>
          {deleteMutation.isError ? (
            <Alert color="red" icon={<AlertIcon size={18} />}>
              {readableError(deleteMutation.error, t)}
            </Alert>
          ) : null}
          {deleteMutation.isPending ? (
            <Group gap="xs">
              <Spinner size="xs" />
              <Text size="sm" c="dimmed">
                {t({ en: 'Deleting project…', zh: '正在删除项目…' })}
              </Text>
            </Group>
          ) : null}
          <Group justify="flex-end" gap="sm">
            <Button
              variant="light"
              onClick={() => {
                deleteMutation.reset();
                setDeleteTarget(null);
              }}
            >
              {t({ en: 'Cancel', zh: '取消' })}
            </Button>
            <Button
              color="red"
              loading={deleteMutation.isPending}
              onClick={() => {
                if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
              }}
            >
              {t({ en: 'Delete project', zh: '删除项目' })}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </div>
  );
}
