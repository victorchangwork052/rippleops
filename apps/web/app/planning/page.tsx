"use client";

import { CalendarRange, CircleCheck, Cpu, Factory, ThumbsDown, ThumbsUp, TrendingUp, UserCheck } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, LoadingState, PageHeader, inputClass } from "@/components/ui";
import { AgentFindings } from "@/features/agents/agent-findings";
import { ForecastChart, LineHeatmap, RunwayChart, changedCells, weekLabel } from "@/features/planning/charts";
import { SECTION_ANCHOR, SectionNav } from "@/components/section-nav";
import { LtbCard } from "@/features/planning/ltb-card";
import { ComparisonDetails, PlanSummary, STRATEGY_META, StrategyCards, StrategySkeleton, WhyThisPlan, sortStrategies } from "@/features/planning/strategy-compare";
import { useT } from "@/lib/i18n";
import { api, errorMessage } from "@/lib/api";
import { NoEventSelected } from "@/components/event-gate";
import { useCurrentEvent } from "@/lib/current-event";
import { date, pct, qty, serviceName } from "@/lib/format";
import type { PlanningView, ProductionPlan, WorkflowRun } from "@/lib/types";
import { useLoad } from "@/lib/use-load";
import { cn } from "@/lib/utils";

async function load(eventId: string): Promise<{ view: PlanningView; run: WorkflowRun | null }> {
  const [view, run] = await Promise.all([api.planning(eventId), api.workflow(eventId)]);
  return { view, run };
}

function PlanningPage() {
  const tr = useT();
  const params = useSearchParams();
  const { eventId: current, setEventId } = useCurrentEvent();
  const eventId = params.get("event") ?? current;
  const data = useLoad(eventId ? () => load(eventId) : null, eventId ?? "");
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (eventId && eventId !== current) setEventId(eventId);
  }, [eventId, current, setEventId]);

  const header = (
    <PageHeader title={tr("Production Plan")}
      description={tr("Three re-plans of the next 13 weeks from the OR-Tools optimizer. The Production Planner recommends one; a person approves.")} />
  );
  if (!eventId) {
    return (
      <div className="space-y-6">{header}
        <NoEventSelected icon={Factory} description={tr("Analyze a component change to re-plan production around it.")} />
      </div>
    );
  }
  if (data.loading) return <div className="space-y-6">{header}<StrategySkeleton /></div>;
  if (data.error || !data.data) return <div className="space-y-6">{header}<ErrorState message={data.error ?? tr("No data")} /></div>;

  const { view, run } = data.data;
  return <PlanningBody header={header} view={view} run={run} selected={selected} setSelected={setSelected}
    onRefresh={async () => { const v = await api.planning(eventId); if (data.data) data.setData({ ...data.data, view: v }); }} />;
}

