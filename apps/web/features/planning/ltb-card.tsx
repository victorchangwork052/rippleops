"use client";

import { CalendarClock, PackageCheck, Sparkles } from "lucide-react";

import { Badge, Card, CardHeader } from "@/components/ui";
import { date, money0, qty } from "@/lib/format";
import type { LastTimeBuy } from "@/lib/types";
import { cn } from "@/lib/utils";

const CASE_LABEL = { low: "Low demand", base: "Forecast demand", high: "High demand" } as const;

/** Three last-time-buy quantities with their write-off vs. shortage risk; the recommended one is marked. */
export function LtbCard({ ltb }: { ltb: LastTimeBuy }) {
  const maxRisk = Math.max(1, ...ltb.options.map((o) => o.write_off_cost + o.lost_margin));
  const endOfProduction = ltb.products.filter((p) => p.reason === "END_OF_PRODUCTION").map((p) => p.product_id);
  return (
    <Card>
      <CardHeader icon={PackageCheck} title={`Last-time buy: ${ltb.part_id}`}
        description={`On hand ${qty(ltb.on_hand)} units · lots of ${qty(ltb.lot_size)} at ${money0(ltb.unit_price)} · demand cases from the ${ltb.interval}`}
        action={ltb.days_remaining != null ? (
          <Badge tone={ltb.days_remaining < 60 ? "critical" : "warning"} className="whitespace-nowrap"
            title={`Counted from the demo baseline ${date(ltb.as_of)}, not from today`}>
            <CalendarClock aria-hidden /> {qty(ltb.days_remaining)} days from {date(ltb.as_of)} baseline · buy by {date(ltb.last_time_buy_date)}
          </Badge>
        ) : <Badge tone="neutral">No last-time-buy date</Badge>} />
      <div className="grid gap-3 p-4 md:grid-cols-3">
        {ltb.options.map((o) => {
          const rec = o.key === ltb.recommended;
          return (
            <div key={o.key} className={cn("relative rounded-xl border p-4", rec ? "border-primary bg-primary-soft/40" : "border-border")}>
              {rec && (
                <Badge tone="primary" className="absolute -top-2.5 right-3 bg-surface"
                  title={ltb.method === "agent" ? "Chosen by the Production Planner agent" : "Lowest combined risk"}>
                  <Sparkles aria-hidden /> Recommended
                </Badge>
              )}
              <p className="text-sm font-semibold text-text">{o.label}</p>
              <p className="text-xs text-subtle">{CASE_LABEL[o.demand_case]}</p>
              <p className="num mt-3 text-[26px] font-semibold leading-none text-text">{qty(o.quantity)}<span className="ml-1 text-sm font-normal text-muted">units</span></p>
              <dl className="num mt-3 space-y-1 text-xs">
                <div className="flex justify-between gap-2"><dt className="text-muted">Purchase cost</dt><dd className="text-text">{money0(o.purchase_cost)}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted">Coverage</dt><dd className="text-text">{qty(o.weeks_of_coverage)} weeks</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted">Excess (low demand)</dt><dd className="whitespace-nowrap text-text">{qty(o.excess_units)} · {money0(o.write_off_cost)}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted">Short (high demand)</dt><dd className="whitespace-nowrap text-text">{qty(o.shortfall_units)} · {money0(o.lost_margin)}</dd></div>
              </dl>
              <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full bg-surface-muted" role="img"
                aria-label={`Write-off risk ${money0(o.write_off_cost)}, lost-margin risk ${money0(o.lost_margin)}`}>
                <div className="h-full bg-warning/45" style={{ width: `${(o.write_off_cost / maxRisk) * 100}%` }} />
                <div className="h-full bg-critical" style={{ width: `${(o.lost_margin / maxRisk) * 100}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="space-y-1.5 border-t border-border px-5 py-3">
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-warning/45" aria-hidden /> Write-off risk (excess stock)</span>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-critical" aria-hidden /> Lost-margin risk (shortage)</span>
        </div>
        <p className="text-sm text-text">
          <span className="font-medium">{ltb.method === "agent" ? "Production Planner: " : "Lowest combined risk: "}</span>{ltb.rationale}
        </p>
        <p className="text-xs text-subtle">{ltb.assumption}{endOfProduction.length ? ` (${endOfProduction.join(", ")})` : ""}</p>
      </div>
    </Card>
  );
}
