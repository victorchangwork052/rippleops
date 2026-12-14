"use client";

import { Bot, ListTree, Play, RotateCcw } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/ui";
import { AgentBoard, TOOL_LABEL } from "@/features/agents/agent-board";
import { AgentRunLive, ModeBadge } from "@/features/agents/agent-run-live";
import { GuardrailCounter, GuardrailLog } from "@/features/agents/guardrail-log";
import { RunInsights } from "@/features/agents/run-insights";
import { useT } from "@/lib/i18n";
import { api } from "@/lib/api";
import { NoEventSelected } from "@/components/event-gate";
import { SECTION_ANCHOR, SectionNav } from "@/components/section-nav";
import { useCurrentEvent } from "@/lib/current-event";
import { serviceName } from "@/lib/format";
import type { AgentStep, WorkflowRun } from "@/lib/types";
import { useLoad } from "@/lib/use-load";

const STEP_LABEL: Record<AgentStep["type"], string> = {
  run_started: "Run started",
  agent_started: "Agent started",
  tool_call: "Tool call",
  tool_result: "Tool result",
  agent_finished: "Agent finished",
  run_finished: "Run finished",
  guardrail: "Guardrail",
  error: "Error",
};

function AgentsPage() {
  const tr = useT();
  const params = useSearchParams();
  const { eventId: current, setEventId } = useCurrentEvent();
  const eventId = params.get("event") ?? current;
  const run = useLoad(eventId ? () => api.workflow(eventId) : null, eventId ?? "");
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (eventId && eventId !== current) setEventId(eventId);
  }, [eventId, current, setEventId]);

  const header = (
    <PageHeader title={tr("Agent Activity")}
      description={tr("How the AI agents worked through this change: which agent ran, which tool it called, and what it concluded.")}
      actions={eventId && run.data && !live && (
        <Button variant="secondary" onClick={() => setLive(true)}><RotateCcw aria-hidden />{" "}{tr("Run Agents Again")}</Button>
      )} />
  );
  if (!eventId) {
    return (
      <div className="space-y-6">{header}
        <NoEventSelected icon={Bot} description={tr("Analyze a change to see the agents at work.")} />
      </div>
    );
  }
  if (live) return <div className="space-y-6">{header}<AgentRunLive eventId={eventId} onFinished={(r) => run.setData(r)} /></div>;
  if (run.loading) return <div className="space-y-6">{header}<Card><LoadingState label={tr("Loading agent activity…")} /></Card></div>;
  if (run.error) return <div className="space-y-6">{header}<ErrorState message={run.error} /></div>;
  if (!run.data) {
    return (
      <div className="space-y-6">{header}
        <Card><EmptyState icon={Bot} title={tr("The agents have not run for this event")}
          description={tr("Run the change-response agents to trace the impact, evaluate sourcing and re-plan production.")}
          actions={<Button onClick={() => setLive(true)}><Play aria-hidden />{" "}{tr("Run Agents")}</Button>} /></Card>
      </div>
    );
  }
  return <div className="space-y-6">{header}<RunView run={run.data} /></div>;
}

function RunView({ run }: { run: WorkflowRun }) {
  const tr = useT();
  const tools = run.steps.filter((s) => s.type === "tool_call").length;
  const agents = new Set(run.steps.filter((s) => s.type === "agent_started").map((s) => s.agent)).size;
  return (
    <>
      <Card className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
        <span className="text-xs font-semibold uppercase tracking-wide text-subtle">{tr("Current run")}</span>
        <ModeBadge mode={run.mode} model={run.model} />
        {run.model_location && <Badge tone="neutral" title={tr("Model endpoint location")}>{run.model_location === "global" ? tr("Global endpoint") : run.model_location}</Badge>}
        <Badge tone={run.status === "COMPLETED" ? "success" : run.status === "FAILED" ? "critical" : "warning"}>{tr(`${run.status[0]}${run.status.slice(1).toLowerCase()}`)}</Badge>
        <span className="num text-sm text-muted">{tr("{0} · {1} agents and groups · {2} tool calls{3}", run.run_id, agents, tools, run.duration_ms != null ? ` · ${(run.duration_ms / 1000).toFixed(1)} s` : "")}</span>
        <GuardrailCounter checked={run.figures_checked} replaced={run.guardrail_events?.length ?? 0} />
        <span className="w-full text-xs text-subtle">
          {tr("Everything on this page is from this run only{0}. Benchmark timings quoted elsewhere are separate measurements.", tr(", started {0}", new Date(run.started_at).toLocaleString(tr.lang === "zh" ? "zh-TW" : "en-US", { dateStyle: "medium", timeStyle: "short" })))}
        </span>
        {run.notice && <span className="w-full text-xs text-subtle">{tr(serviceName(run.notice))}</span>}
      </Card>
      <SectionNav sections={[
        { id: "guardrail-log", label: tr("Guardrail log") },
        { id: "agent-board", label: tr("Agent board") },
        { id: "run-insights", label: tr("Run insights") },
        { id: "step-timeline", label: tr("Step timeline") },
      ]} />
      <div id="guardrail-log" className={SECTION_ANCHOR}><GuardrailLog events={run.guardrail_events ?? []} checked={run.figures_checked}
        labels={Object.fromEntries(run.findings.map((f) => [f.agent, f.label]))} /></div>
      <div id="agent-board" className={SECTION_ANCHOR}><AgentBoard tree={run.tree} steps={run.steps} findings={run.findings} /></div>
      <div id="run-insights" className={SECTION_ANCHOR}><RunInsights run={run} /></div>
      <Card id="step-timeline" className={SECTION_ANCHOR}>
        <CardHeader icon={ListTree} title={tr("Step timeline")} description={tr("Every agent and tool step, in order")} />
        <div className="max-h-[480px] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface-muted text-left text-xs font-medium text-muted">
              <tr><th className="px-5 py-2">{tr("Time")}</th><th className="px-3 py-2">{tr("Step")}</th><th className="px-3 py-2">{tr("Agent")}</th><th className="px-5 py-2">{tr("Detail")}</th></tr>
            </thead>
            <tbody>
              {run.steps.map((s) => (
                <tr key={s.seq} className="border-t border-border align-top">
                  <td className="num px-5 py-2 text-xs text-subtle">{(s.at_ms / 1000).toFixed(2)} s</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-muted">{tr(STEP_LABEL[s.type])}</td>
                  <td className="px-3 py-2 text-xs font-medium text-text">{s.agent ?? ""}</td>
                  <td className="px-5 py-2 text-xs text-text">
                    {s.tool && <span className="font-medium">{tr(TOOL_LABEL[s.tool] ?? s.tool)}</span>}
                    {s.args && Object.keys(s.args).length > 0 && <code className="ml-1.5 rounded bg-surface-muted px-1 text-[11px] text-muted">{JSON.stringify(s.args)}</code>}
                    {s.summary && <span className="num ml-1.5 text-muted">{tr(s.summary)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

export default function Page() {
  const tr = useT();
  return (
    <Suspense fallback={<LoadingState label={tr("Loading agent activity…")} />}>
      <AgentsPage />
    </Suspense>
  );
}
