"use client";

import {
  Anchor,
  ArrowDown,
  ArrowUp,
  CircleDollarSign,
  GitCompareArrows,
  Lightbulb,
  Minus,
  ScatterChart as ScatterIcon,
  Sparkles,
  Truck,
  type LucideIcon,
} from "lucide-react";
import type { KeyboardEvent } from "react";
import {
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";

import { GroundedText, SourceTags } from "@/components/grounded-text";
import { Badge, Card, CardHeader } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { money0, pct, qty } from "@/lib/format";
import type { NumberReference, PlanKpis, PlanStatus, PlanStrategy, ProductionPlan } from "@/lib/types";
import { cn } from "@/lib/utils";

export const STRATEGY_META: Record<PlanStrategy, { title: string; intent: string; icon: LucideIcon }> = {
  MARGIN: { title: "Protect margin", intent: "Highest gross margin; lateness is weighed against margin.", icon: CircleDollarSign },
  SERVICE: { title: "Protect delivery", intent: "Ship on time; buys extra broker stock to clear lateness.", icon: Truck },
  STABILITY: { title: "Minimal disruption", intent: "Keep work orders in their scheduled week and line.", icon: Anchor },
};
const ORDER: PlanStrategy[] = ["MARGIN", "SERVICE", "STABILITY"];

const STATUS_LABEL: Partial<Record<PlanStatus, { label: string; tone: "warning" | "success" | "critical" }>> = {
  PROPOSED: { label: "Awaiting approval", tone: "warning" },
  APPROVED: { label: "Approved", tone: "success" },
  REJECTED: { label: "Rejected", tone: "critical" },
};

const millions = (x: number) => `$${(x / 1_000_000).toFixed(2)}M`;
const sign = (x: number) => (x > 0 ? "+" : x < 0 ? "−" : "±");
const signedK = (x: number) => `${sign(x)}$${(Math.abs(x) / 1000).toFixed(1)}K`;
const signedQty = (x: number) => `${sign(x)}${qty(Math.abs(x))}`;
const signedPts = (x: number) => `${sign(x)}${Math.abs(x * 100).toFixed(1)} pts`;

interface Kpi {
  key: string;
  label: string;
  better: "high" | "low";
  get: (k: PlanKpis) => number;
  value: (v: number) => string;
  delta: (d: number) => string;
  /** Deltas smaller than this read as "no change". */
  eps: number;
}

const KPIS: Kpi[] = [
  { key: "fill", label: "Fill rate (affected)", better: "high", get: (k) => k.affected_fill_rate, value: (v) => pct(v), delta: signedPts, eps: 0.0005 },
  { key: "margin", label: "Gross margin@@usd", better: "high", get: (k) => k.gross_margin, value: millions, delta: signedK, eps: 50 },
  { key: "late", label: "Late unit-weeks", better: "low", get: (k) => k.late_unit_weeks, value: qty, delta: signedQty, eps: 0.5 },
  { key: "moved", label: "Units moved", better: "low", get: (k) => k.units_moved, value: qty, delta: signedQty, eps: 0.5 },
];

export function sortStrategies(plans: ProductionPlan[]): ProductionPlan[] {
  return [...plans].sort((a, b) => ORDER.indexOf(a.strategy) - ORDER.indexOf(b.strategy));
}

function Delta({ d, kpi, vs = "the current schedule" }: { d: number; kpi: Kpi; vs?: string }) {
  const tr = useT();
  if (Math.abs(d) < kpi.eps) {
    return <span className="num inline-flex items-center gap-0.5 text-xs text-subtle"><Minus className="size-3" aria-hidden />{tr("no change")}</span>;
  }
  const good = kpi.better === "high" ? d > 0 : d < 0;
  const Icon = d > 0 ? ArrowUp : ArrowDown;
  return (
    <span className={cn("num inline-flex items-center gap-0.5 text-xs font-medium", good ? "text-success" : "text-critical")}>
      <Icon className="size-3" aria-hidden />
      {tr(kpi.delta(d))}
      <span className="sr-only">{tr(good ? "(better than {0})" : "(worse than {0})", vs)}</span>
    </span>
  );
}

function StrategyCard({ plan, all, selected, byGemini, onSelect, onKey }: {
  plan: ProductionPlan;
  all: ProductionPlan[];
  selected: boolean;
  byGemini: boolean;
  onSelect: () => void;
  onKey: (e: KeyboardEvent<HTMLDivElement>) => void;
}) {
  const tr = useT();
  const meta = STRATEGY_META[plan.strategy];
  const status = STATUS_LABEL[plan.status];
  return (
    <div role="radio" aria-checked={selected} tabIndex={selected ? 0 : -1} onClick={onSelect} onKeyDown={onKey}
      aria-label={`${tr(meta.title)}${plan.recommended ? tr(", recommended") : ""}`}
      className={cn(
        "relative flex cursor-pointer flex-col rounded-xl border bg-surface p-4 text-left outline-none transition-[border-color,box-shadow,background-color] duration-150",
        "focus-visible:ring-2 focus-visible:ring-primary/40",
        plan.recommended ? "border-primary bg-primary-soft/60" : "border-border hover:border-border-strong",
        selected && "ring-2 ring-primary/30",
      )}>
      <div className="flex items-start gap-2.5">
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", plan.recommended ? "bg-primary text-white" : "bg-surface-muted text-muted")}>
          <meta.icon className="size-[18px]" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-tight text-text">{tr(meta.title)}</p>
          <p className="mt-0.5 text-xs leading-snug text-subtle">{tr(meta.intent)}</p>
        </div>
        <span aria-hidden className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border-2",
          selected ? "border-primary" : "border-border-strong")}>
          {selected && <span className="size-2 rounded-full bg-primary" />}
        </span>
      </div>

      <div className="mt-2.5 flex min-h-[22px] flex-wrap gap-1.5">
        {plan.recommended && (
          <Badge tone="primary" title={byGemini ? tr("Chosen by the Production Planner agent") : tr("Chosen by the calculated planner rule")}>
            {byGemini && <Sparkles aria-hidden />}{" "}{tr("Recommended")}
            {/* The full wording only where the card is wide enough for it on one line. */}
            <span className="hidden xl:inline">{" "}{tr("by Production Planner")}</span>
          </Badge>
        )}
        {status && <Badge tone={status.tone}>{tr(status.label)}</Badge>}
      </div>

      <dl className="mt-3 space-y-3">
        {KPIS.map((kpi) => {
          const values = all.map((p) => kpi.get(p.optimized));
          const v = kpi.get(plan.optimized);
          const lo = Math.min(...values);
          const hi = Math.max(...values);
          const best = hi - lo >= kpi.eps && v === (kpi.better === "high" ? hi : lo);
          // Bars start at zero so their length is proportional to the value: fill rate on a 0–100% scale,
          // the others against the largest of the three plans. The BEST tag and deltas carry the comparison.
          const scale = kpi.key === "fill" ? 1 : Math.max(...values.map(Math.abs));
          const width = scale > 0 ? Math.min(100, (100 * Math.max(0, v)) / scale) : 0;
          const unmet = kpi.key === "fill" ? affectedUnmet(plan) : 0;
          return (
            <div key={kpi.key}>
              <div className="flex items-baseline justify-between gap-2">
                <dt className="flex items-center gap-1.5 text-xs font-medium text-muted">
                  {tr(kpi.label)}
                  {best && <span className="rounded bg-success-soft px-1 py-px text-[10px] font-semibold uppercase tracking-wide text-success">{tr("Best")}</span>}
                </dt>
                <dd className="num text-right text-[17px] font-semibold leading-none text-text">{kpi.value(v)}</dd>
              </div>
              <div className="mt-1.5 flex items-center gap-3">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-muted ring-1 ring-inset ring-border" aria-hidden>
                  <div className={cn("h-full rounded-full transition-[width] duration-200", plan.recommended || selected ? "bg-primary" : "bg-border-strong")}
                    style={{ width: `${width}%` }} />
                </div>
                <Delta d={v - kpi.get(plan.baseline)} kpi={kpi} />
              </div>
              {unmet > 0 && kpi.value(v) === "100.0%" && (
                <p className="num mt-1 text-[11px] text-warning">{tr("Rounded: {0} unit{1} still unmet", qty(unmet), unmet === 1 ? "" : "s")}</p>
              )}
            </div>
          );
        })}
      </dl>

      <p className="num mt-3.5 border-t border-border pt-2.5 text-xs text-subtle">
        {tr("{0} · {1} work orders changed · {2}", plan.inputs.bridge_buy_qty ? tr("Bridge buy {0} units", qty(plan.inputs.bridge_buy_qty)) : tr("No bridge buy"), qty(plan.optimized.work_orders_changed), plan.plan_id)}
      </p>
    </div>
  );
}

