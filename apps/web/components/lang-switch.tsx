"use client";

import { Languages } from "lucide-react";
import { useRouter } from "next/navigation";

import { useLang } from "@/lib/i18n";
import { LANG_COOKIE, type Lang } from "@/lib/i18n/core";
import { cn } from "@/lib/utils";

const OPTIONS: { lang: Lang; label: string }[] = [
  { lang: "en", label: "English" },
  { lang: "zh", label: "繁體中文" },
];

const rememberLang = (lang: Lang) => {
  document.cookie = `${LANG_COOKIE}=${lang}; path=/; max-age=31536000; samesite=lax`;
};

/** Interface language, remembered for a year. Pages re-render in place; nothing is re-run. */
export function LangSwitch({ className }: { className?: string }) {
  const router = useRouter();
  const current = useLang();

  function choose(lang: Lang) {
    rememberLang(lang);
    router.refresh();
  }

  return (
    <div role="group" aria-label="Language / 語言" className={cn("flex items-center gap-1.5", className)}>
      <Languages className="size-4 shrink-0 text-subtle" aria-hidden />
      <div className="flex flex-1 rounded-lg bg-surface-muted p-0.5">
        {OPTIONS.map((o) => (
          <button key={o.lang} type="button" lang={o.lang === "zh" ? "zh-Hant" : "en"} aria-pressed={current === o.lang}
            onClick={() => choose(o.lang)}
            className={cn("flex-1 cursor-pointer whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium transition-colors",
              current === o.lang ? "bg-surface text-text shadow-sm" : "text-muted hover:text-text")}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