function PlanningBody({ header, view, run, selected, setSelected, onRefresh }: {
  header: React.ReactNode; view: PlanningView; run: WorkflowRun | null; selected: string | null;
  setSelected: (id: string) => void; onRefresh: () => Promise<void>;
}) {
  const tr = useT();
  const strategies = useMemo(() => sortStrategies(view.strategies), [view.strategies]);
  const fallback = strategies.find((p) => p.status === "APPROVED") ?? strategies.find((p) => p.status === "PROPOSED")
    ?? strategies.find((p) => p.recommended) ?? strategies[0];
  const plan = strategies.find((p) => p.plan_id === selected) ?? fallback;
  const byGemini = run?.mode === "adk_gemini" && run.findings.some((f) => f.agent === "production_planner" && f.method === "adk_gemini");
  if (!plan) return <div className="space-y-6">{header}<Card><EmptyState icon={Factory} title={tr("No plan yet")} description={tr("Run the response workflow to compare strategies.")} /></Card></div>;

  return (
    <div className="space-y-6">
      {header}
      <SectionNav sections={[
        { id: "strategies", label: tr("Strategies") },
        { id: "what-changes", label: tr("What changes") },
        { id: "line-utilization", label: tr("Line utilization") },
        { id: "affected-products", label: tr("Affected products") },
        { id: "last-time-buy", label: tr("Last-time Buy") },
        { id: "demand-runway", label: tr("Demand & Runway") },
      ]} />
      <section id="strategies" aria-label={tr("Strategy comparison")} className={cn("space-y-5", SECTION_ANCHOR)}>
        <StrategyCards plans={strategies} selected={plan.plan_id} onSelect={setSelected} byGemini={byGemini} />
        <div className="grid gap-5 xl:grid-cols-[1fr_1.1fr]">
          <PlanSummary plans={strategies} />
          <WhyThisPlan plans={strategies} references={view.recommendation_references} byGemini={byGemini} />
        </div>
        <ComparisonDetails plans={strategies} selected={plan.plan_id} onSelect={setSelected} />
      </section>

      <ApprovalCard key={`approve-${plan.plan_id}`} plan={plan} onChange={onRefresh} />

      <div key={plan.plan_id} className="swap-in space-y-6">
      <div id="what-changes" className={cn("grid gap-5 xl:grid-cols-[1.1fr_1fr]", SECTION_ANCHOR)}>
        <Card>
          <CardHeader icon={CalendarRange} title={tr("What changes")} description={tr("{0} · {1} weeks from {2} · demo baseline {3}", plan.label, plan.weeks.length, weekLabel(plan.weeks[0]), tr(date(view.ltb.as_of)))} />
          <ul className="divide-y divide-border">
            {plan.changes.map((c, i) => (
              <li key={i} className="flex items-start gap-3 px-5 py-3">
                <Badge tone={c.kind === "UNMET_DEMAND" ? "critical" : c.kind === "BRIDGE_BUY" ? "warning" : "primary"}>
                  {tr(c.kind.replaceAll("_", " ").toLowerCase())}
                </Badge>
                <p className="text-sm text-text">{tr(c.description)}</p>
              </li>
            ))}
          </ul>
        </Card>
        <AgentFindings run={run} agents={["demand_planner", "production_planner"]} title={tr("Planning agents")} />
      </div>

      <div id="line-utilization" className={SECTION_ANCHOR}><HeatmapCard plan={plan} /></div>
      <div id="affected-products" className={SECTION_ANCHOR}><ProductTable plan={plan} /></div>
      </div>

      <div id="last-time-buy" className={SECTION_ANCHOR}><LtbCard ltb={view.ltb} /></div>

      <div id="demand-runway" className={cn("grid gap-5 xl:grid-cols-2", SECTION_ANCHOR)}>
        <ForecastCard view={view} />
        <Card>
          <CardHeader icon={Cpu} title={tr("{0} runway", view.materials.part_id)}
            description={tr("{0} available · runs out {1} if nothing changes", qty(view.materials.available_qty), view.materials.stockout_week ? tr("the week of {0}", weekLabel(view.materials.stockout_week)) : tr("after the horizon"))} />
          <div className="px-3 py-4"><RunwayChart materials={view.materials} /></div>
        </Card>
      </div>

      <p className="num text-xs text-subtle">
        {tr("{0} · {1} · {2} decision variables · {3} constraints · solved in {4} s. Margin is gross margin on units built in the horizon, after any broker premium.", tr(serviceName(plan.solver.name)), plan.solver.status === "OPTIMAL" ? tr("optimal within {0}", pct(plan.solver.gap_limit, 2)) : plan.solver.status.toLowerCase(), qty(plan.solver.variables), qty(plan.solver.constraints), (plan.solver.solve_ms / 1000).toFixed(2))}
      </p>
    </div>
  );
}