/** Units of affected products not built within the horizon. */
function affectedUnmet(plan: ProductionPlan): number {
  return Math.round(plan.products.filter((p) => p.affected).reduce((a, p) => a + p.unmet, 0));
}

const signedMoney = (x: number) => `${sign(Math.round(x))}${money0(Math.abs(Math.round(x)))}`;

interface DiffRow {
  label: string;
  /** Exact value for one plan. */
  exact: (p: ProductionPlan) => string;
  /** Difference against the reference plan, or null when there is none. */
  diff: (p: ProductionPlan, ref: ProductionPlan) => string | null;
}

const diffOf = (get: (p: ProductionPlan) => number, fmt: (x: number) => string, eps = 0.5) =>
  (p: ProductionPlan, ref: ProductionPlan) => {
    const d = get(p) - get(ref);
    return Math.abs(d) < eps ? null : fmt(d);
  };

const bridge = (p: ProductionPlan) => p.inputs.bridge_buy_qty ?? 0;

const DIFF_ROWS: DiffRow[] = [
  { label: "Fill rate (affected)",
    exact: (p) => `${pct(p.optimized.affected_fill_rate, 2)} · ${qty(affectedUnmet(p))} unmet`,
    diff: diffOf((p) => p.optimized.affected_fill_rate, signedPts, 0.00005) },
  { label: "Gross margin@@usd", exact: (p) => money0(p.optimized.gross_margin), diff: diffOf((p) => p.optimized.gross_margin, signedMoney) },
  { label: "Late unit-weeks", exact: (p) => qty(p.optimized.late_unit_weeks), diff: diffOf((p) => p.optimized.late_unit_weeks, signedQty) },
  { label: "Units moved", exact: (p) => qty(p.optimized.units_moved), diff: diffOf((p) => p.optimized.units_moved, signedQty) },
  { label: "Bridge buy", exact: (p) => `${qty(bridge(p))} units`, diff: diffOf(bridge, (d) => `${signedQty(d)} units`) },
  { label: "Work orders changed", exact: (p) => qty(p.optimized.work_orders_changed),
    diff: diffOf((p) => p.optimized.work_orders_changed, signedQty) },
];

