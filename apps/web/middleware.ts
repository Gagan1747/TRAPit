import { NextResponse, type NextRequest } from "next/server";

// Exposes the requested path to server components so sign-in redirects can return users to the exact link they opened.
export function middleware(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-trapit-path", `${request.nextUrl.pathname}${request.nextUrl.search}`);

  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: ["/user/:path*", "/admin/:path*", "/test-results/:path*"],
};
