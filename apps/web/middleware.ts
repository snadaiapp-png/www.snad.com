import { NextRequest, NextResponse } from 'next/server';

const SESSION_COOKIE = 'sanad_session';

const PROTECTED_PREFIXES = [
  '/dashboard', '/products', '/categories', '/orders', '/customers',
  '/leads', '/opportunities', '/quotations', '/invoices', '/tickets',
  '/ai', '/marketplace', '/integrations', '/reports', '/audit',
  '/users', '/roles', '/settings', '/profile', '/notifications', '/admin',
];

// Edge guard: unauthenticated users never reach protected pages.
// Real authorization (role/permission/tenant) is enforced server-side in layouts and API routes.
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const hasSession = Boolean(req.cookies.get(SESSION_COOKIE)?.value);

  const isProtected = PROTECTED_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(p + '/')
  );

  if (isProtected && !hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = `?next=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(url);
  }

  // Stale-cookie breaker: an invalid session cookie would otherwise loop
  // /login -> /dashboard -> /login forever. Gate redirects land on ?stale=1.
  const stale = req.nextUrl.searchParams.get('stale') === '1';
  if ((pathname === '/login' || pathname === '/register') && hasSession && !stale) {
    const url = req.nextUrl.clone();
    url.pathname = '/dashboard';
    url.search = '';
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!api|_next/static|_next/image|favicon.ico|icon.svg|robots.txt).*)',
  ],
};
