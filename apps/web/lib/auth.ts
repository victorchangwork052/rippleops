// Password sign-in for the deployed demo. Each password opens its own workspace
// on the API, so judges cannot clear the team's prepared runs:
//   APP_PASSWORD   -> "team"
//   JUDGE_PASSWORD -> "judge"
// With neither set (local development) every page is open and uses "team".
import { createHash, timingSafeEqual } from "node:crypto";

export const AUTH_COOKIE = "rippleops_session";
export const AUTH_MAX_AGE = 60 * 60 * 24 * 14; // 14 days
export const DEFAULT_WORKSPACE = "team";

const WORKSPACE_PASSWORDS = [
  { workspace: "team", env: "APP_PASSWORD" },
  { workspace: "judge", env: "JUDGE_PASSWORD" },
] as const;

function configured(): { workspace: string; password: string }[] {
  return WORKSPACE_PASSWORDS.flatMap(({ workspace, env }) => {
    const password = process.env[env];
    return password ? [{ workspace, password }] : [];
  });
}

export function authEnabled(): boolean {
  return configured().length > 0;
}

function sameText(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}

/** Cookie value "<workspace>.<hash>": the hash covers the password, which never reaches the browser. */
function sessionToken(workspace: string, password: string): string {
  return `${workspace}.${createHash("sha256").update(`rippleops:${workspace}:${password}`).digest("hex")}`;
}

/** The workspace a session cookie opens, or null when it is missing or no longer valid. */
export function sessionWorkspace(token: string | undefined): string | null {
  if (!authEnabled()) return DEFAULT_WORKSPACE;
  if (!token) return null;
  const match = configured().find(({ workspace, password }) => sameText(token, sessionToken(workspace, password)));
  return match?.workspace ?? null;
}

/** A new session for a typed password, or null when it matches no workspace. */
export function signIn(input: string): { workspace: string; token: string } | null {
  const match = configured().find(({ password }) => sameText(input, password));
  return match ? { workspace: match.workspace, token: sessionToken(match.workspace, match.password) } : null;
}

/** Only same-site paths, so the login form cannot be used as an open redirect. */
export function safeNext(next: string | null | undefined): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}
