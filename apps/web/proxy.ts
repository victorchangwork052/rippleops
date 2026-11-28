import { NextResponse, type NextRequest } from "next/server";

import { AUTH_COOKIE, appPassword, isValidSession } from "@/lib/auth";

export function proxy(request: NextRequest) {
  if (!appPassword() || isValidSession(request.cookies.get(AUTH_COOKIE)?.value)) {
    return NextResponse.next();
  }
  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in to use RippleOps." } },
      { status: 401 },
    );
  }
  const login = new URL("/login", request.url);
  if (pathname !== "/") login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  // Everything except the sign-in page and route, Next.js assets and the tab icon.
  matcher: ["/((?!login|auth/|_next/static|_next/image|icon\\.svg).*)"],
};