/** One sentence per alternative: what it gains and gives up against the reference plan. */
function takeaway(p: ProductionPlan, ref: ProductionPlan): string[] {
  const parts: string[] = [];
  const m = p.optimized.gross_margin - ref.optimized.gross_margin;
  if (Math.abs(m) >= 50) parts.push(`about $${(Math.abs(m) / 1000).toFixed(1)}K ${m > 0 ? "more" : "less"} margin`);
  const l = p.optimized.late_unit_weeks - ref.optimized.late_unit_weeks;
  if (Math.abs(l) >= 0.5) parts.push(`${qty(Math.abs(l))} ${l > 0 ? "more" : "fewer"} late unit-weeks`);
  const u = p.optimized.units_moved - ref.optimized.units_moved;
  if (Math.abs(u) >= 0.5) parts.push(`${qty(Math.abs(u))} ${u > 0 ? "more" : "fewer"} units moved`);
  const f = p.optimized.affected_fill_rate - ref.optimized.affected_fill_rate;
  if (Math.abs(f) >= 0.0005) parts.push(`${Math.abs(f * 100).toFixed(1)} pts ${f > 0 ? "higher" : "lower"} fill`);
  const b = bridge(p) - bridge(ref);
  if (b) parts.push(`${qty(Math.abs(b))} ${b > 0 ? "more" : "fewer"} bridge-buy units`);
  return parts.length ? parts : ["the same results"];
}

