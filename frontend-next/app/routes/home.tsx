import { Navigate, useLocation, useSearchParams } from 'react-router';
import ChatPage from '../features/chat/ChatPage';

export default function ChatWorkspace() {
  const { pathname } = useLocation();
  const [query] = useSearchParams();
  if (pathname !== '/') return <ChatPage />;
  const share = query.get('share');
  const session = query.get('chat');
  const exam = query.get('exam');
  if (
    query.has('oauth_error') ||
    query.has('token') ||
    query.has('reset_token') ||
    query.has('error') ||
    query.get('native_login') === '1'
  ) {
    return <Navigate to={`/sign-in?${query}`} replace />;
  }
  if (share) return <Navigate to={`/a/${encodeURIComponent(share)}`} replace />;
  if (exam) return <Navigate to={`/exam/${encodeURIComponent(exam)}`} replace />;
  if (session) return <Navigate to={`/chat/${encodeURIComponent(session)}`} replace />;
  return <ChatPage />;
}
