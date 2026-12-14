"use client";

import {
  Bot,
  Database,
  Factory,
  LayoutDashboard,
  ListChecks,
  Network,
  Plug,
  Radio,
  RotateCcw,
  Scale,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { LangSwitch } from "@/components/lang-switch";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui";
import { Assistant } from "@/features/assistant/assistant";
import { useT } from "@/lib/i18n";
import { api, errorMessage } from "@/lib/api";
import { useCurrentEvent } from "@/lib/current-event";
import { cn } from "@/lib/utils";

const NAV: { href: string; label: string; icon: LucideIcon; eventScoped?: boolean }[] = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/events", label: "Events", icon: Radio },
  { href: "/analysis", label: "Impact Analysis", icon: Network, eventScoped: true },
  { href: "/sourcing", label: "Sourcing", icon: Scale, eventScoped: true },
  { href: "/planning", label: "Production Plan", icon: Factory, eventScoped: true },
  { href: "/scenarios", label: "Scenarios", icon: SlidersHorizontal, eventScoped: true },
  { href: "/actions", label: "Actions", icon: ListChecks, eventScoped: true },
  { href: "/agents", label: "Agent Activity", icon: Bot, eventScoped: true },
  { href: "/data", label: "Data", icon: Database },
  { href: "/integrations", label: "Integrations", icon: Plug },
];

export function AppShell({ children }: { children: ReactNode }) {
  const tr = useT();
  const pathname = usePathname();
  const router = useRouter();
  const { eventId, setEventId } = useCurrentEvent();
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  async function resetDemo() {
    setResetting(true);
    setResetError(null);
    try {
      await api.resetDemo();
      setEventId(null);
      // Event-scoped pages would refetch a deleted event, so leave them for the Overview;
      // if already there, tell it to reload.
      if (pathname === "/") window.dispatchEvent(new Event("rippleops:reset"));
      else router.push("/");
    } catch (err) {
      setResetError(errorMessage(err));
    } finally {
      setResetting(false);
    }
  }

  // The sign-in page stands alone, without navigation or the assistant.
  if (pathname === "/login") return <>{children}</>;

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-border bg-surface md:flex">
        <Link href="/" className="flex items-center gap-2.5 px-5 py-5">
          <Logo className="size-8" />
          <span className="text-[17px] font-semibold tracking-tight">{tr("RippleOps")}</span>
        </Link>
        <nav aria-label={tr("Primary")} className="flex-1 space-y-0.5 px-3">
          {NAV.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            const href = item.eventScoped && eventId ? `${item.href}?event=${encodeURIComponent(eventId)}` : item.href;
            return (
              <Link
                key={item.href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active ? "bg-primary-soft text-primary" : "text-muted hover:bg-surface-muted hover:text-text",
                )}
              >
                <item.icon className="size-5" aria-hidden />
                {tr(item.label)}
              </Link>
            );
          })}
        </nav>
        <div className="space-y-2 border-t border-border p-3">
          <LangSwitch className="px-1" />
          {resetError && <p className="px-1 text-xs text-critical">{tr(resetError)}</p>}
          <Button variant="ghost" size="sm" className="w-full justify-start" onClick={resetDemo} disabled={resetting}>
            <RotateCcw aria-hidden className={cn(resetting && "animate-spin")} />
            {resetting ? tr("Resetting…") : tr("Reset Demo")}
          </Button>
          <p className="px-1 text-[11px] leading-snug text-subtle">{tr("Fictional demo data. All figures are calculated, not generated.")}</p>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact navigation for tablet widths */}
        <header className="flex items-center gap-2 overflow-x-auto border-b border-border bg-surface px-4 py-2 md:hidden">
          <span className="mr-2 flex items-center gap-2 font-semibold">
            <Logo className="size-5" />{" "}{tr("RippleOps")}
          </span>
          <LangSwitch className="shrink-0" />
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.eventScoped && eventId ? `${item.href}?event=${eventId}` : item.href}
              className="shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-sm text-muted hover:bg-surface-muted"
            >
              {tr(item.label)}
            </Link>
          ))}
        </header>
        <main className="mx-auto w-full max-w-[1480px] flex-1 px-6 py-7 lg:px-8">{children}</main>
      </div>
      {pathname !== "/" && !pathname.startsWith("/events/new") && <Assistant />}
    </div>
  );
}
