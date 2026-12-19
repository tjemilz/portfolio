import { NextResponse } from 'next/server';

/**
 * Next.js proxy (formerly middleware): UX-only redirect for /admin.
 * Real authorization is enforced by the Django API.
 */
export function proxy(request) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith('/admin')) {
    // The refresh cookie is scoped to /api/auth/, so rely on the non-sensitive session hint
    const hasSession = request.cookies.has('access_token') || request.cookies.has('session_hint');

    if (!hasSession) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('redirect', pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*'],
};
