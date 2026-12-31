import type { ReactNode } from 'react';

// ORDER 17-R2 §5 (a11y): the auth surface previously had no <main> landmark —
// a WCAG 2.2 landmark failure on /login and /register (page-sweep evidence).
// The auth layout now provides the main landmark around the shared shell.
export default function AuthLayout({ children }: { children: ReactNode }) {
  return <main id="main-content">{children}</main>;
}
