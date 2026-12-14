"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Badge } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { isForeign } from "@/lib/i18n/core";
import { serviceName } from "@/lib/format";
import type { NumberReference, SourceKind } from "@/lib/types";
import { cn } from "@/lib/utils";

const KIND: Record<SourceKind, { tag: string; origin: string }> = {
  CALCULATED: { tag: "Calculated", origin: "Calculated by a deterministic tool from the demo dataset." },
  NOTICE: { tag: "Notice text", origin: "Stated in the supplier notice; taken as given, not checked against other data." },
  WEB: { tag: "Web source", origin: "Cited by web search. Matched to the cited page, not independently verified." },
  FIXTURE: { tag: "Demo fixture", origin: "Fictional demo data standing in for a live connector." },
};
const KIND_ORDER: SourceKind[] = ["CALCULATED", "NOTICE", "WEB", "FIXTURE"];

/** What each tool's figures are based on and how they are worked out, in one line each. */
const TOOL_INFO: Record<string, { basis: string; how: string }> = {
  analyze_change_impact: { basis: "Forecast demand over the impact horizon, from the demo baseline date.", how: "BOM paths traced as a graph; revenue, cost and margin are forecast units × dataset prices." },
  calculate_business_impact: { basis: "Forecast demand over the impact horizon, from the demo baseline date.", how: "Forecast units × dataset prices and costs for every affected product." },
  trace_bom_impact: { basis: "Current BOM in the dataset.", how: "Every path from the part to a finished product, with quantity per unit." },
  get_product_impact: { basis: "Forecast demand over the impact horizon, from the demo baseline date.", how: "One product's units, revenue, cost and margin from the impact calculation." },
  run_scenario: { basis: "Scenario inputs applied to the impact horizon.", how: "The impact calculation re-run with the changed prices, freight or replacement." },
  find_sourcing_options: { basis: "Approved-vendor list and distributor catalog in the dataset.", how: "Alternatives filtered by approval status and cross-reference." },
  get_supplier_performance: { basis: "Supplier history in the ERP dataset (demo).", how: "On-time delivery, quality and lead-time figures as recorded." },
  screen_suppliers: { basis: "Sanctions screening connector (mock).", how: "Supplier names checked against the screening list." },
  search_supplier_news: { basis: "Demo news fixture.", how: "Quoted from fixed demo articles." },
  google_search: { basis: "Web pages found at run time.", how: "Quoted from a page that the web search cites." },
  score_suppliers: { basis: "Supplier and sourcing figures above.", how: "Weighted scorecard of price, lead time, quality and risk." },
  forecast_demand: { basis: "13 weeks from the demo baseline date.", how: "Demand forecast model per product, or a seasonal baseline, with an 80% interval." },
  calculate_material_requirements: { basis: "13 weeks from the demo baseline date.", how: "Forecast units × BOM quantity per unit, against stock on hand." },
  get_bridge_supply_options: { basis: "Broker stock offers (demo data).", how: "Available quantity and premium per unit as offered." },
  optimize_production_plan: { basis: "13 weeks from the demo baseline date.", how: "OR-Tools CP-SAT plan within line capacity and component supply." },
  propose_production_plan: { basis: "13 weeks from the demo baseline date.", how: "Figures of the plan submitted for approval." },
  recommend_last_time_buy: { basis: "Demand from the demo baseline date to end of production.", how: "Low, base and high cases from the forecast interval, rounded up to supplier lots." },
  choose_last_time_buy: { basis: "Demand from the demo baseline date to end of production.", how: "The chosen last-time-buy option and its costs." },
  generate_action_plan: { basis: "Calculated results for this event.", how: "Facts copied from the impact, sourcing and planning results." },
  get_action_plan: { basis: "Calculated results for this event.", how: "Facts copied from the impact, sourcing and planning results." },
  compare_production_strategies: { basis: "13 weeks from the demo baseline date.", how: "The three OR-Tools plans compared on fill, margin, lateness and units moved." },
  get_production_plan: { basis: "13 weeks from the demo baseline date.", how: "Figures of the selected OR-Tools production plan." },
  get_demand_forecast: { basis: "13 weeks from the demo baseline date.", how: "Demand forecast model per product, or a seasonal baseline, with an 80% interval." },
  get_sourcing_assessment: { basis: "Approved vendors, catalog and supplier history in the dataset.", how: "Weighted scorecard of price, lead time, quality and risk." },
  change_notice: { basis: "The supplier notice.", how: "Dates and quantities as written in the notice." },
  event_context: { basis: "Settings for this event.", how: "Planning horizon and other run settings." },
};

type Segment = string | NumberReference;

