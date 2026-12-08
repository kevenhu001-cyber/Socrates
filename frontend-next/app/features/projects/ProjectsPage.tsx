import { useMemo, useState, type ReactNode } from 'react';
import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Box,
  Button,
  Container,
  Group,
  Loader,
  Menu,
  Modal,
  Paper,
  Skeleton,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
  Title,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useLanguage } from '../../lib/language';
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { createProjectChat, deleteProject, fetchProjects, fetchRecentSessions } from './api';
import { ProjectFormModal } from './ProjectFormModal';
import type { Project, SessionSummary, Translate } from './types';

const PROJECTS_QUERY_KEY = ['projects'] as const;
const RECENT_SESSIONS_QUERY_KEY = ['sessions', 'recent'] as const;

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

function safeColor(color: string | null | undefined): string | null {
  return color && /^#[0-9a-f]{3,8}$/i.test(color) ? color : null;
}

function memoryLabel(project: Project, t: Translate): string {
  return project.memoryMode === 'project-only'
    ? t({ en: 'Project-only memory', zh: '仅项目记忆' })
    : t({ en: 'Personal and project memory', zh: '个人与项目记忆' });
}

function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <Stack align="center" gap="sm" py="xl">
      <ThemeIcon size={52} radius="xl" variant="light">
        {icon}
      </ThemeIcon>
      <Text fw={600} ta="center">
        {title}
      </Text>
      <Text size="sm" c="dimmed" ta="center" maw={420}>
        {description}
      </Text>
      {action}
    </Stack>
  );
}

function ProjectCard({
  project,
  t,
  onEdit,
  onDelete,
}: {
  project: Project;
  t: Translate;
  onEdit: (project: Project) => void;
  onDelete: (project: Project) => void;
}) {
  const navigate = useNavigate();
  const color = safeColor(project.color);
  return (
    <Paper withBorder radius="md" p="md">
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <Group align="flex-start" wrap="nowrap" gap="sm" style={{ minWidth: 0 }}>
          <ThemeIcon size={40} radius="md" variant="light" color="gray">
            <Box
              w={12}
              h={12}
              bg={color ?? 'var(--mantine-color-gray-5)'}
              style={{ borderRadius: '50%' }}
            />
          </ThemeIcon>
          <Stack gap={4} style={{ minWidth: 0 }}>
            <Anchor
              href={`/projects/${encodeURIComponent(project.id)}`}
              onClick={(event) => {
                event.preventDefault();
                navigate(`/projects/${encodeURIComponent(project.id)}`);
              }}
              underline="hover"
              fw={600}
              style={{ color: 'inherit' }}
            >
              {project.name}
            </Anchor>
            <Text size="sm" c="dimmed" lineClamp={2}>
              {project.description ||
                t({
                  en: 'A focused place for related chats and instructions.',
                  zh: '集中存放相关对话和指令的地方。',
                })}
            </Text>
            <Group gap="xs" mt={2}>
              <Badge size="sm" variant="light" color="gray">
                {memoryLabel(project, t)}
              </Badge>
              <Text size="xs" c="dimmed">
                <Group gap={4} wrap="nowrap" component="span">
                  <CalendarDays size={12} />
                  {formatDate(project.createdAt, t)}
                </Group>
              </Text>
            </Group>
          </Stack>
        </Group>
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={`${project.name}: ${t({ en: 'Project actions', zh: '项目操作' })}`}
            >
              <MoreHorizontal size={18} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<Pencil size={16} />} onClick={() => onEdit(project)}>
              {t({ en: 'Edit project', zh: '编辑项目' })}
            </Menu.Item>
            <Menu.Item
              leftSection={<Trash2 size={16} />}
              color="red"
              onClick={() => onDelete(project)}
            >
              {t({ en: 'Delete project', zh: '删除项目' })}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </Group>
    </Paper>
  );
}

