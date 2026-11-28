// Simple password gate for the deployed demo. Set APP_PASSWORD on the web
// service to turn it on; without it (local development) every page is open.
import { createHash, timingSafeEqual } from "node:crypto";

export const AUTH_COOKIE = "rippleops_session";
export const AUTH_MAX_AGE = 60 * 60 * 24 * 14; // 14 days

export function appPassword(): string | undefined {
  return process.env.APP_PASSWORD || undefined;
}

/** The cookie value: a hash of the password, so the password itself is never stored in the browser. */
export function sessionToken(password: string): string {
  return createHash("sha256").update(`rippleops:${password}`).digest("hex");
}

function sameHash(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}

export function isValidSession(token: string | undefined): boolean {
  const password = appPassword();
  if (!password) return true;
  return !!token && sameHash(token, sessionToken(password));
}

export function isCorrectPassword(input: string): boolean {
  const password = appPassword();
  return !!password && sameHash(input, password);
}

/** Only same-site paths, so the login form cannot be used as an open redirect. */
export function safeNext(next: string | null | undefined): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}
