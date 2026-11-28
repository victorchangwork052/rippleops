import { NextResponse, type NextRequest } from "next/server";

import { AUTH_COOKIE, AUTH_MAX_AGE, appPassword, isCorrectPassword, safeNext, sessionToken } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const password = String(form.get("password") ?? "");
  const next = safeNext(String(form.get("next") ?? ""));
  const secret = appPassword();

  if (!secret || !isCorrectPassword(password)) {
    const back = new URL("/login", request.url);
    back.searchParams.set("error", "1");
    if (next !== "/") back.searchParams.set("next", next);
    return NextResponse.redirect(back, 303);
  }

  const res = NextResponse.redirect(new URL(next, request.url), 303);
  res.cookies.set(AUTH_COOKIE, sessionToken(secret), {
    httpOnly: true,
    // Cloud Run terminates TLS in front of the container, so trust the forwarded scheme.
    secure: request.headers.get("x-forwarded-proto") === "https" || request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/",
    maxAge: AUTH_MAX_AGE,
  });
  return res;
}
