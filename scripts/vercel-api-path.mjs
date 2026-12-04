// Vercel may expose either the original URL or the rewritten function URL.
// Rebuild the original /api path without accepting an arbitrary URL or host.
export function cloudApiPath(rawUrl) {
  if (
    typeof rawUrl !== 'string' ||
    !rawUrl.startsWith('/') ||
    rawUrl.startsWith('//') ||
    /[\\\x00-\x1f]/.test(rawUrl)
  )
    return null;
  const url = new URL(rawUrl, 'http://localhost');
  if (url.pathname === '/api/handler') {
    const path = url.searchParams.get('__socrates_path');
    if (
      !path ||
      !/^[a-zA-Z0-9_./~-]+$/.test(path) ||
      path.split('/').some((s) => s === '..' || s === '.')
    )
      return null;
    url.pathname = '/api/' + path;
  }
  if (!url.pathname.startsWith('/api/') || url.pathname === '/api/handler') return null;
  url.searchParams.delete('__socrates_path');
  return url.pathname + url.search;
}

// Reject paths that need a persistent process or local filesystem before they
// can mutate state. Do not silently write persistent file records for /tmp.
export function cloudUnsupportedPath(rawUrl, method = 'GET') {
  const pathname = new URL(rawUrl, 'http://localhost').pathname
    .toLowerCase()
    .replace(/^\/api\/v2\//, '/api/')
    .replace(/\/+$/, '');
  if (
    /^\/api\/auth\//.test(pathname) &&
    ![
      '/api/auth/me',
      '/api/auth/csrf-token',
      '/api/auth/clerk/session',
      '/api/auth/logout',
    ].includes(pathname)
  ) {
    return 'Use Clerk for authentication in the cloud deployment.';
  }
  if (pathname.startsWith('/api/users/me/migrate'))
    return 'This feature requires the standalone server runtime.';
  if (
    /^\/api\/(executions|scheduled-tasks|research-jobs|agent|agents|import|migrate)(\/|$)/.test(
      pathname,
    )
  ) {
    return 'This feature requires the standalone server runtime.';
  }
  if (/^\/api\/files(\/|$)/.test(pathname) && !(method === 'GET' && pathname === '/api/files')) {
    return 'Cloud file storage is not enabled yet.';
  }
  return null;
}
