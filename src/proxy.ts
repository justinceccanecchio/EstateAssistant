import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic check only: send visitors without a session cookie to sign-in.
 * The real check (valid session, membership, role) happens on the server in
 * every page and API route.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has("ea_session")) return NextResponse.next();
  const url = new URL("/signin", request.url);
  url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/dashboard/:path*", "/projects/:path*", "/sales/:path*", "/settings/:path*", "/team/:path*", "/billing/:path*", "/admin/:path*"],
};
