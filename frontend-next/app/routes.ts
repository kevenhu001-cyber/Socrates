import { index, layout, route, type RouteConfig } from '@react-router/dev/routes';

export default [
  route('sign-in', 'features/auth/AuthPage.tsx', { id: 'sign-in' }),
  route('auth/android/callback', 'features/auth/AuthPage.tsx', { id: 'android-callback' }),
  route('admin', 'features/admin/AdminPage.tsx'),
  route('a/:token', 'routes/shared.tsx'),
  layout('routes/workspace.tsx', [
    layout('routes/home.tsx', [
      index('routes/chat-entry.tsx', { id: 'chat-start' }),
      route('chat/:chatId', 'routes/chat-entry.tsx', { id: 'chat-thread' }),
    ]),
    route('library', 'features/library/LibraryPage.tsx'),
    route('library/studio/:documentId', 'features/library/studio/StudioPage.tsx'),
    route('learning/:section?', 'features/learning/LearningPage.tsx'),
    route('projects/:projectId?', 'features/projects/ProjectsPage.tsx'),
    route('plugins', 'features/plugins/PluginsPage.tsx'),
    route('more', 'features/more/MorePage.tsx'),
    route('exam/:examId?', 'features/exam/ExamPage.tsx'),
    route('scheduled/:section?', 'features/tasks/TasksPage.tsx'),
    route('settings/:section?', 'features/settings/SettingsPage.tsx'),
    route('profile', 'routes/profile.tsx'),
    route('*', 'routes/not-found.tsx'),
  ]),
] satisfies RouteConfig;
