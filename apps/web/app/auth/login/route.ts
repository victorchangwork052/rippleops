import { NextResponse, type NextRequest } from "next/server";

import { AUTH_COOKIE, AUTH_MAX_AGE, safeNext, signIn } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** A relative redirect: behind Cloud Run, request.url carries the container's internal host (0.0.0.0:8080). */
function seeOther(location: string): NextResponse {
  return new NextResponse(null, { status: 303, headers: { Location: location } });
}

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const session = signIn(String(form.get("password") ?? ""));
  const next = safeNext(String(form.get("next") ?? ""));

  if (!session) {
    const query = new URLSearchParams({ error: "1" });
    if (next !== "/") query.set("next", next);
    return seeOther(`/login?${query}`);
  }

  const res = seeOther(next);
  res.cookies.set(AUTH_COOKIE, session.token, {
    httpOnly: true,
    // Cloud Run terminates TLS in front of the container, so trust the forwarded scheme.
    secure: request.headers.get("x-forwarded-proto") === "https" || request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/",
    maxAge: AUTH_MAX_AGE,
  });
  return res;
}