/** One line per alternative against the recommended plan: the trade-off at a glance. */
export function PlanSummary({ plans }: { plans: ProductionPlan[] }) {
  const tr = useT();
  const ref = plans.find((p) => p.recommended) ?? plans[0];
  if (!ref) return null;
  const refTitle = STRATEGY_META[ref.strategy].title;
  return (
    <Card>
      <CardHeader icon={GitCompareArrows} title={tr("How the plans differ")}
        description={tr("Each alternative compared with {0}{1}", refTitle, ref.recommended ? tr(", the recommended plan") : "")} />
      <ul className="space-y-2 px-5 py-4 text-sm leading-relaxed text-text">
        {plans.filter((p) => p.plan_id !== ref.plan_id).map((p) => (
          <li key={p.plan_id}>
            <span className="font-semibold">{tr(STRATEGY_META[p.strategy].title)}</span>{" "}
            <span className="text-muted">{tr("vs {0}:", refTitle)}</span> {takeaway(p, ref).map((x) => tr(x)).join(tr.lang === "zh" ? "，" : ", ")}{tr.lang === "zh" ? "。" : "."}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Exact figures for each plan, with each alternative's difference from the recommended plan and the definitions. */
function ExactComparison({ plans }: { plans: ProductionPlan[] }) {
  const tr = useT();
  const ref = plans.find((p) => p.recommended) ?? plans[0];
  if (!ref) return null;
  return (
    <Card>
      <CardHeader icon={GitCompareArrows} title={tr("Exact figures")}
        description={tr("Each alternative's difference from {0}{1}", STRATEGY_META[ref.strategy].title, ref.recommended ? tr(", the recommended plan") : "")} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-surface-muted text-left text-xs font-medium text-muted">
            <tr>
              <th scope="col" className="px-5 py-2">{tr("Measure")}</th>
              {plans.map((p) => (
                <th key={p.plan_id} scope="col" className="px-3 py-2 text-right">
                  {tr(STRATEGY_META[p.strategy].title)}
                  {p.plan_id === ref.plan_id && <span className="font-normal text-subtle">{tr("· reference")}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DIFF_ROWS.map((r) => (
              <tr key={r.label} className="border-t border-border">
                <th scope="row" className="px-5 py-2 text-left text-xs font-medium text-muted">{tr(r.label)}</th>
                {plans.map((p) => (
                  <td key={p.plan_id} className="num px-3 py-2 text-right text-text">
                    {tr(r.exact(p))}
                    {p.plan_id !== ref.plan_id && <span className="block text-xs text-subtle">{tr(r.diff(p, ref) ?? "same")}</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="grid gap-3 border-t border-border px-5 py-3.5 text-xs leading-relaxed text-muted md:grid-cols-2">
        <div>
          <dt className="font-semibold text-text">{tr("Fill rate is not on-time delivery")}</dt>
          <dd>{tr("Fill rate is the share of affected demand built within the 13 weeks, even if late. How late shows in late unit-weeks.")}</dd>
        </div>
        <div>
          <dt className="font-semibold text-text">{tr("Late unit-weeks")}</dt>
          <dd>{tr("Units late × weeks late, added up. 1 unit 3 weeks late = 3; 100 units 2 weeks late = 200. Units never built count every week to the end.")}</dd>
        </div>
        <div>
          <dt className="font-semibold text-text">{tr("Units moved")}</dt>
          <dd>{tr("Units built in a different week or on a different line than scheduled: the re-planning work the plant has to do.")}</dd>
        </div>
        <div>
          <dt className="font-semibold text-text">{tr("Bridge buy")}</dt>
          <dd>{tr("Extra broker stock of the old part, bought at a premium; the premium is already taken out of gross margin.")}</dd>
        </div>
      </dl>
    </Card>
  );
}

/** The three strategies as a radio group; the selected one drives the rest of the page. */
export function StrategyCards({ plans, selected, onSelect, byGemini }: {
  plans: ProductionPlan[];
  selected: string;
  onSelect: (planId: string) => void;
  byGemini: boolean;
}) {
  const tr = useT();
  function onKey(e: KeyboardEvent<HTMLDivElement>, i: number) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      onSelect(plans[i].plan_id);
      return;
    }
    if (!step) return;
    e.preventDefault();
    const next = (i + step + plans.length) % plans.length;
    onSelect(plans[next].plan_id);
    const group = e.currentTarget.parentElement;
    (group?.children[next] as HTMLElement | undefined)?.focus();
  }
  return (
    <div role="radiogroup" aria-label={tr("Production strategies")} className="grid gap-4 lg:grid-cols-3">
      {plans.map((p, i) => (
        <StrategyCard key={p.plan_id} plan={p} all={plans} selected={p.plan_id === selected} byGemini={byGemini}
          onSelect={() => onSelect(p.plan_id)} onKey={(e) => onKey(e, i)} />
      ))}
    </div>
  );
}

/** Loading placeholder: the three titles are already visible. */
export function StrategySkeleton() {
  const tr = useT();
  return (
    <div className="grid gap-4 lg:grid-cols-3" aria-busy="true" aria-label={tr("Solving three strategies")}>
      {ORDER.map((s) => {
        const meta = STRATEGY_META[s];
        return (
          <div key={s} className="rounded-xl border border-border bg-surface p-4">
            <div className="flex items-start gap-2.5">
              <span className="grid size-8 place-items-center rounded-lg bg-surface-muted text-muted"><meta.icon className="size-[18px]" aria-hidden /></span>
              <div>
                <p className="text-[15px] font-semibold leading-tight text-text">{tr(meta.title)}</p>
                <p className="mt-0.5 text-xs text-subtle">{tr(meta.intent)}</p>
              </div>
            </div>
            <div className="mt-5 space-y-4 motion-safe:animate-pulse">
              {KPIS.map((k) => (
                <div key={k.key}>
                  <div className="flex justify-between"><span className="text-xs text-muted">{tr(k.label)}</span><span className="h-4 w-16 rounded bg-surface-muted" /></div>
                  <div className="mt-1.5 h-1.5 rounded-full bg-surface-muted" />
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface Point { id: string; name: string; margin: number; fill: number; moved: number; current?: boolean }

type Side = "top" | "bottom" | "left";
// Fixed label sides so close points never print on top of each other.
const LABEL_SIDE: Record<PlanStrategy, Side> = { MARGIN: "bottom", SERVICE: "top", STABILITY: "left" };

/** A one-line point label (Recharts' default wraps to the point's width). */
function pointLabel(text: string, side: Side, strong: boolean, muted = false) {
  function PointLabel(props: { x?: number | string; y?: number | string; width?: number | string; height?: number | string }) {
    const cx = Number(props.x ?? 0) + Number(props.width ?? 0) / 2;
    const cy = Number(props.y ?? 0) + Number(props.height ?? 0) / 2;
    const r = Number(props.width ?? 0) / 2 + 6;
    const at = side === "top" ? { x: cx, y: cy - r - 2, anchor: "middle" as const } : side === "bottom" ? { x: cx, y: cy + r + 10, anchor: "middle" as const }
      : { x: cx - r, y: cy + 4, anchor: "end" as const };
    return (
      <text x={at.x} y={at.y} textAnchor={at.anchor} fontSize={11.5} fontWeight={strong ? 600 : 500}
        fill={muted ? "var(--text-subtle)" : "var(--text)"}>{text}</text>
    );
  }
  return PointLabel;
}

/** Margin vs fill rate, point size = units moved, with the current schedule in grey. */
export function TradeoffChart({ plans, selected, onSelect }: { plans: ProductionPlan[]; selected: string; onSelect: (planId: string) => void }) {
  const tr = useT();
  const base = plans[0]?.baseline;
  const points: (Point & { strategy: PlanStrategy })[] = plans.map((p) => ({
    id: p.plan_id, name: STRATEGY_META[p.strategy].title, margin: p.optimized.gross_margin,
    fill: p.optimized.affected_fill_rate, moved: p.optimized.units_moved, strategy: p.strategy,
  }));
  const current: Point[] = base ? [{ id: "current", name: tr("Current schedule"), margin: base.gross_margin, fill: base.affected_fill_rate, moved: base.units_moved, current: true }] : [];
  const AXIS = { fontSize: 12, fill: "var(--text-subtle)" };
  return (
    <Card>
      <CardHeader icon={ScatterIcon} title={tr("Trade-off")} description={tr("Gross margin against affected fill rate. Larger points move more units.")} />
      <div className="h-[280px] px-2 py-3" role="img"
        aria-label={points.map((p) => tr("{0}: {1} margin, {2} fill, {3} units moved", p.name, millions(p.margin), pct(p.fill), qty(p.moved))).join("; ")}>
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 30, right: 36, bottom: 8, left: 4 }}>
            <CartesianGrid stroke="var(--border)" />
            <XAxis type="number" dataKey="margin" name={tr("Gross margin@@usd")} tickFormatter={millions} tick={AXIS} tickLine={false}
              axisLine={false} domain={["dataMin - 20000", "dataMax + 20000"]} tickCount={5} />
            <YAxis type="number" dataKey="fill" name={tr("Fill rate")} tickFormatter={(v) => pct(v, 0)} tick={AXIS} tickLine={false}
              axisLine={false} width={44} domain={[(min: number) => Math.max(0, Math.floor((min - 0.03) * 20) / 20), 1]}
              padding={{ top: 18 }} />
            <ZAxis type="number" dataKey="moved" range={[50, 240]} domain={[0, "dataMax"]} />
            <Tooltip cursor={false} content={({ active, payload }) => {
              const d = active && payload?.[0] ? (payload[0].payload as Point) : null;
              if (!d) return null;
              return (
                <div className="num rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-md">
                  <p className="font-semibold text-text">{d.name}</p>
                  <p className="text-muted">{tr("{0} margin · {1} fill · {2} moved", millions(d.margin), pct(d.fill), qty(d.moved))}</p>
                </div>
              );
            }} />
            <Scatter data={current} isAnimationActive={false}>
              <Cell fill="var(--text-subtle)" fillOpacity={0.45} />
              <LabelList dataKey="name" content={pointLabel(tr("Current schedule"), "top", false, true)} />
            </Scatter>
            {points.map((p) => (
              <Scatter key={p.id} data={[p]} isAnimationActive={false} onClick={() => onSelect(p.id)} className="cursor-pointer"
                fill="var(--primary)" fillOpacity={p.id === selected ? 0.9 : 0.35} stroke="var(--primary)" strokeWidth={p.id === selected ? 2 : 1}>
                <LabelList dataKey="name" content={pointLabel(tr(p.name), LABEL_SIDE[p.strategy], p.id === selected)} />
              </Scatter>
            ))}
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

/** The planner's rationale for the recommended strategy, then how it differs from the alternatives. */
export function WhyThisPlan({ plans, references, byGemini }: { plans: ProductionPlan[]; references: NumberReference[]; byGemini: boolean }) {
  const tr = useT();
  const rec = plans.find((p) => p.recommended);
  if (!rec) return null;
  return (
    <Card>
      <CardHeader icon={Lightbulb} title={tr("Why this plan")}
        description={<>{tr("Production Planner recommends")}{" "}<strong className="font-semibold text-text">{tr(STRATEGY_META[rec.strategy].title)}</strong></>}
        action={byGemini ? <Badge tone="primary"><Sparkles aria-hidden />{" "}{tr("AI generated")}</Badge> : <Badge tone="neutral">{tr("Calculated rule")}</Badge>} />
      <div className="space-y-3 px-5 py-4">
        {rec.recommendation_rationale && (
          <GroundedText text={rec.recommendation_rationale} references={references} className="text-sm leading-relaxed text-text" />
        )}
        <SourceTags references={references} />
      </div>
    </Card>
  );
}

/** The recommended plan against each alternative and the current schedule, as signed differences. */
function RecommendedDeltas({ plans }: { plans: ProductionPlan[] }) {
  const tr = useT();
  const rec = plans.find((p) => p.recommended);
  if (!rec) return null;
  const others: { name: string; k: PlanKpis }[] = [
    ...plans.filter((p) => p.plan_id !== rec.plan_id).map((p) => ({ name: STRATEGY_META[p.strategy].title, k: p.optimized })),
    { name: tr("Current schedule"), k: rec.baseline },
  ];
  const o = rec.optimized;
  return (
    <Card>
      <CardHeader icon={Lightbulb} title={tr("{0} against the others", STRATEGY_META[rec.strategy].title)}
        description={tr("Recommended plan minus each alternative and the current schedule")} />
      <div className="px-5 py-4">
        <ul className="divide-y divide-border rounded-lg border border-border">
          {others.map(({ name, k }) => {
            const items = [
              { kpi: KPIS[1], d: o.gross_margin - k.gross_margin, word: "margin" },
              { kpi: KPIS[0], d: o.affected_fill_rate - k.affected_fill_rate, word: "fill rate" },
              { kpi: KPIS[2], d: o.late_unit_weeks - k.late_unit_weeks, word: "late unit-weeks" },
              { kpi: KPIS[3], d: o.units_moved - k.units_moved, word: "units moved" },
            ];
            return (
              <li key={name} className="px-3 py-2 text-xs">
                <p className="mb-1 font-medium text-muted">{tr("vs {0}", name)}</p>
                <p className="flex flex-wrap gap-x-4 gap-y-1">
                {items.map(({ kpi, d, word }) => (
                  <span key={word} className="whitespace-nowrap"><Delta d={d} kpi={kpi} vs={name} /> <span className="text-subtle">{tr(word)}</span></span>
                ))}
                </p>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}

/**
 * Exact figures, definitions, the trade-off chart and the signed differences, folded away so the
 * page leads with the cards, the summary and the recommendation. Opening it never selects or approves a plan.
 */
export function ComparisonDetails({ plans, selected, onSelect }: {
  plans: ProductionPlan[];
  selected: string;
  onSelect: (planId: string) => void;
}) {
  const tr = useT();
  return (
    <details className="group rounded-xl border border-border bg-surface">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-5 py-3 text-sm font-medium text-primary hover:bg-surface-muted">
        <span><span className="group-open:hidden">{tr("View comparison details")}</span><span className="hidden group-open:inline">{tr("Hide comparison details")}</span></span>
        <span className="text-xs font-normal text-subtle">{tr("Exact figures, definitions, trade-off chart")}</span>
      </summary>
      <div className="space-y-5 border-t border-border p-4">
        <ExactComparison plans={plans} />
        <div className="grid gap-5 xl:grid-cols-[1fr_1.1fr]">
          <TradeoffChart plans={plans} selected={selected} onSelect={onSelect} />
          <RecommendedDeltas plans={plans} />
        </div>
      </div>
    </details>
  );
}
