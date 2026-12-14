// Same-origin proxy to the FastAPI backend. API_BASE_URL is read at request
// time, so one container image works in every environment.
import type { NextRequest } from "next/server";

import { AUTH_COOKIE, DEFAULT_WORKSPACE, sessionWorkspace } from "@/lib/auth";
import { LANG_COOKIE, LANG_HEADER, toLang } from "@/lib/i18n/core";

export const dynamic = "force-dynamic";

const API_BASE_URL = () => (process.env.API_BASE_URL ?? "http://localhost:8000").replace(/\/$/, "");
const FORWARD_HEADERS = ["content-type", "accept", "x-request-id"];

async function proxy(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const url = `${API_BASE_URL()}/api/${path.map(encodeURIComponent).join("/")}${req.nextUrl.search}`;
  const headers = new Headers();
  for (const h of FORWARD_HEADERS) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  // proxy.ts has already checked the session; tell the API whose workspace this is.
  headers.set("x-rippleops-workspace", sessionWorkspace(req.cookies.get(AUTH_COOKIE)?.value) ?? DEFAULT_WORKSPACE);
  // New AI text is written in the language the page is shown in.
  headers.set(LANG_HEADER, toLang(req.cookies.get(LANG_COOKIE)?.value));
  if (process.env.API_SHARED_KEY) headers.set("x-rippleops-key", process.env.API_SHARED_KEY);
  const hasBody = !["GET", "HEAD"].includes(req.method);
  try {
    const upstream = await fetch(url, {
      method: req.method,
      headers,
      body: hasBody ? await req.arrayBuffer() : undefined,
      cache: "no-store",
    });
    const out = new Headers();
    for (const h of ["content-type", "x-request-id"]) {
      const v = upstream.headers.get(h);
      if (v) out.set(h, v);
    }
    return new Response(upstream.body, { status: upstream.status, headers: out });
  } catch {
    return Response.json(
      {
        error: {
          code: "backend_unavailable",
          message: "The RippleOps analysis service is not reachable right now. Please try again in a moment.",
        },
      },
      { status: 503 },
    );
  }
}

export { proxy as GET, proxy as POST, proxy as PATCH, proxy as PUT, proxy as DELETE };