/** Split `text` around each referenced number, in order of appearance. */
/** Each reference is placed at the next free spot its figure appears; a translated sentence may reorder figures. */
function segments(text: string, refs: NumberReference[]): Segment[] {
  const marks: { at: number; end: number; ref: NumberReference }[] = [];
  for (const ref of refs) {
    const raw = text.includes(ref.raw) ? ref.raw : ref.raw.replace(/\s*(pts?|percentage points)$/i, "");
    for (let i = text.indexOf(raw); i >= 0; i = text.indexOf(raw, i + 1)) {
      const end = i + raw.length;
      const insideNumber = /[\w$,.\-]/.test(text.slice(Math.max(0, i - 1), i).replace(/[,.]/, (c) => (/\d/.test(text[i - 2] ?? "") ? c : "")))
        || /^(?:[,.]?\d|[A-Za-z])/.test(text.slice(end)) || marks.some((m) => i < m.end && end > m.at);
      if (insideNumber) continue;
      marks.push({ at: i, end, ref: raw === ref.raw ? ref : { ...ref, raw } });
      break;
    }
  }
  const out: Segment[] = [];
  let at = 0;
  for (const m of marks.sort((x, y) => x.at - y.at)) {
    if (m.at > at) out.push(text.slice(at, m.at));
    out.push(m.ref);
    at = m.end;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** The exact value, shown the way the text shows it: a fraction quoted as "99.99%" reads as 99.99%. */
function formatValue(v: number, raw: string): string {
  if (raw.trim().endsWith("%") && Math.abs(v) <= 1.5) return `${(v * 100).toLocaleString("en-US", { maximumFractionDigits: 4 })}%`;
  return Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { maximumFractionDigits: 4 });
}

/**
 * A figure in AI or summary text that opens its source on click, tap, Enter or Space
 * (and previews on hover). Escape or a click elsewhere closes it.
 */
function NumberChip({ reference }: { reference: NumberReference }) {
  const tr = useT();
  const id = useId();
  const [pinned, setPinned] = useState(false);
  const [hover, setHover] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const s = reference.source;
  const matched = reference.status === "VERIFIED" && s;
  const info = s ? TOOL_INFO[s.tool] : undefined;
  const open = pinned || hover;

  useEffect(() => {
    if (!pinned) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setPinned(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPinned(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [pinned]);

  return (
    <span ref={root} className="relative inline-block" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <button type="button" aria-expanded={open} aria-controls={id} aria-label={tr("{0}: show source", reference.raw)}
        onClick={() => setPinned((p) => !p)}
        className={cn("cursor-pointer rounded-sm underline decoration-dotted decoration-[1.5px] underline-offset-[3px] outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
          matched ? "decoration-primary" : "decoration-warning")}>
        {reference.raw}
      </button>
      <span id={id} role="dialog" aria-label={tr("Source of {0}", reference.raw)}
        className={cn("absolute bottom-full left-0 z-30 mb-1.5 w-72 max-w-[80vw] rounded-xl border border-border bg-surface p-3 text-left text-xs font-normal leading-snug shadow-[0_4px_12px_rgba(16,24,40,0.08)]",
          open ? "block" : "hidden")}>
        {matched ? (
          <>
            <span className="flex items-center justify-between gap-2">
              <span className="num text-sm font-semibold text-text">{formatValue(reference.value, reference.raw)}</span>
              <Badge tone={s.kind === "CALCULATED" ? "primary" : "neutral"} className="text-[11px]">{tr(KIND[s.kind].tag)}</Badge>
            </span>
            <span className="mt-1.5 block text-text">{tr(serviceName(s.label))}</span>
            <span className="mt-1 block text-muted"><span className="font-medium text-text">{tr("Source:")}</span> <code className="text-[11px]">{s.tool}</code>
              <span className="mt-0.5 block break-all font-mono text-[11px] text-subtle">{s.path}</span></span>
            {info && (
              <>
                <span className="mt-1 block text-muted"><span className="font-medium text-text">{tr("Basis:")}</span> {tr(info.basis)}</span>
                <span className="mt-1 block text-muted"><span className="font-medium text-text">{tr("How:")}</span> {tr(info.how)}</span>
              </>
            )}
            <span className="mt-1.5 block text-subtle">{tr(KIND[s.kind].origin)}</span>
            <span className="mt-1 block text-subtle">{tr("The wording around it may be an AI explanation; this figure was matched to the tool output, not re-derived.")}</span>
          </>
        ) : (
          <span className="block text-warning">{tr("This figure does not match any tool output. Treat it as unconfirmed.")}</span>
        )}
      </span>
    </span>
  );
}

/** Marks AI text that is still in the language it was written in. */
export function OriginalTag({ text }: { text: string }) {
  const tr = useT();
  if (!isForeign(tr.lang, tr(text))) return null;
  return (
    <Badge className="mr-1.5 align-middle text-[11px]"
      title={tr("Written by the AI before the language was switched. Run the agents again to get it in this language.")}>
      {tr.lang === "zh" ? tr("Original in English") : tr("Original in Chinese")}
    </Badge>
  );
}

/** AI text with each figure linked to the tool output it came from. */
export function GroundedText({ text, references, className }: {
  text: string;
  references?: NumberReference[] | null;
  className?: string;
}) {
  const tr = useT();
  const refs = references ?? [];
  const shown = tr(text);
  return (
    <p className={className}>
      <OriginalTag text={text} />
      {segments(shown, refs).map((seg, i) => (typeof seg === "string" ? seg : <NumberChip key={i} reference={seg} />))}
    </p>
  );
}

/** Compact row of the source kinds a text used: Calculated · Notice text · Web source · Demo fixture. */
export function SourceTags({ references, className }: { references?: NumberReference[] | null; className?: string }) {
  const tr = useT();
  const used = new Set((references ?? []).flatMap((r) => (r.source ? [r.source.kind] : [])));
  if (!used.size) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)} aria-label={tr("Sources of the figures")}>
      <span className="text-[11px] text-subtle">{tr("Figures from:")}</span>
      {KIND_ORDER.filter((k) => used.has(k)).map((k) => (
        <Badge key={k} tone={k === "CALCULATED" ? "primary" : "neutral"} className="text-[11px]">{tr(KIND[k].tag)}</Badge>
      ))}
    </div>
  );
}