function SessionRow({
  session,
  t,
  onOpen,
}: {
  session: SessionSummary;
  t: Translate;
  onOpen: (id: string) => void;
}) {
  const title =
    session.title?.trim() || session.topic?.trim() || t({ en: 'Untitled chat', zh: '未命名对话' });
  return (
    <Paper withBorder radius="md" p="sm">
      <Anchor
        href={`/chat/${encodeURIComponent(session.id)}`}
        onClick={(event) => {
          event.preventDefault();
          onOpen(session.id);
        }}
        underline="never"
        style={{ color: 'inherit', display: 'block' }}
      >
        <Group wrap="nowrap" align="flex-start" gap="sm">
          <ThemeIcon size={34} radius="md" variant="light" color="gray">
            <MessageSquare size={16} />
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
  onBack,
}: {
  project: Project;
  t: Translate;
  onEdit: () => void;
  onDelete: () => void;
  onBack: () => void;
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
      navigate(`/chat/${encodeURIComponent(session.id)}`);
    },
  });

  const sessions = useMemo(
    () => (sessionsQuery.data?.sessions ?? []).filter((entry) => entry.projectId === project.id),
    [sessionsQuery.data, project.id],
  );

  return (
    <Stack gap="lg">
      <Anchor
        href="/projects"
        onClick={(event) => {
          event.preventDefault();
          onBack();
        }}
        underline="never"
        size="sm"
      >
        <Group gap={4} component="span">
          <ArrowLeft size={16} />
          {t({ en: 'All projects', zh: '所有项目' })}
        </Group>
      </Anchor>

      <Group justify="space-between" align="flex-start" wrap="wrap" gap="md">
        <Group align="flex-start" wrap="nowrap" gap="sm">
          <ThemeIcon size={52} radius="lg" variant="light" color="gray">
            <Box
              w={16}
              h={16}
              bg={safeColor(project.color) ?? 'var(--mantine-color-gray-5)'}
              style={{ borderRadius: '50%' }}
            />
          </ThemeIcon>
          <Stack gap={4}>
            <Title order={2}>{project.name}</Title>
            <Text c="dimmed">
              {project.description || t({ en: 'No description yet.', zh: '尚未添加描述。' })}
            </Text>
            <Group gap="xs">
              <Badge variant="light" color="gray">
                {memoryLabel(project, t)}
              </Badge>
              <Text size="xs" c="dimmed">
                {t({ en: 'Created', zh: '创建于' })} {formatDate(project.createdAt, t)}
              </Text>
            </Group>
          </Stack>
        </Group>
        <Group gap="sm" wrap="wrap">
          <Button
            leftSection={<MessageSquare size={16} />}
            loading={createChat.isPending}
            onClick={() => createChat.mutate(project.id)}
          >
            {t({ en: 'New chat in project', zh: '在项目中新建对话' })}
          </Button>
          <Button variant="default" leftSection={<Pencil size={16} />} onClick={onEdit}>
            {t({ en: 'Edit', zh: '编辑' })}
          </Button>
          <Button variant="light" color="red" leftSection={<Trash2 size={16} />} onClick={onDelete}>
            {t({ en: 'Delete', zh: '删除' })}
          </Button>
        </Group>
      </Group>

      {createChat.isError ? (
        <Alert color="red" icon={<AlertCircle size={18} />}>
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
          <Title order={4}>{t({ en: 'Chats in this project', zh: '此项目中的对话' })}</Title>
          {sessionsQuery.isSuccess ? (
            <Badge variant="light" color="gray">
              {sessions.length}
            </Badge>
          ) : null}
        </Group>
        {sessionsQuery.isPending ? (
          <Stack gap="sm">
            <Skeleton height={64} radius="md" />
            <Skeleton height={64} radius="md" />
            <Skeleton height={64} radius="md" />
          </Stack>
        ) : sessionsQuery.isError ? (
          <Alert
            color="red"
            icon={<AlertCircle size={18} />}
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
          <EmptyState
            icon={<MessageSquare size={24} />}
            title={t({ en: 'No chats yet', zh: '还没有对话' })}
            description={t({
              en: 'Start a conversation and it will stay grouped with this project.',
              zh: '开始一段对话，它会归入此项目。',
            })}
            action={
              <Button
                variant="default"
                leftSection={<Plus size={16} />}
                loading={createChat.isPending}
                onClick={() => createChat.mutate(project.id)}
              >
                {t({ en: 'Start a chat', zh: '开始对话' })}
              </Button>
            }
          />
        ) : (
          <Stack gap="sm">
            {sessions.map((session) => (
              <SessionRow
                key={session.id}
                session={session}
                t={t}
                onOpen={(id) => navigate(`/chat/${encodeURIComponent(id)}`)}
              />
            ))}
          </Stack>
        )}
        {sessionsQuery.isSuccess && sessionsQuery.data?.nextCursor ? (
          <Text size="xs" c="dimmed">
            {t({
              en: 'Showing the 200 most recent chats. Older chats remain available from the sidebar.',
              zh: '仅显示最近 200 个对话，更早的对话仍可在侧栏中找到。',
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
  const rawProjectId = projectIdProp ?? params.projectId ?? searchParams.get('projectId') ?? null;
  const projectId = rawProjectId ? rawProjectId : null;

  const [query, setQuery] = useState('');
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

  const selectedProject = projectId
    ? (projects.find((project) => project.id === projectId) ?? null)
    : null;

  function openCreate() {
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
  }

  return (
    <Container size="lg" py="xl">
      <Stack gap="lg">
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
              icon={<AlertCircle size={18} />}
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
              onBack={() => navigate('/projects')}
            />
          ) : (
            <EmptyState
              icon={<AlertCircle size={24} />}
              title={t({ en: 'Project not found', zh: '未找到项目' })}
              description={t({
                en: 'It may have been deleted. Open the project directory to pick another one.',
                zh: '它可能已被删除。请返回项目目录选择其他项目。',
              })}
              action={
                <Button
                  variant="default"
                  leftSection={<ArrowLeft size={16} />}
                  onClick={() => navigate('/projects')}
                >
                  {t({ en: 'Back to projects', zh: '返回项目' })}
                </Button>
              }
            />
          )
        ) : (
          <>
            <Group justify="space-between" align="flex-start" wrap="wrap" gap="md">
              <Stack gap={4}>
                <Title order={2}>{t({ en: 'Projects', zh: '项目' })}</Title>
                <Text c="dimmed" size="sm">
                  {t({
                    en: 'Keep related chats, files, and instructions together.',
                    zh: '把相关的对话、文件和指令放在一起。',
                  })}
                </Text>
              </Stack>
              <Button leftSection={<Plus size={16} />} onClick={openCreate}>
                {t({ en: 'Create project', zh: '创建项目' })}
              </Button>
            </Group>

            <TextInput
              placeholder={t({ en: 'Search projects', zh: '搜索项目' })}
              aria-label={t({ en: 'Search projects', zh: '搜索项目' })}
              leftSection={<Search size={16} />}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />

            {projectsQuery.isPending ? (
              <Stack gap="sm">
                <Skeleton height={104} radius="md" />
                <Skeleton height={104} radius="md" />
                <Skeleton height={104} radius="md" />
              </Stack>
            ) : projectsQuery.isError ? (
              <Alert
                color="red"
                icon={<AlertCircle size={18} />}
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
              <EmptyState
                icon={<Plus size={24} />}
                title={t({ en: 'No projects yet', zh: '还没有项目' })}
                description={t({
                  en: 'Create a project to group related chats and keep instructions in one place.',
                  zh: '创建项目，把相关对话分组，并将指令集中保存。',
                })}
                action={
                  <Button leftSection={<Plus size={16} />} onClick={openCreate}>
                    {t({ en: 'Create project', zh: '创建项目' })}
                  </Button>
                }
              />
            ) : visibleProjects.length === 0 ? (
              <EmptyState
                icon={<Search size={24} />}
                title={t({ en: 'No matching projects', zh: '没有匹配的项目' })}
                description={t({
                  en: 'Try a different search.',
                  zh: '请尝试其他关键词。',
                })}
                action={
                  <Button variant="default" onClick={() => setQuery('')}>
                    {t({ en: 'Clear search', zh: '清除搜索' })}
                  </Button>
                }
              />
            ) : (
              <Stack gap="sm">
                {visibleProjects.map((project) => (
                  <ProjectCard
                    key={project.id}
                    project={project}
                    t={t}
                    onEdit={openEdit}
                    onDelete={setDeleteTarget}
                  />
                ))}
              </Stack>
            )}
          </>
        )}
      </Stack>

      <ProjectFormModal opened={formOpen} project={editing} t={t} onClose={closeForm} />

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
            <Alert color="red" icon={<AlertCircle size={18} />}>
              {readableError(deleteMutation.error, t)}
            </Alert>
          ) : null}
          {deleteMutation.isPending ? (
            <Group gap="xs">
              <Loader size="xs" />
              <Text size="sm" c="dimmed">
                {t({ en: 'Deleting project…', zh: '正在删除项目…' })}
              </Text>
            </Group>
          ) : null}
          <Group justify="flex-end" gap="sm">
            <Button
              variant="default"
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
    </Container>
  );
}
