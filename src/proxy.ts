import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const PROTECTED = [/^\/workspaces/, /^\/platform/, /^\/i\//, /^\/s\//, /^\/me/, /^\/account/];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
  const response = NextResponse.next();
  response.headers.set("x-request-id", requestId);

  const needsAuth = PROTECTED.some((pattern) => pattern.test(pathname));
  const sessionCookie =
    request.cookies.get("authjs.session-token") ?? request.cookies.get("__Secure-authjs.session-token");
  if (needsAuth && !sessionCookie) {
    const signIn = new URL("/sign-in", request.url);
    signIn.searchParams.set("returnTo", pathname + request.nextUrl.search);
    return NextResponse.redirect(signIn);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
