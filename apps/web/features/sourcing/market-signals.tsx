"use client";

import { ExternalLink, Globe } from "lucide-react";

import { Badge, Card, CardHeader } from "@/components/ui";
import { serviceName } from "@/lib/format";
import type { MarketSignals } from "@/lib/types";

/** Google Search suggestion chip, rendered as returned by the API (required with grounded results). */
function SearchSuggestions({ html }: { html: string }) {
  return (
    <iframe
      title="Google Search suggestions"
      srcDoc={`<base target="_blank">${html}`}
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      className="h-16 w-full rounded-lg border-0"
    />
  );
}

export function MarketSignalsCard({ market }: { market: MarketSignals }) {
  const live = market.status === "LIVE";
  return (
    <Card>
      <CardHeader icon={Globe} title="Market signals"
        description={`Real-world context from web search: ${market.topics.join(" · ")}`}
        action={live
          ? <Badge tone="primary" title="Each finding is a sentence the web search cites">Web source</Badge>
          : <Badge tone="neutral" title={market.captured_at ? `Captured ${market.captured_at}` : undefined}>Cached</Badge>} />
      <ul className="divide-y divide-border">
        {market.findings.map((f) => (
          <li key={f.text} className="px-5 py-3">
            <p className="text-sm text-text">{f.text}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {f.sources.map((s) => (
                <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer"
                  className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-border bg-surface-muted px-2 py-1 text-xs text-muted transition-colors hover:border-primary-border hover:text-primary focus-visible:outline-2 focus-visible:outline-primary">
                  <span className="font-medium text-text">{s.domain}</span>
                  {s.title !== s.domain && <span className="truncate">{s.title}</span>}
                  <ExternalLink className="size-3 shrink-0" aria-hidden />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {(market.search_entry_point_html || market.notice) && (
        <div className="space-y-2 border-t border-border px-5 py-3">
          {market.search_entry_point_html && <SearchSuggestions html={market.search_entry_point_html} />}
          {market.notice && <p className="text-xs text-subtle">{serviceName(market.notice)}</p>}
        </div>
      )}
    </Card>
  );
}
