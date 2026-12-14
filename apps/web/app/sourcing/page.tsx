"use client";

import {
  ArrowRightLeft,
  Ban,
  ChevronDown,
  CircleAlert,
  Gauge,
  Newspaper,
  PlugZap,
  Scale,
  ShieldCheck,
  Timer,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Fragment, Suspense, useEffect, useState } from "react";

import { Badge, Card, CardHeader, ErrorState, LoadingState, PageHeader } from "@/components/ui";
import { AgentFindings } from "@/features/agents/agent-findings";
import { MarketSignalsCard } from "@/features/sourcing/market-signals";
import { useT } from "@/lib/i18n";
import { api } from "@/lib/api";
import { NoEventSelected } from "@/components/event-gate";
import { useCurrentEvent } from "@/lib/current-event";
import { money, pct, qty } from "@/lib/format";
import type { Scorecard, SourcingCandidate, SourcingTier, SourcingView, SupplierEvidence, WorkflowRun } from "@/lib/types";
import { useLoad } from "@/lib/use-load";
import { cn } from "@/lib/utils";

const TIER: Record<SourcingTier, { label: string; tone: "success" | "primary" | "warning" | "neutral" | "critical" }> = {
  PREFERRED: { label: "Preferred", tone: "success" },
  VIABLE: { label: "Viable", tone: "primary" },
  BRIDGE_ONLY: { label: "Bridge only", tone: "warning" },
  NOT_RECOMMENDED: { label: "Not recommended", tone: "neutral" },
  BLOCKED: { label: "Blocked", tone: "critical" },
};

const SEVERITY_TONE: Record<string, "critical" | "warning" | "neutral" | "success"> = {
  HIGH: "critical", MEDIUM: "warning", LOW: "neutral", POSITIVE: "success",
};

async function load(eventId: string): Promise<{ view: SourcingView; run: WorkflowRun | null }> {
  const [view, run] = await Promise.all([api.sourcing(eventId), api.workflow(eventId)]);
  return { view, run };
}

function SourcingPage() {
  const tr = useT();
  const params = useSearchParams();
  const { eventId: current, setEventId } = useCurrentEvent();
  const eventId = params.get("event") ?? current;
  const data = useLoad(eventId ? () => load(eventId) : null, eventId ?? "");

  useEffect(() => {
    if (eventId && eventId !== current) setEventId(eventId);
  }, [eventId, current, setEventId]);

  const header = (
    <PageHeader title={tr("Alternative Sourcing")}
      description={tr("Alternative parts and suppliers, scored on delivery, quality, lead time, cost, supply risk and qualification. Scores are calculated; agents explain them.")} />
  );
  if (!eventId) {
    return (
      <div className="space-y-6">{header}
        <NoEventSelected icon={Scale} description={tr("Analyze a component change to evaluate alternative sources.")} />
      </div>
    );
  }
  if (data.loading) return <div className="space-y-6">{header}<Card><LoadingState label={tr("Searching vendors and scoring suppliers…")} /></Card></div>;
  if (data.error || !data.data) return <div className="space-y-6">{header}<ErrorState message={data.error ?? tr("No data")} /></div>;

  const { view, run } = data.data;
  const { sourcing, assessment } = view;
  const cand = Object.fromEntries(sourcing.candidates.map((c) => [c.candidate_id, c]));
  const card = Object.fromEntries(assessment.scorecards.map((c) => [c.candidate_id, c]));
  const pick = (id: string | null) => (id ? { c: cand[id], s: card[id] } : null);

  return (
    <div className="space-y-6">
      {header}
      <div className="grid gap-4 md:grid-cols-3">
        <RoleCard icon={ArrowRightLeft} role={tr("Transition now")} pick={pick(assessment.recommended_candidate_id)}
          note={tr("Fastest approved replacement")} />
        <RoleCard icon={ShieldCheck} role={tr("Long-term second source")} pick={pick(assessment.second_source_candidate_id)}
          note={tr("Best supplier score; start qualification")} />
        <RoleCard icon={Timer} role={tr("Bridge stock")} pick={pick(assessment.bridge_candidate_id)}
          note={tr("Same part, to cover the gap; inspect on receipt")} />
      </div>

      {assessment.blocked_candidate_ids.map((id) => (
        <div key={id} role="alert" className="flex items-start gap-3 rounded-xl border border-critical-border bg-critical-soft p-4">
          <Ban className="mt-0.5 size-5 shrink-0 text-critical" aria-hidden />
          <div>
            <p className="text-sm font-semibold text-critical">{tr("{0} is blocked", cand[id].supplier_name)}</p>
            <p className="text-sm text-text">{tr("{0}. Its {1} offer at {2} cannot be used.", card[id].flags[0], cand[id].part_id, money(cand[id].unit_price))}</p>
          </div>
        </div>
      ))}

      <AgentFindings run={run} agents={["sourcing_scout", "supplier_evaluator"]} title={tr("Sourcing agents")} />
      <MarketSignalsCard market={view.market} />

      <Card>
        <CardHeader icon={Scale} title={tr("Sourcing options for {0}", sourcing.part_id)}
          description={tr("Current: {0} at {1} per unit · {2} affected products. Select a row for the score breakdown.", sourcing.current_supplier, money(sourcing.current_unit_price), sourcing.affected_products)} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-sm">
            <thead className="bg-surface-muted text-left text-xs font-medium text-muted">
              <tr>
                <th className="px-5 py-2.5">{tr("Option")}</th>
                <th className="px-3 py-2.5">{tr("Source")}</th>
                <th className="px-3 py-2.5 text-right">{tr("Unit price")}</th>
                <th className="px-3 py-2.5 text-right">{tr("Lead time")}</th>
                <th className="px-3 py-2.5">{tr("Qualification")}</th>
                <th className="px-5 py-2.5">{tr("Score")}</th>
              </tr>
            </thead>
            <tbody>
              {assessment.scorecards.map((s) => <OptionRow key={s.candidate_id} c={cand[s.candidate_id]} s={s} />)}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <PerformanceCard evidence={assessment.evidence} />
        <NewsCard evidence={assessment.evidence} />
      </div>
      <ComplianceCard evidence={assessment.evidence} />
      <ProvidersCard providers={assessment.providers} />
    </div>
  );
}

