"use client";

import {
  ArrowLeft,
  CircleCheck,
  CircleDollarSign,
  Cog,
  Cpu,
  Factory,
  Hourglass,
  ListChecks,
  RotateCcw,
  Sparkles,
  User,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { OriginalTag } from "@/components/grounded-text";
import { Badge, Button, Card, EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/ui";
import { GroundingBadge, SourceBadge } from "@/features/assistant/ai-badges";
import { useT } from "@/lib/i18n";
import { api, errorMessage } from "@/lib/api";
import { NoEventSelected } from "@/components/event-gate";
import { useCurrentEvent } from "@/lib/current-event";
import type { Action, ActionPlan, ActionStatus, Department, PlanningView } from "@/lib/types";
import { useLoad } from "@/lib/use-load";
import { cn } from "@/lib/utils";

const DEPARTMENTS: { name: Department; icon: LucideIcon }[] = [
  { name: "Procurement", icon: Factory },
  { name: "Engineering", icon: Cpu },
  { name: "Operations", icon: Cog },
  { name: "Finance", icon: CircleDollarSign },
  { name: "Sales / Product", icon: Users },
];

const STATUS: { value: ActionStatus; label: string }[] = [
  { value: "PROPOSED", label: "Proposed" },
  { value: "ACCEPTED", label: "Accepted" },
  { value: "IN_PROGRESS", label: "In Progress" },
  { value: "DONE", label: "Done" },
];

/** Load the saved plan; when arriving from the simulator with a newer scenario, plan against it. */
async function loadPlan(eventId: string, scenarioId: string | null): Promise<ActionPlan | null> {
  const plan = await api.actions(eventId);
  if (scenarioId && plan?.scenario_id !== scenarioId) return api.generateActions(eventId, scenarioId);
  return plan;
}

function ActionsView() {
  const tr = useT();
  const params = useSearchParams();
  const { eventId: current, setEventId } = useCurrentEvent();
  const eventId = params.get("event") ?? current;
  const scenarioId = params.get("scenario");
  const plan = useLoad(eventId ? () => loadPlan(eventId, scenarioId) : null, `${eventId}|${scenarioId}`);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  useEffect(() => {
    if (eventId && eventId !== current) setEventId(eventId);
  }, [eventId, current, setEventId]);

  async function generate() {
    if (!eventId) return;
    setGenerating(true);
    setGenError(null);
    try {
      plan.setData(await api.generateActions(eventId, scenarioId));
    } catch (err) {
      setGenError(errorMessage(err));
    } finally {
      setGenerating(false);
    }
  }

  if (!eventId) {
    return (
      <NoEventSelected icon={ListChecks} description={tr("Analyze a change first; RippleOps then turns the results into a cross-functional plan.")} />
    );
  }

  const q = `?event=${encodeURIComponent(eventId)}`;
  const header = (
    <PageHeader
      eyebrow={<Link href={`/scenarios${q}`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-text"><ArrowLeft className="size-4" aria-hidden />{" "}{tr("Scenario Simulator")}</Link>}
      title={tr("Recommended Response")}
      description={tr("Turn analysis into a coordinated cross-functional plan.")}
      actions={plan.data && (
        <Button variant="secondary" onClick={generate} disabled={generating}>
          <RotateCcw aria-hidden className={cn(generating && "animate-spin")} /> {generating ? tr("Regenerating…") : tr("Regenerate")}
        </Button>
      )}
    />
  );

  if (plan.loading || (generating && !plan.data)) {
    return <div className="space-y-6">{header}<Card><LoadingState label={tr("Preparing recommendations from the calculated results…")} /></Card></div>;
  }
  if (plan.error) return <div className="space-y-6">{header}<ErrorState message={plan.error} /></div>;

  return (
    <div className="space-y-6">
      {header}
      {genError && <ErrorState title={tr("We couldn't generate the plan")} message={genError} />}
      {!plan.data ? (
        <Card>
          <EmptyState icon={ListChecks} title={tr("No action plan yet")}
            description={tr("Generate a response grounded in the latest scenario. Every action cites the calculated facts behind it.")}
            actions={<Button onClick={generate} disabled={generating}><Sparkles aria-hidden />{" "}{tr("Generate Response")}</Button>} />
        </Card>
      ) : (
        <PlanView plan={plan.data} eventId={eventId} onUpdate={(a) => plan.setData({ ...plan.data!, actions: plan.data!.actions.map((x) => (x.action_id === a.action_id ? a : x)) })} />
      )}
    </div>
  );
}

/** Tasks that carry out the production plan, so they wait for a manager to approve it. */
const NEEDS_PLAN_APPROVAL = new Set(["rebalance_lines", "bridge_buy", "switch_schedule"]);

type PlanApproval = { state: "approved" | "awaiting" | "none"; label: string | null };

function approvalOf(view: PlanningView | null): PlanApproval | null {
  if (!view) return null;
  const approved = view.plans.find((p) => p.status === "APPROVED");
  if (approved) return { state: "approved", label: approved.label };
  const proposed = view.plans.find((p) => p.status === "PROPOSED");
  return proposed ? { state: "awaiting", label: proposed.label } : { state: "none", label: null };
}

const slug = (d: string) => d.toLowerCase().replace(/[^a-z]+/g, "-").replace(/(^-|-$)/g, "");

function PlanView({ plan, eventId, onUpdate }: { plan: ActionPlan; eventId: string; onUpdate: (a: Action) => void }) {
  const tr = useT();
  const open = plan.actions.filter((a) => a.status !== "DONE").length;
  // Only the approval status is read here; this does not run or change anything.
  const planning = useLoad(() => api.planning(eventId), `planning|${eventId}`);
  const approval = approvalOf(planning.data);
  const present = DEPARTMENTS.filter((d) => plan.actions.some((a) => a.department === d.name));
  const [filter, setFilter] = useState<Department | null>(null);

  // A #engineering style hash opens on that department.
  useEffect(() => {
    const h = window.location.hash.slice(1);
    const d = present.find((x) => slug(x.name) === h);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (d) setFilter(d.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function choose(d: Department | null) {
    setFilter(d);
    history.replaceState(null, "", `${window.location.pathname}${window.location.search}${d ? `#${slug(d)}` : ""}`);
  }

  const shown = filter ? present.filter((d) => d.name === filter) : present;
  return (
    <>
      <Card className="fade-in px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <SourceBadge ai={plan.method === "gemini"} model={plan.model} />
          <GroundingBadge grounding={plan.grounding} />
          <Badge tone="neutral">{tr("Scenario: {0}", plan.scenario_name)}</Badge>
          <Badge tone="neutral">{tr("{0} of {1} open", open, plan.actions.length)}</Badge>
        </div>
        <p className="mt-3 max-w-4xl text-[15px] leading-relaxed text-text"><OriginalTag text={plan.summary} />{tr(plan.summary)}</p>
      </Card>

      <nav aria-label={tr("Departments")} className="sticky top-0 z-20 -mx-1 flex flex-wrap gap-1.5 border-b border-border bg-bg/95 px-1 py-2 backdrop-blur">
        <DeptChip label={tr("All")} count={plan.actions.length} open={open} active={!filter} onClick={() => choose(null)} />
        {present.map((d) => {
          const items = plan.actions.filter((a) => a.department === d.name);
          return <DeptChip key={d.name} icon={d.icon} label={tr(d.name)} count={items.length}
            open={items.filter((a) => a.status !== "DONE").length} active={filter === d.name} onClick={() => choose(d.name)} />;
        })}
      </nav>

      <div className={cn("grid gap-5", !filter && "lg:grid-cols-2")}>
        {shown.map((d) => {
          const items = plan.actions.filter((a) => a.department === d.name);
          return (
            <Card key={d.name} id={slug(d.name)} className="fade-in scroll-mt-16">
              <div className="flex items-center gap-2.5 border-b border-border px-5 py-3.5">
                <span className="grid size-8 place-items-center rounded-lg bg-primary-soft text-primary"><d.icon className="size-[18px]" aria-hidden /></span>
                <h2 className="text-[15px] font-semibold">{tr(d.name)}</h2>
                <span className="text-xs text-subtle">{tr("{0} action{1}", items.length, items.length > 1 ? "s" : "")}</span>
              </div>
              <ul className="divide-y divide-border">
                {items.map((a) => <ActionItem key={a.action_id} action={a} eventId={eventId} approval={approval} onUpdate={onUpdate} />)}
              </ul>
            </Card>
          );
        })}
      </div>
    </>
  );
}

function DeptChip({ icon: Icon, label, count, open, active, onClick }: {
  icon?: LucideIcon;
  label: string;
  count: number;
  open: number;
  active: boolean;
  onClick: () => void;
}) {
  const tr = useT();
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cn("inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors",
        active ? "border-primary/30 bg-primary-soft text-primary" : "border-border bg-surface text-muted hover:bg-surface-muted hover:text-text")}>
      {Icon && <Icon className="size-4" aria-hidden />}
      {tr(label)}
      <span className="num rounded-full bg-surface-muted px-1.5 text-[11px] text-text" title={tr("{0} open of {1}", open, count)}>{open}/{count}</span>
    </button>
  );
}

function ActionItem({ action, eventId, approval, onUpdate }: {
  action: Action;
  eventId: string;
  approval: PlanApproval | null;
  onUpdate: (a: Action) => void;
}) {
  const tr = useT();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function setStatus(status: ActionStatus) {
    setSaving(true);
    setError(null);
    try {
      onUpdate(await api.updateAction(action.action_id, { status }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }
  const done = action.status === "DONE";
  const planLink = `/planning?event=${encodeURIComponent(eventId)}#strategies`;
  const waits = NEEDS_PLAN_APPROVAL.has(action.rule) && approval && approval.state !== "approved";
  const isApproval = action.rule === "approve_replan";
  return (
    <li className={cn("px-5 py-4", done && "opacity-60")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 font-medium text-text"><User className="size-3.5" aria-hidden /> {tr(action.owner)}</span>
          <Badge tone={action.priority === "HIGH" ? "critical" : action.priority === "MEDIUM" ? "warning" : "neutral"}>
            {action.priority === "HIGH" ? tr("High priority") : action.priority === "MEDIUM" ? tr("Medium priority") : tr("Low priority")}
          </Badge>
        </div>
        <label className="sr-only" htmlFor={`status-${action.action_id}`}>{tr("Status for {0}", tr(action.title))}</label>
        <select id={`status-${action.action_id}`} value={action.status} disabled={saving}
          onChange={(e) => setStatus(e.target.value as ActionStatus)}
          className="h-9 shrink-0 rounded-lg border border-border-strong bg-surface px-2 text-[13px] font-medium text-text">
          {STATUS.map((s) => <option key={s.value} value={s.value}>{tr(s.label)}</option>)}
        </select>
      </div>

      <p className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-subtle">{tr("Next step")}</p>
      <h3 className={cn("mt-0.5 font-semibold text-text", done && "line-through")}>{tr(action.title)}</h3>

      {waits && (
        <p className="mt-2 inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-warning-soft px-2.5 py-1.5 text-xs text-warning">
          <Hourglass className="size-3.5" aria-hidden />
          {approval.state === "awaiting" ? tr("Waiting on production plan approval ({0} proposed)", approval.label) : tr("Waiting on a production plan to be proposed and approved")}
          <Link href={planLink} className="font-medium underline">{tr("Production Plan")}</Link>
        </p>
      )}
      {isApproval && approval && (
        <p className={cn("mt-2 inline-flex flex-wrap items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs",
          approval.state === "approved" ? "bg-success-soft text-success" : "bg-warning-soft text-warning")}>
          {approval.state === "approved" ? <CircleCheck className="size-3.5" aria-hidden /> : <Hourglass className="size-3.5" aria-hidden />}
          {approval.state === "approved" ? tr("Approved: {0}", approval.label) : approval.state === "awaiting" ? tr("Awaiting approval: {0}", approval.label) : tr("No plan proposed yet")}
          <span className="opacity-80">{tr("· decide on")}</span>
          <Link href={planLink} className="font-medium underline">{tr("Production Plan")}</Link>
        </p>
      )}

      {action.facts.length > 0 && (
        <div className="mt-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-subtle">{tr("Key facts")}</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {action.facts.map((f) => <span key={f} className="num rounded-md bg-surface-muted px-2 py-0.5 text-xs text-text">{tr(f)}</span>)}
          </div>
        </div>
      )}

      <details className="group mt-2.5">
        <summary className="cursor-pointer list-none text-xs font-medium text-primary hover:underline">
          <span className="group-open:hidden">{tr("Why this step")}</span><span className="hidden group-open:inline">{tr("Hide reasoning")}</span>
        </summary>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">{tr(action.reason)}</p>
        {action.related_products.length > 0 && <p className="mt-1 text-xs text-subtle">{tr("Products: {0}", action.related_products.join(", "))}</p>}
      </details>
      {error && <p role="alert" className="mt-2 text-xs text-critical">{tr(error)}</p>}
    </li>
  );
}

export default function ActionsPage() {
  const tr = useT();
  return (
    <Suspense fallback={<LoadingState label={tr("Loading actions…")} />}>
      <ActionsView />
    </Suspense>
  );
}
