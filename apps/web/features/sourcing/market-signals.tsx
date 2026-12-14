"use client";

import { ExternalLink, Globe } from "lucide-react";

import { OriginalTag } from "@/components/grounded-text";
import { Badge, Card, CardHeader } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { serviceName } from "@/lib/format";
import type { MarketSignals } from "@/lib/types";

/** Google Search suggestion chip, rendered as returned by the API (required with grounded results). */
function SearchSuggestions({ html }: { html: string }) {
  const tr = useT();
  return (
    <iframe
      title={tr("Google Search suggestions")}
      srcDoc={`<base target="_blank">${html}`}
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      className="h-16 w-full rounded-lg border-0"
    />
  );
}

export function MarketSignalsCard({ market }: { market: MarketSignals }) {
  const tr = useT();
  const live = market.status === "LIVE";
  return (
    <Card>
      <CardHeader icon={Globe} title={tr("Market signals")}
        description={tr("Real-world context from web search: {0}", market.topics.join(" · "))}
        action={live
          ? <Badge tone="primary" title={tr("Each finding is a sentence the web search cites")}>{tr("Web source")}</Badge>
          : <Badge tone="neutral" title={market.captured_at ? tr("Captured {0}", market.captured_at) : undefined}>{tr("Cached")}</Badge>} />
      <ul className="divide-y divide-border">
        {market.findings.map((f) => (
          <li key={f.text} className="px-5 py-3">
            <p className="text-sm text-text"><OriginalTag text={f.text} />{tr(f.text)}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {f.sources.map((s) => (
                <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer"
                  className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-border bg-surface-muted px-2 py-1 text-xs text-muted transition-colors hover:border-primary-border hover:text-primary focus-visible:outline-2 focus-visible:outline-primary">
                  <span className="font-medium text-text">{s.domain}</span>
                  {s.title !== s.domain && <span className="truncate">{tr(s.title)}</span>}
                  <ExternalLink className="size-3 shrink-0" aria-hidden />
                  <span className="sr-only">{tr("(opens in a new tab)")}</span>
                </a>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {(market.search_entry_point_html || market.notice) && (
        <div className="space-y-2 border-t border-border px-5 py-3">
          {market.search_entry_point_html && <SearchSuggestions html={market.search_entry_point_html} />}
          {market.notice && <p className="text-xs text-subtle">{tr(serviceName(market.notice))}</p>}
        </div>
      )}
    </Card>
  );
}
