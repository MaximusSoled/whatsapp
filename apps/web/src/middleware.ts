import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const PROTECTED_PREFIXES = [
  '/dashboard',
  '/campaigns',
  '/broadcasts',
  '/funnels',
  '/instances',
  '/leads',
  '/tags',
  '/tasks',
  '/integrations',
];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (isProtected) {
    const token = request.cookies.get('wa_token')?.value;
    if (!token) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('next', pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/dashboard/:path*',
    '/campaigns/:path*',
    '/broadcasts/:path*',
    '/funnels/:path*',
    '/instances/:path*',
    '/leads/:path*',
    '/tags/:path*',
    '/tasks/:path*',
    '/integrations/:path*',
  ],
};