/** Approve or reject the selected strategy. Approving one that was not recommended needs a one-line reason. */
function ApprovalCard({ plan, onChange }: { plan: ProductionPlan; onChange: () => Promise<void> }) {
  const tr = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const title = STRATEGY_META[plan.strategy].title;

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await onChange();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (plan.status === "APPROVED" || plan.status === "REJECTED") {
    const ok = plan.status === "APPROVED";
    return (
      <div className={cn("flex items-center gap-3 rounded-xl border p-4", ok ? "border-success-border bg-success-soft" : "border-critical-border bg-critical-soft")}>
        {ok ? <CircleCheck className="size-5 shrink-0 text-success" aria-hidden /> : <ThumbsDown className="size-5 shrink-0 text-critical" aria-hidden />}
        <div className="text-sm text-text">
          <p><strong>{tr(title)} ({plan.plan_id}) {ok ? tr("approved") : tr("rejected")}</strong>{" "}{tr("by {0}{1}.{2}", plan.decided_by, plan.decided_at ? tr(" on {0}", new Date(plan.decided_at).toLocaleString(tr.lang === "zh" ? "zh-TW" : "en-US", { dateStyle: "medium", timeStyle: "short" })) : "", ok ? tr(" The plan is released to the lines.") : "")}</p>
          {plan.decision_reason && <p className="mt-0.5 text-muted">{tr("Reason: “{0}”", plan.decision_reason)}</p>}
        </div>
      </div>
    );
  }
  const override = !plan.recommended;
  const approve = () => act(() => api.decidePlan(plan.plan_id, "APPROVED", override ? reason.trim() : undefined));
  return (
    <Card className={cn("px-5 py-4", plan.status === "PROPOSED" && "border-warning-border")}>
      <div className="flex flex-wrap items-center gap-4">
        <UserCheck className="size-5 text-warning" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-text">
            {override ? tr("{0} is not the recommended plan. Approving it needs a one-line reason.", title)
              : plan.status === "PROPOSED" ? tr("The Production Planner proposed {0}. It needs your approval.", title)
                : tr("The Production Planner recommends {0}.", title)}
          </p>
          {!override && plan.proposal_note && plan.proposal_note !== plan.recommendation_rationale &&
            <p className="mt-0.5 text-sm text-muted">{tr("“{0}”", plan.proposal_note)}</p>}
        </div>
        {override ? (
          <form className="flex w-full flex-wrap items-center gap-2 sm:w-auto" onSubmit={(e) => { e.preventDefault(); if (reason.trim()) void approve(); }}>
            <label htmlFor="override-reason" className="sr-only">{tr("Reason for approving {0}", title)}</label>
            <input id="override-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} required
              placeholder={tr("Why this plan instead?")} className={cn(inputClass, "w-full sm:w-72")} />
            <Button type="submit" disabled={busy || !reason.trim()}><ThumbsUp aria-hidden />{" "}{tr("Approve {0}", title)}</Button>
          </form>
        ) : plan.status === "PROPOSED" ? (
          <div className="flex gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => act(() => api.decidePlan(plan.plan_id, "REJECTED"))}><ThumbsDown aria-hidden />{" "}{tr("Reject")}</Button>
            <Button disabled={busy} onClick={approve}><ThumbsUp aria-hidden />{" "}{tr("Approve Plan")}</Button>
          </div>
        ) : (
          <Button variant="secondary" disabled={busy} onClick={() => act(() => api.proposePlan(plan.plan_id))}>{tr("Propose for Approval")}</Button>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-critical">{tr(error)}</p>}
    </Card>
  );
}

function HeatmapCard({ plan }: { plan: ProductionPlan }) {
  const tr = useT();
  const [mode, setMode] = useState<"optimized" | "current">("optimized");
  const changed = useMemo(() => changedCells(plan.line_loads, plan.baseline_line_loads), [plan]);
  const title = STRATEGY_META[plan.strategy].title;
  return (
    <Card>
      <CardHeader icon={Factory} title={tr("Line utilization")}
        description={mode === "current" ? tr("Work orders as currently scheduled. Over 100% means the line cannot build it that week.")
          : tr("{0}: {1} line-weeks changed versus the current schedule (outlined).", title, changed.size)}
        action={
          <div className="flex rounded-lg border border-border p-0.5 text-sm" role="tablist" aria-label={tr("Schedule")}>
            {(["current", "optimized"] as const).map((m) => (
              <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
                className={cn("rounded-md px-3 py-1", mode === m ? "bg-primary text-white" : "text-muted hover:text-text")}>
                {m === "current" ? tr("Current schedule") : tr(title)}
              </button>
            ))}
          </div>
        } />
      <div className="p-4">
        <LineHeatmap loads={mode === "current" ? plan.baseline_line_loads : plan.line_loads} lines={plan.lines} weeks={plan.weeks}
          changed={mode === "current" ? undefined : changed} />
      </div>
    </Card>
  );
}

function ForecastCard({ view }: { view: PlanningView }) {
  const tr = useT();
  const products = view.forecast.products;
  const top = [...products].sort((a, b) => b.delta_pct - a.delta_pct)[0];
  const [pid, setPid] = useState(top?.product_id ?? "");
  const product = products.find((p) => p.product_id === pid) ?? top;
  if (!product) return null;
  return (
    <Card>
      <CardHeader icon={TrendingUp} title={tr("Demand forecast")}
        description={tr("{0} · {1} interval", tr(serviceName(view.forecast.model)), pct(view.forecast.confidence_level, 0))}
        action={
          <select aria-label={tr("Product")} className={cn(inputClass, "h-8 w-auto")} value={product.product_id} onChange={(e) => setPid(e.target.value)}>
            {products.map((p) => <option key={p.product_id} value={p.product_id}>{tr("{0} ({1}{2} vs plan)", p.product_id, p.delta_pct > 0 ? "+" : "", pct(p.delta_pct))}</option>)}
          </select>
        } />
      <div className="px-3 py-4"><ForecastChart product={product} /></div>
      {view.forecast.notice && <p className="px-5 pb-3 text-xs text-subtle">{tr(serviceName(view.forecast.notice))}</p>}
    </Card>
  );
}

function ProductTable({ plan }: { plan: ProductionPlan }) {
  const tr = useT();
  const rows = plan.products.filter((r) => r.affected);
  return (
    <Card>
      <CardHeader icon={Cpu} title={tr("Affected products")} description={tr("Units over the 13-week horizon")} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-surface-muted text-left text-xs font-medium text-muted">
            <tr>
              <th className="px-5 py-2.5">{tr("Product")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Demand")}</th>
              <th className="px-3 py-2.5 text-right">{tr("Current schedule")}</th>
              <th className="px-3 py-2.5 text-right">{tr(STRATEGY_META[plan.strategy].title)}</th>
              <th className="px-3 py-2.5 text-right">{tr("With {0}", plan.inputs.alternative_part_id ?? tr("alternative"))}</th>
              <th className="px-3 py-2.5 text-right">{tr("On flex line")}</th>
              <th className="px-5 py-2.5 text-right">{tr("Unmet")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.product_id} className="border-t border-border">
                <td className="px-5 py-2.5">
                  <span className="font-semibold text-text">{r.product_id}</span> <span className="text-muted">{r.name}</span>
                  {r.strategic && <Badge tone="primary" className="ml-2">{tr("Strategic")}</Badge>}
                  <p className="text-xs text-subtle">{r.alternative_from_week ? tr("Alternative allowed from {0}", weekLabel(r.alternative_from_week)) : tr("No approved alternative")}</p>
                </td>
                <td className="num px-3 py-2.5 text-right">{qty(r.demand)}</td>
                <td className={cn("num px-3 py-2.5 text-right", r.baseline_built < r.demand && "text-critical")}>{qty(r.baseline_built)}</td>
                <td className="num px-3 py-2.5 text-right font-semibold">{qty(r.built)}</td>
                <td className="num px-3 py-2.5 text-right">{qty(r.built_with_alternative)}</td>
                <td className="num px-3 py-2.5 text-right">{qty(r.built_on_alternate_line)}</td>
                <td className={cn("num px-5 py-2.5 text-right", r.unmet > 0 ? "font-semibold text-critical" : "text-subtle")}>{qty(r.unmet)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export default function Page() {
  const tr = useT();
  return (
    <Suspense fallback={<LoadingState label={tr("Loading the production plan…")} />}>
      <PlanningPage />
    </Suspense>
  );
}
