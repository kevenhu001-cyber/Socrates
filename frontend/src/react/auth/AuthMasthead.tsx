import type { ReactNode } from 'react';

/** Account navigation sits outside the task, not between its title and first field. */
export function AuthMasthead({ children }: { children?: ReactNode }) {
  return (
    <header className="auth-masthead">
      <div className="auth-brand">
        <img src="/logo.png" width={28} height={28} alt="" />
        <span>Socrates</span>
      </div>
      {children}
    </header>
  );
}
