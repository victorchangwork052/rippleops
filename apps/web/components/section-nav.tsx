"use client";

import { useEffect, useState } from "react";

import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface NavSection {
  id: string;
  label: string;
}

/** Offset that keeps a section heading clear of the sticky bar; pair with `SECTION_ANCHOR` on each section. */
export const SECTION_ANCHOR = "scroll-mt-16";

/**
 * Sticky chips that jump to sections of a long page. Each section has an id, so a URL
 * such as /planning?event=EVT-2001#last-time-buy opens straight at it, also when the
 * section only renders after data has loaded.
 */
export function SectionNav({ sections, label }: { sections: NavSection[]; label?: string }) {
  const tr = useT();
  const [active, setActive] = useState<string | null>(null);
  const ids = sections.map((s) => s.id).join(",");

  // Highlight the section nearest the top of the viewport.
  useEffect(() => {
    const els = ids.split(",").map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    if (!els.length) return;
    const onScroll = () => {
      let current: string | null = null;
      for (const el of els) if (el.getBoundingClientRect().top <= 96) current = el.id;
      setActive(current ?? els[0].id);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [ids]);

  // Content loads after the first paint, so the browser's own jump to #hash misses it.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id || !ids.split(",").includes(id)) return;
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ block: "start" });
  }, [ids]);

  function go(e: React.MouseEvent<HTMLAnchorElement>, id: string) {
    const el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${id}`);
    setActive(id);
  }

  return (
    <nav aria-label={label ?? tr("On this page")}
      className="sticky top-0 z-20 -mx-1 flex gap-1.5 overflow-x-auto border-b border-border bg-bg/95 px-1 py-2 backdrop-blur supports-[backdrop-filter]:bg-bg/80">
      {sections.map((s) => (
        <a key={s.id} href={`#${s.id}`} onClick={(e) => go(e, s.id)} aria-current={active === s.id ? "true" : undefined}
          className={cn("inline-flex h-9 shrink-0 items-center rounded-full border px-3.5 text-[13px] font-medium transition-colors",
            active === s.id
              ? "border-primary/30 bg-primary-soft text-primary"
              : "border-border bg-surface text-muted hover:bg-surface-muted hover:text-text")}>
          {tr(s.label)}
        </a>
      ))}
    </nav>
  );
}
