"use client";

import { CalendarClock, PackageCheck, Sparkles, TriangleAlert } from "lucide-react";

import { OriginalTag } from "@/components/grounded-text";
import { Badge, Card, CardHeader } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { date, money0, qty, serviceName } from "@/lib/format";
import type { LastTimeBuy } from "@/lib/types";
import { cn } from "@/lib/utils";

const CASE_LABEL = { low: "Low demand", base: "Forecast demand", high: "High demand" } as const;

/** Three last-time-buy quantities with their write-off vs. shortage risk; the recommended one is marked. */
export function LtbCard({ ltb }: { ltb: LastTimeBuy }) {
  const tr = useT();
  const maxRisk = Math.max(1, ...ltb.options.map((o) => o.write_off_cost + o.lost_margin));
  return (
    <Card>
      <CardHeader icon={PackageCheck} title={tr("Last-time buy: {0}", ltb.part_id)}
        description={tr("On hand {0} units · lots of {1} at {2} · demand cases from the {3}", qty(ltb.on_hand), qty(ltb.lot_size), money0(ltb.unit_price), tr(serviceName(ltb.interval)).replace(/^Demand/, "demand"))}
        action={ltb.days_remaining != null ? (
          <Badge tone={ltb.days_remaining < 60 ? "critical" : "warning"} className="max-sm:max-w-40 max-sm:whitespace-normal"
            title={tr("Counted from the demo baseline {0}, not from today", tr(date(ltb.as_of)))}>
            <CalendarClock aria-hidden /> {tr("{0} days from {1} baseline · buy by {2}", qty(ltb.days_remaining), tr(date(ltb.as_of)), tr(date(ltb.last_time_buy_date)))}
          </Badge>
        ) : <Badge tone="neutral">{tr("No last-time-buy date")}</Badge>} />
      <SwitchSummary ltb={ltb} />
      <div className="grid gap-3 p-4 md:grid-cols-3">
        {ltb.options.map((o) => {
          const rec = o.key === ltb.recommended;
          return (
            <div key={o.key} className={cn("relative rounded-xl border p-4", rec ? "border-primary bg-primary-soft/40" : "border-border")}>
              {rec && (
                <Badge tone="primary" className="absolute -top-2.5 right-3 bg-surface"
                  title={ltb.method === "agent" ? tr("Chosen by the Production Planner agent") : tr("Lowest combined risk")}>
                  <Sparkles aria-hidden />{" "}{tr("Recommended")}
                </Badge>
              )}
              <p className="text-sm font-semibold text-text">{tr(o.label)}</p>
              <p className="text-xs text-subtle">{tr(CASE_LABEL[o.demand_case])}</p>
              <p className="num mt-3 text-[26px] font-semibold leading-none text-text">{qty(o.quantity)}<span className="ml-1 text-sm font-normal text-muted">{tr("units")}</span></p>
              <dl className="num mt-3 space-y-1 text-xs">
                <div className="flex justify-between gap-2"><dt className="text-muted">{tr("Purchase cost")}</dt><dd className="text-text">{money0(o.purchase_cost)}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted">{tr("Coverage")}</dt><dd className="text-text">{tr("{0} weeks", qty(o.weeks_of_coverage))}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted">{tr("Excess (low demand)")}</dt><dd className="whitespace-nowrap text-text">{qty(o.excess_units)} · {money0(o.write_off_cost)}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted">{tr("Short (high demand)")}</dt><dd className="whitespace-nowrap text-text">{qty(o.shortfall_units)} · {money0(o.lost_margin)}</dd></div>
              </dl>
              <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full bg-surface-muted" role="img"
                aria-label={tr("Write-off risk {0}, lost-margin risk {1}", money0(o.write_off_cost), money0(o.lost_margin))}>
                <div className="h-full bg-warning/45" style={{ width: `${(o.write_off_cost / maxRisk) * 100}%` }} />
                <div className="h-full bg-critical" style={{ width: `${(o.lost_margin / maxRisk) * 100}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="space-y-1.5 border-t border-border px-5 py-3">
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-warning/45" aria-hidden />{" "}{tr("Write-off risk (excess stock)")}</span>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-critical" aria-hidden />{" "}{tr("Lost-margin risk (shortage)")}</span>
        </div>
        <p className="text-sm text-text">
          <span className="font-medium">{ltb.method === "agent" ? tr("Production Planner: ") : tr("Lowest combined risk: ")}</span><OriginalTag text={ltb.rationale} />{tr(ltb.rationale)}
        </p>
      </div>
      <AssumptionDetails ltb={ltb} />
    </Card>
  );
}

/** Which products switch when, and how the buy relates to the production plan, in two short lines. */
function SwitchSummary({ ltb }: { ltb: LastTimeBuy }) {
  const tr = useT();
  const alt = ltb.alternative_part_id ?? "the alternative";
  const now = ltb.products.filter((p) => p.reason === "APPROVED_ALTERNATIVE");
  const validating = ltb.products.filter((p) => p.reason === "VALIDATION");
  const staying = ltb.products.filter((p) => p.reason === "END_OF_PRODUCTION");
  // Validating products grouped by their own switch date, earliest first.
  const byDate = new Map<string, string[]>();
  for (const p of validating) byDate.set(p.switch_date ?? "", [...(byDate.get(p.switch_date ?? "") ?? []), p.product_id]);
  const groups = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b));
  const deadline = ltb.last_time_buy_date;
  const late = deadline ? groups.filter(([d]) => d && d > deadline) : [];
  const qualified = groups.at(-1)?.[0] || null;
  const contingency = ltb.contingency_quantity ?? 0;
  return (
    <div className="space-y-2 border-b border-border px-5 py-3 text-sm text-text">
      <p>
        <span className="font-medium">{tr("Switch timing:")}</span>{" "}
        {now.length > 0 && <>{tr("{0} products can move to {1} now (approved).", now.length, alt)}</>}
        {groups.map(([d, ids]) => (
          <span key={d}>{tr("{0} {1} once validation passes{2}.", ids.join(", "), ids.length > 1 ? tr("move") : tr("moves"), d ? tr(" (planned from {0})", tr(date(d))) : "")}</span>
        ))}
        {staying.length > 0 && <>{tr("{0} stay on {1} to end of production.", staying.map((p) => p.product_id).join(", "), ltb.part_id)}</>}
      </p>
      {ltb.basis_plan_id ? (
        <p className="text-muted">
          {tr("Same assumptions as {0}: its {1} units of {2} through {3} come from {4} on hand{5}, so the buy only covers need beyond that.", ltb.basis_plan_id, qty(ltb.plan_use ?? 0), ltb.part_id, tr(date(ltb.plan_end)), qty(ltb.on_hand), ltb.bridge_supply ? tr(" + {0} bridge buy", qty(ltb.bridge_supply)) : "")}
        </p>
      ) : (
        <p className="text-muted">{tr("No production plan yet: the need is counted from the baseline date against on-hand stock.")}</p>
      )}
      {contingency > 0 && (
        <p className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">
          <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
          <span>
            <span className="font-semibold">{tr("If validation fails: +{0} units", qty(contingency))}</span>{" "}{tr("({0}), because those products would stay on {1} to end of production. Not included in the options below.", money0(contingency * ltb.unit_price), ltb.part_id)}{" "}
            {late.length > 0 ? (
              <>{tr("Validation for {0} finishes {1}, after the {2} buy deadline, so the buy has to be decided before the result is known.", late.flatMap(([, ids]) => ids).join(", "), tr(date(late.at(-1)![0])), tr(date(deadline)))}</>
            ) : (
              <>{tr("Validation is planned to finish by {0}, so the result is known before the {1} buy deadline.", tr(date(qualified)), tr(date(deadline)))}</>
            )}
          </span>
        </p>
      )}
    </div>
  );
}

const SWITCH_LABEL = { APPROVED_ALTERNATIVE: "Now (approved)", VALIDATION: "After validation", END_OF_PRODUCTION: "Stays to end of production" } as const;

/** Per-product need behind the three options, folded away by default. */
function AssumptionDetails({ ltb }: { ltb: LastTimeBuy }) {
  const tr = useT();
  return (
    <details className="group border-t border-border">
      <summary className="cursor-pointer list-none px-5 py-2.5 text-xs font-medium text-primary hover:underline">
        <span className="group-open:hidden">{tr("Show assumptions and per-product need")}</span>
        <span className="hidden group-open:inline">{tr("Hide assumptions")}</span>
      </summary>
      <div className="space-y-2 px-5 pb-4">
        <p className="text-xs text-muted">{tr(ltb.assumption)}</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-xs">
            <thead className="bg-surface-muted text-left text-muted">
              <tr>
                <th scope="col" className="px-3 py-1.5 font-medium">{tr("Product")}</th>
                <th scope="col" className="px-3 py-1.5 font-medium">{tr("Switches")}</th>
                <th scope="col" className="px-3 py-1.5 font-medium">{tr("Uses {0} until", ltb.part_id)}</th>
                <th scope="col" className="px-3 py-1.5 text-right font-medium">{tr("In the plan")}</th>
                <th scope="col" className="px-3 py-1.5 text-right font-medium">{tr("Need (low / base / high)")}</th>
              </tr>
            </thead>
            <tbody>
              {ltb.products.map((p) => (
                <tr key={p.product_id} className="num border-t border-border">
                  <td className="px-3 py-1.5 font-medium text-text">{p.product_id}</td>
                  <td className="px-3 py-1.5 text-text">{tr(SWITCH_LABEL[p.reason])}{p.reason === "VALIDATION" && p.switch_date ? `${tr.lang === "zh" ? "，" : ", "}${tr(date(p.switch_date))}` : ""}</td>
                  <td className="px-3 py-1.5 text-muted">{p.needs_until ? tr(date(p.needs_until)) : "—"}</td>
                  <td className="px-3 py-1.5 text-right text-text">{qty(p.plan_use_base ?? 0)}</td>
                  <td className="px-3 py-1.5 text-right text-text">{qty(p.requirement_low)} / {qty(p.requirement_base)} / {qty(p.requirement_high)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-subtle">
          {tr("Need = units the plan builds with {0} plus demand after the plan until each product switches, times units per product. The buy is that need minus on-hand{1} stock, rounded up to lots of {2}.", ltb.part_id, ltb.bridge_supply ? tr(" and bridge") : "", qty(ltb.lot_size))}
        </p>
      </div>
    </details>
  );
}