function RoleCard({ icon: Icon, role, pick, note }: {
  icon: LucideIcon; role: string; note: string; pick: { c: SourcingCandidate; s: Scorecard } | null;
}) {
  const tr = useT();
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-[13px] font-medium text-muted"><Icon className="size-4" aria-hidden /> {role}</div>
      {pick ? (
        <>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-xl font-semibold text-text">{pick.c.part_id}</span>
            <span className="num text-sm text-muted">{tr("score {0}", pick.s.total_score.toFixed(1))}</span>
          </div>
          <p className="text-sm text-text">{pick.c.supplier_name}</p>
          <p className="num mt-1 text-xs text-subtle">{tr("{0} ({1}{2} vs. current) · {3} days", money(pick.c.unit_price), pick.c.price_delta_pct > 0 ? "+" : "", pct(pick.c.price_delta_pct), pick.c.lead_time_days)}</p>
          <p className="mt-2 text-xs text-muted">{tr(note)}</p>
        </>
      ) : <p className="mt-2 text-sm text-subtle">{tr("None found")}</p>}
    </Card>
  );
}

function OptionRow({ c, s }: { c: SourcingCandidate; s: Scorecard }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const tier = TIER[s.tier];
  return (
    <Fragment>
      <tr className={cn("cursor-pointer border-t border-border hover:bg-surface-muted/60", open && "bg-surface-muted/60")}
        onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <td className="px-5 py-3">
          <div className="flex items-center gap-2">
            <ChevronDown className={cn("size-4 text-subtle transition-transform", open && "rotate-180")} aria-hidden />
            <div>
              <p className="font-semibold text-text">{c.part_id} <span className="font-normal text-muted">· {c.supplier_name}</span></p>
              <p className="text-xs text-subtle">{tr(c.country)} · {tr(c.match_type.replaceAll("_", " ").toLowerCase())}{c.is_new_supplier ? tr(" · new supplier") : ""}</p>
            </div>
          </div>
        </td>
        <td className="px-3 py-3">
          <Badge tone={c.source === "INTERNAL_AVL" ? "primary" : "neutral"}>{c.source === "INTERNAL_AVL" ? tr("Approved vendor list") : tr("Distributor catalog")}</Badge>
          <p className="mt-1 text-xs text-subtle">{tr(c.channel.replaceAll("_", " ").toLowerCase())}</p>
        </td>
        <td className="num px-3 py-3 text-right">{money(c.unit_price)}<p className={cn("text-xs", c.price_delta_pct > 0 ? "text-critical" : "text-success")}>{c.price_delta_pct > 0 ? "+" : ""}{pct(c.price_delta_pct)}</p></td>
        <td className="num px-3 py-3 text-right">{tr("{0} days", c.lead_time_days)}{c.available_stock ? <p className="text-xs text-subtle">{tr("{0} in stock", qty(c.available_stock))}</p> : null}</td>
        <td className="px-3 py-3 text-xs text-muted">
          {c.match_type === "SAME_PART"
            ? tr("Same part{0}", c.qualification_lead_time_days ? tr(" · inspection ~{0} days", c.qualification_lead_time_days) : "")
            : c.approval_status === "APPROVED"
            ? c.products_needing_validation.length ? tr("Approved · {0} products need validation", c.products_needing_validation.length) : tr("Approved")
            : tr("{0} · ~{1} days", c.approval_status === "NOT_QUALIFIED" ? tr("Not qualified") : tr("Not approved"), c.qualification_lead_time_days)}
        </td>
        <td className="px-5 py-3">
          <div className="flex items-center gap-2.5">
            <div className="h-2 w-24 overflow-hidden rounded-full bg-surface-muted" aria-hidden>
              <div className={cn("h-full rounded-full", s.tier === "BLOCKED" ? "bg-critical" : s.tier === "PREFERRED" ? "bg-success" : "bg-primary")}
                style={{ width: `${s.total_score}%` }} />
            </div>
            <span className="num w-9 font-semibold text-text">{s.total_score.toFixed(1)}</span>
            <Badge tone={tier.tone}>{tr(tier.label)}</Badge>
          </div>
        </td>
      </tr>
      {open && (
        <tr className="bg-surface-muted/40">
          <td colSpan={6} className="px-5 pb-4 pt-1">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {s.components.map((x) => (
                <div key={x.criterion} className="rounded-lg border border-border bg-surface px-3 py-2">
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs font-medium text-muted">{tr(x.criterion)}</span>
                    <span className="num text-sm font-semibold text-text">{x.score.toFixed(1)} / {x.weight}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-subtle">{tr(x.evidence)}</p>
                </div>
              ))}
            </div>
            {!!s.flags.length && (
              <ul className="mt-3 space-y-1">
                {s.flags.map((f) => (
                  <li key={f} className="flex items-start gap-1.5 text-xs text-warning"><CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {tr(f)}</li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-xs text-subtle">{tr(c.notes)}</p>
          </td>
        </tr>
      )}
    </Fragment>
  );
}

function PerformanceCard({ evidence }: { evidence: SupplierEvidence[] }) {
  const tr = useT();
  return (
    <Card>
      <CardHeader icon={Gauge} title={tr("Supplier performance")} description={tr("Last four quarters from the ERP and quality system")} />
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted">
          <tr><th className="px-5 py-2">{tr("Supplier")}</th><th className="px-3 py-2 text-right">{tr("On time")}</th><th className="px-3 py-2 text-right">{tr("Defects (ppm)")}</th><th className="px-5 py-2 text-right">{tr("Trend")}</th></tr>
        </thead>
        <tbody>
          {evidence.map((e) => (
            <tr key={e.supplier_id} className="border-t border-border">
              <td className="px-5 py-2.5 text-text">{e.supplier_name}</td>
              {e.performance ? (
                <>
                  <td className="num px-3 py-2.5 text-right">{pct(e.performance.on_time_delivery_rate)}</td>
                  <td className="num px-3 py-2.5 text-right">{qty(e.performance.quality_ppm)}</td>
                  <td className={cn("num px-5 py-2.5 text-right", e.performance.on_time_trend_points < 0 ? "text-critical" : "text-success")}>
                    {tr("{0}{1} pts", e.performance.on_time_trend_points > 0 ? "+" : "", e.performance.on_time_trend_points.toFixed(1))}
                  </td>
                </>
              ) : <td colSpan={3} className="px-5 py-2.5 text-right text-xs text-subtle">{tr("No history (new supplier)")}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function NewsCard({ evidence }: { evidence: SupplierEvidence[] }) {
  const tr = useT();
  const items = evidence.flatMap((e) => e.news.map((n) => ({ ...n, supplier: e.supplier_name })))
    .sort((a, b) => ["HIGH", "MEDIUM", "LOW", "POSITIVE"].indexOf(a.severity) - ["HIGH", "MEDIUM", "LOW", "POSITIVE"].indexOf(b.severity));
  return (
    <Card>
      <CardHeader icon={Newspaper} title={tr("Supplier news")} description={tr("Capacity, quality, financial and disruption signals")}
        action={<Badge tone="neutral" title={tr("The suppliers are fictional, so their news comes from a demo fixture")}>{tr("Demo fixture")}</Badge>} />
      <ul className="divide-y divide-border">
        {items.map((n) => (
          <li key={n.headline} className="px-5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={SEVERITY_TONE[n.severity]}>{tr(`${n.severity[0]}${n.severity.slice(1).toLowerCase()}`)}</Badge>
              <span className="text-xs text-subtle">{n.supplier} · {n.source} · {n.date}</span>
            </div>
            <p className="mt-1 text-sm font-medium text-text">{tr(n.headline)}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ComplianceCard({ evidence }: { evidence: SupplierEvidence[] }) {
  const tr = useT();
  const hits = evidence.filter((e) => e.sanctions_hits.length);
  return (
    <Card>
      <CardHeader icon={ShieldCheck} title={tr("Compliance screening")}
        description={tr("{0} suppliers screened against sanctions and export-control lists · {1} match{2}", evidence.length, hits.length, hits.length === 1 ? "" : tr("es"))} />
      <div className="flex flex-wrap gap-2 px-5 py-4">
        {evidence.map((e) => (
          <Badge key={e.supplier_id} tone={e.sanctions_hits.length ? "critical" : "success"}>
            {e.sanctions_hits.length ? <Ban aria-hidden /> : <ShieldCheck aria-hidden />} {e.supplier_name}
          </Badge>
        ))}
      </div>
      {hits.map((e) => e.sanctions_hits.map((h) => (
        <p key={h.entity_id} className="border-t border-border px-5 py-3 text-sm text-text">
          <strong>{e.supplier_name}</strong>{" "}{tr.rich("matches {0} ({1}) on the {2}: {3}, listed {4}.", <strong>{h.listed_name}</strong>, h.entity_id, h.list_name, h.program, h.listed_on)}
        </p>
      )))}
    </Card>
  );
}

function ProvidersCard({ providers }: { providers: Record<string, string> }) {
  const tr = useT();
  const rows: { key: string; label: string; icon: LucideIcon; real: string }[] = [
    { key: "internal", label: tr("Approved vendors, KPIs"), icon: Truck, real: tr("Your ERP data") },
    { key: "catalog", label: tr("Cross-references and offers"), icon: PlugZap, real: tr("e.g. {0}", "DigiKey / Mouser API") },
    { key: "sanctions", label: tr("Sanctions screening"), icon: ShieldCheck, real: tr("e.g. {0}", "OpenSanctions") },
    { key: "news", label: tr("Supplier news"), icon: Newspaper, real: tr("e.g. {0}", tr("news or web-search API")) },
  ];
  return (
    <Card>
      <CardHeader icon={PlugZap} title={tr("Data sources")}
        description={tr("External sources are mock connectors with fictional data for this demo. Each sits behind an interface that a production API can implement.")} />
      <ul className="grid gap-3 p-5 sm:grid-cols-2">
        {rows.map((r) => (
          <li key={r.key} className="flex items-start gap-2.5">
            <r.icon className="mt-0.5 size-4 shrink-0 text-subtle" aria-hidden />
            <div className="text-sm">
              <p className="font-medium text-text">{tr(r.label)}</p>
              <p className="text-xs text-subtle">{tr(providers[r.key])}</p>
              <p className="text-xs text-muted">{tr("Production: {0}", r.real)}</p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function Page() {
  const tr = useT();
  return (
    <Suspense fallback={<LoadingState label={tr("Loading sourcing…")} />}>
      <SourcingPage />
    </Suspense>
  );
}
