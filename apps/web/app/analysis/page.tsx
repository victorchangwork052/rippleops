"use client";

import {
  ArrowRight,
  Box,
  CalendarDays,
  CircleDollarSign,
  Factory,
  FlaskConical,
  GitBranch,
  ListChecks,
  Network,
  Play,
  Radio,
  TriangleAlert,
  Warehouse,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import {
  ApprovalBadge,
  Button,
  EmptyState,
  Badge,
  Card,
  CardHeader,
  ErrorState,
  KpiCard,
  LoadingState,
  RiskBadge,
  buttonVariants,
} from "@/components/ui";
import { SECTION_ANCHOR, SectionNav } from "@/components/section-nav";
import { AiExplanation } from "@/features/assistant/ai-explanation";
import { BomGraph, type GraphSelection } from "@/features/impact/bom-graph";
import { ProductPanel } from "@/features/impact/product-panel";
import { ProductTable } from "@/features/impact/product-table";
import { useT } from "@/lib/i18n";
import { api, errorMessage } from "@/lib/api";
import { NoEventSelected } from "@/components/event-gate";
import { useCurrentEvent } from "@/lib/current-event";
import { EVENT_TYPE_LABEL, TRACE_METHOD_LABEL, date, days, money, moneyCompact, pts, signedPct } from "@/lib/format";
import type { ChangeEvent, ImpactAnalysis, RiskLevel } from "@/lib/types";
import { useLoad } from "@/lib/use-load";
import { cn } from "@/lib/utils";

const RISK_RANK: RiskLevel[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];

// Opening a page never starts an analysis; only the Analyze Impact button does.
async function loadWorkspace(eventId: string): Promise<{ event: ChangeEvent; analysis: ImpactAnalysis | null }> {
  const event = await api.event(eventId);
  return { event, analysis: event.latest_analysis_id ? await api.impact(eventId) : null };
}

function Workspace() {
  const tr = useT();
  const params = useSearchParams();
  const { eventId: current, setEventId } = useCurrentEvent();
  const eventId = params.get("event") ?? current;
  const ws = useLoad(eventId ? () => loadWorkspace(eventId) : null, eventId ?? "none");
  const initialProduct = params.get("product");
  const [selection, setSelection] = useState<GraphSelection | null>(
    initialProduct ? { nodeId: initialProduct.toUpperCase(), itemType: "FINISHED_GOOD" } : null,
  );

  useEffect(() => {
    if (eventId && eventId !== current) setEventId(eventId);
  }, [eventId, current, setEventId]);

  if (!eventId) {
    return (
      <NoEventSelected icon={Network} description={tr("Upload a supplier notice or use the demo notice to see how RippleOps maps business impact.")} />
    );
  }
  if (ws.loading) return <Card><LoadingState label={tr("Tracing dependencies and calculating impact…")} /></Card>;
  if (ws.error || !ws.data) {
    return <ErrorState title={tr("We couldn't load this analysis")} message={ws.error ?? tr("Unknown error")}
      action={<Link href="/events" className={buttonVariants({ variant: "secondary", size: "sm" })}>{tr("Back to events")}</Link>} />;
  }

  const { event, analysis } = ws.data;
  if (!analysis) return <NotAnalyzed event={event} onAnalyzed={(a) => ws.setData({ event, analysis: a })} />;
  return <WorkspaceView event={event} analysis={analysis} selection={selection} onSelect={setSelection} />;
}

function NotAnalyzed({ event, onAnalyzed }: { event: ChangeEvent; onAnalyzed: (a: ImpactAnalysis) => void }) {
  const tr = useT();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function analyze() {
    setRunning(true);
    setError(null);
    try {
      onAnalyzed(await api.analyze(event.event_id));
    } catch (err) {
      setError(errorMessage(err));
      setRunning(false);
    }
  }
  return (
    <Card>
      <EmptyState icon={Network} title={tr("{0} has not been analyzed yet", event.event_id)}
        description={event.analyzable
          ? tr("Run the impact analysis to trace affected products and calculate exposure.")
          : tr("This is a monitoring signal without an affected part. Model it in the Scenario Simulator instead.")}
        actions={event.analyzable
          ? <Button onClick={analyze} disabled={running}><Play aria-hidden /> {running ? tr("Analyzing…") : tr("Analyze Impact")}</Button>
          : <Link href="/events" className={buttonVariants({ variant: "secondary" })}>{tr("Back to events")}</Link>} />
      {error && <div className="px-5 pb-5"><ErrorState message={error} /></div>}
    </Card>
  );
}

function WorkspaceView({ event, analysis, selection, onSelect }: {
  event: ChangeEvent;
  analysis: ImpactAnalysis;
  selection: GraphSelection | null;
  onSelect: (s: GraphSelection | null) => void;
}) {
  const tr = useT();
  const s = analysis.summary;
  const part = analysis.component.part_id;
  const overall = RISK_RANK.find((l) => s.risk_counts[l] > 0) ?? "LOW";
  const selectedProduct = useMemo(
    () => (selection?.itemType === "FINISHED_GOOD" ? analysis.products.find((p) => p.product_id === selection.nodeId) ?? null : null),
    [analysis, selection],
  );
  const recommended = analysis.alternatives.find((a) => a.recommended);
  const { setProductInView } = useCurrentEvent();
  useEffect(() => {
    setProductInView(selectedProduct?.product_id ?? null);
    return () => setProductInView(null);
  }, [selectedProduct, setProductInView]);
  const q = `?event=${encodeURIComponent(event.event_id)}`;

  return (
    <div className="space-y-5">
      {/* Event header */}
      <Card className="fade-in px-6 py-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-subtle">
              <Radio className="size-3.5" aria-hidden /> {tr(EVENT_TYPE_LABEL[event.event_type])} · {event.event_id}
              <Badge tone="neutral" title={tr("All dates, horizons and countdowns on this page are counted from this date, not from today.")}>
                <CalendarDays aria-hidden />{" "}{tr("Demo baseline: {0}", tr(date(analysis.as_of_date)))}
              </Badge>
            </div>
            <h1 className="mt-1.5 flex flex-wrap items-center gap-3 text-[28px] font-semibold tracking-tight">
              {part} {event.event_type === "COMPONENT_EOL" ? tr("End-of-Life") : EVENT_TYPE_LABEL[event.event_type]}
              <RiskBadge level={overall} suffix={tr(" Risk")} />
            </h1>
            <p className="mt-1 text-sm text-muted">{analysis.component.name} · {analysis.component.supplier_name}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={`/scenarios${q}`} className={buttonVariants({ variant: "secondary" })}>
              <FlaskConical aria-hidden />{" "}{tr("Run Scenario")}
            </Link>
            <Link href={`/actions${q}`} className={buttonVariants()}>
              <ListChecks aria-hidden />{" "}{tr("Recommended Response")}
            </Link>
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-border pt-4 text-sm sm:grid-cols-3 lg:grid-cols-5">
          <Detail icon={Factory} label={tr("Supplier")} value={analysis.component.supplier_name ?? tr("Unknown")} />
          <Detail icon={CalendarDays} label={tr("Last time buy")} value={tr(date(event.last_time_buy_date))} />
          <Detail icon={CalendarDays} label={tr("Last ship date")} value={tr(date(event.last_ship_date))} />
          <Detail icon={GitBranch} label={tr("Recommended replacement")} value={event.recommended_alternative_item_id ?? tr("None provided")} />
          <Detail icon={Warehouse} label={tr("{0} available", part)} value={tr("{0} units", Math.round(s.component_available_qty).toLocaleString("en-US"))} />
        </dl>
      </Card>

      <SectionNav sections={[
        { id: "dependency-map", label: tr("Dependency map") },
        { id: "business-impact", label: tr("Business impact") },
        ...(analysis.alternatives.length ? [{ id: "alternatives", label: tr("Alternatives") }] : []),
        { id: "affected-products", label: tr("Affected products") },
      ]} />

      {/* Graph + business impact */}
      <div id="dependency-map" className={cn("grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]", SECTION_ANCHOR)}>
        <Card className="flex min-h-[560px] flex-col overflow-hidden">
          <CardHeader icon={Network} title={tr("Dependency Map")}
            description={tr("Every path from {0} to a finished product. Select a product to trace it.", part)}
            action={<Badge tone="neutral">{tr(TRACE_METHOD_LABEL[analysis.trace_method] ?? analysis.trace_method)}</Badge>} />
          <div className="relative h-[560px] flex-1 bg-surface-muted/60">
            <BomGraph analysis={analysis} selection={selection} onSelect={onSelect} />
          </div>
        </Card>

        <Card id="business-impact" className={cn("flex max-h-[680px] flex-col overflow-hidden", SECTION_ANCHOR)}>
          {selectedProduct ? (
            <ProductPanel analysis={analysis} product={selectedProduct} onClose={() => onSelect(null)}>
              <AiExplanation eventId={event.event_id} productId={selectedProduct.product_id} />
            </ProductPanel>
          ) : (
            <>
              <CardHeader title={tr("Business Impact")} description={tr("Next {0} months from {1}", s.horizon_months, tr(date(s.horizon_start)))} />
              <div className="space-y-3 overflow-y-auto p-4">
                <KpiCard label={tr("Affected SKUs")} icon={Box} tone="critical" value={s.affected_product_count}
                  context={tr("Across {0} product families", s.product_family_count)} />
                <KpiCard label={tr("Revenue Exposure")} icon={CircleDollarSign} value={moneyCompact(s.revenue_exposure)}
                  context={tr("Forecast revenue, next {0} months", s.horizon_months)} />
                <KpiCard label={tr("Inventory Coverage")} icon={Warehouse} tone={s.inventory_coverage_days < 90 ? "warning" : "neutral"}
                  value={tr(days(s.inventory_coverage_days))} context={tr("{0} stock from {1} (demo baseline), at forecast demand", part, tr(date(s.horizon_start)))} />
                <KpiCard label={tr("No Approved Alternative")} icon={TriangleAlert} tone="warning" value={s.products_without_approved_alternative}
                  context={recommended ? tr("Products where {0} still needs validation", recommended.part_id) : tr("Products without an approved alternative")} />
              </div>
            </>
          )}
        </Card>
      </div>

      {/* Alternatives */}
      {analysis.alternatives.length > 0 && (
        <Card id="alternatives" className={SECTION_ANCHOR}>
          <CardHeader icon={GitBranch} title={tr("Approved Alternatives")}
            description={tr("Replacement options for {0}, compared on the same {1} products", part, s.affected_product_count)} />
          <div className="grid gap-3 p-4 md:grid-cols-2">
            {analysis.alternatives.map((a) => (
              <div key={a.part_id} className={cn("rounded-xl border p-4", a.recommended ? "border-primary-border bg-primary-soft/40" : "border-border")}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{a.part_id} {a.recommended && <Badge tone="primary" className="ml-1">{tr("Recommended by supplier")}</Badge>}</p>
                    <p className="text-xs text-subtle">{a.name} · {a.supplier_name}</p>
                  </div>
                  <ApprovalBadge status={a.default_approval} />
                </div>
                <dl className="num mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-4">
                  <Stat label={tr("Unit price")} value={a.unit_price != null ? money(a.unit_price) : "—"}
                    sub={a.unit_price_delta_pct != null ? tr("{0} vs {1}", signedPct(a.unit_price_delta_pct), part) : undefined} />
                  <Stat label={tr("Avg. unit cost")} value={`+${money(a.average_unit_cost_delta)}`} sub={tr("per product")} />
                  <Stat label={tr("Avg. margin")} value={tr(pts(a.average_margin_delta_points))} sub={tr("{0} below target", a.products_below_margin_threshold)} />
                  <Stat label={tr("Approved for")} value={tr("{0} of {1}", a.approved_products, s.affected_product_count)}
                    sub={a.max_qualification_lead_time_days ? tr("{0}-day qualification", a.max_qualification_lead_time_days) : tr("No qualification needed")} />
                </dl>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Affected products */}
      <Card id="affected-products" className={SECTION_ANCHOR}>
        <CardHeader icon={Box} title={tr("Affected Products")}
          description={tr("{0} finished products use {1}. Select a row to see its dependency path.", s.affected_product_count, part)}
          action={
            <Link href={`/scenarios${q}`} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
              {tr("Simulate replacement")}{" "}<ArrowRight className="size-4" aria-hidden />
            </Link>
          } />
        <ProductTable products={analysis.products} partId={part} threshold={s.margin_threshold}
          selectedId={selectedProduct?.product_id ?? null}
          onSelect={(id) => {
            onSelect({ nodeId: id, itemType: "FINISHED_GOOD" });
            window.scrollTo({ top: 0, behavior: "smooth" });
          }} />
      </Card>
      <p className="text-xs text-subtle">
        {tr("Figures are calculated deterministically from {0} as of {1} (analysis {2}).", analysis.data_source === "bigquery" ? tr("the product database") : tr("the seeded demo dataset"), tr(date(analysis.as_of_date)), analysis.analysis_id)}
      </p>
    </div>
  );
}

function Detail({ icon: Icon, label, value }: { icon: typeof Factory; label: string; value: string }) {
  const tr = useT();
  return (
    <div>
      <dt className="flex items-center gap-1.5 text-xs text-subtle"><Icon className="size-3.5" aria-hidden />{tr(label)}</dt>
      <dd className="mt-0.5 font-medium text-text">{value}</dd>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  const tr = useT();
  return (
    <div>
      <dt className="text-xs text-subtle">{tr(label)}</dt>
      <dd className="font-semibold text-text">{value}</dd>
      {sub && <dd className="text-[11.5px] text-subtle">{tr(sub)}</dd>}
    </div>
  );
}

export default function AnalysisPage() {
  const tr = useT();
  return (
    <Suspense fallback={<LoadingState label={tr("Loading analysis…")} />}>
      <Workspace />
    </Suspense>
  );
}
