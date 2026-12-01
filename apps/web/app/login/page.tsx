import type { Metadata } from "next";

import { Logo } from "@/components/logo";
import { Button, Card, Field, inputClass } from "@/components/ui";
import { safeNext } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in · RippleOps" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;
  return (
    <main className="grid min-h-screen place-items-center px-4">
      <Card className="w-full max-w-sm p-7">
        <div className="mb-6 flex items-center gap-2.5">
          <Logo className="size-9" />
          <div>
            <p className="text-[17px] font-semibold tracking-tight">RippleOps</p>
            <p className="text-sm text-muted">Change Impact Intelligence</p>
          </div>
        </div>
        <form action="/auth/login" method="post" className="space-y-4">
          <input type="hidden" name="next" value={safeNext(next)} />
          <Field label="Password" htmlFor="password">
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              autoFocus
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "login-error" : undefined}
              className={inputClass}
            />
          </Field>
          {error && (
            <p id="login-error" role="alert" className="text-sm text-critical">
              That password is not correct. Try again.
            </p>
          )}
          <Button type="submit" className="w-full">
            Sign in
          </Button>
        </form>
        <p className="mt-5 rounded-lg bg-surface-muted px-3 py-2.5 text-sm text-muted">
          <span className="font-medium text-text">Judges:</span> sign in with password{" "}
          <span className="num font-semibold text-text">0000</span>. It opens a separate judge workspace with the demo data.
        </p>
      </Card>
    </main>
  );
}
