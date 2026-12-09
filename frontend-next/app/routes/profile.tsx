import { Navigate } from 'react-router';

/* Legacy `/profile` bookmarks (the old SPA's account page) land on the
   account section, which owns the same fields in this tree. */
export default function ProfileRedirect() {
  return <Navigate to="/settings/account" replace />;
}
