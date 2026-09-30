import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic check only: send visitors without a session cookie to sign-in.
 * The real check (valid session, membership, role) happens on the server in
 * every page and API route.
 */
const ADMIN_PUBLIC = ["/admin/signin", "/admin/create", "/admin/verify", "/admin/forgot", "/admin/reset"];

export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  // Admin onboarding pages must stay reachable before signing in.
  if (ADMIN_PUBLIC.some((p) => path === p || path.startsWith(`${p}/`))) return NextResponse.next();
  if (request.cookies.has("ea_session")) return NextResponse.next();
  const url = new URL(path.startsWith("/admin") ? "/admin/signin" : "/signin", request.url);
  url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/dashboard/:path*", "/projects/:path*", "/sales/:path*", "/settings/:path*", "/team/:path*", "/billing/:path*", "/admin", "/admin/:path*"],
};
