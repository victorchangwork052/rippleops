"use client";

import { Gauge } from "lucide-react";

import { Card, CardHeader } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { qty } from "@/lib/format";
import type { AgentNode, AgentUsage, WorkflowRun } from "@/lib/types";

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const tokens = (n: number) => (n >= 10_000 ? `${(n / 1000).toFixed(1)}K` : qty(n));

function llmAgents(node: AgentNode): AgentNode[] {
  return node.kind === "llm" ? [node] : node.children.flatMap(llmAgents);
}

interface Row {
  name: string;
  label: string;
  start: number;
  end: number;
  tools: number;
  usage?: AgentUsage;
}

function rows(run: WorkflowRun): Row[] {
  return llmAgents(run.tree).flatMap((a) => {
    const started = run.steps.find((s) => s.type === "agent_started" && s.agent === a.name);
    const finished = run.steps.find((s) => s.type === "agent_finished" && s.agent === a.name);
    if (!started || !finished) return [];
    const tools = run.steps.filter((s) => s.type === "tool_call" && s.agent === a.name).length;
    return [{ name: a.name, label: a.label, start: started.at_ms, end: finished.at_ms, tools, usage: run.usage?.[a.name] }];
  });
}

/** Where a run's time and tokens went: one timeline bar per agent, so parallel work shows as overlap. */
export function RunInsights({ run }: { run: WorkflowRun }) {
  const tr = useT();
  const list = rows(run);
  if (!list.length) return null;
  const total = run.duration_ms ?? Math.max(...list.map((r) => r.end));
  const usage = Object.values(run.usage ?? {});
  const sum = (k: keyof AgentUsage) => usage.reduce((n, u) => n + u[k], 0);
  const gemini = run.mode === "adk_gemini" && usage.length > 0;
  const busy = list.reduce((n, r) => n + (r.end - r.start), 0);

  const stats: { label: string; value: string; note?: string }[] = [
    { label: tr("Model"), value: run.model ?? tr("Calculated run"), note: run.model_location ? tr("{0} endpoint", run.model_location) : tr("no model calls") },
    {
      label: tr("Wall-clock time"), value: seconds(total),
      note: busy > total * 1.05 ? `${seconds(busy)} of agent work, overlapped by parallel agents` : undefined,
    },
    { label: tr("Model calls"), value: gemini ? qty(sum("model_calls")) : "—" },
    {
      label: tr("Tokens"), value: gemini ? tokens(sum("input_tokens") + sum("output_tokens") + sum("thinking_tokens")) : "—",
      note: gemini ? `${tokens(sum("input_tokens"))} in · ${tokens(sum("output_tokens"))} out · ${tokens(sum("thinking_tokens"))} thinking` : undefined,
    },
    { label: tr("Figures checked"), value: qty(run.figures_checked ?? 0), note: tr("{0} replaced by the guardrail", qty(run.guardrail_events?.length ?? 0)) },
  ];

  return (
    <Card>
      <CardHeader icon={Gauge} title={tr("Run insights")} description={tr("Where this run spent its time and tokens, per agent. Token counts are reported by the model API for this run; this is not billing data and no cost is estimated here.")} />
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-b border-border px-5 py-4 lg:grid-cols-5">
        {stats.map((s) => (
          <div key={s.label} className="min-w-0">
            <dt className="text-xs font-medium text-muted">{tr(s.label)}</dt>
            <dd className="num mt-0.5 truncate text-[15px] font-semibold text-text" title={s.value}>{s.value}</dd>
            {s.note && <dd className="num text-[11px] leading-snug text-subtle">{tr(s.note)}</dd>}
          </div>
        ))}
      </dl>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <caption className="sr-only">{tr("Time, tool calls and tokens per agent")}</caption>
          <thead className="bg-surface-muted text-left text-xs font-medium text-muted">
            <tr>
              <th scope="col" className="w-44 px-5 py-2">{tr("Agent")}</th>
              <th scope="col" className="px-3 py-2">{tr("Timeline")}{" "}<span className="font-normal text-subtle">(0 – {seconds(total)})</span></th>
              <th scope="col" className="w-20 px-3 py-2 text-right">{tr("Time")}</th>
              <th scope="col" className="w-20 px-3 py-2 text-right">{tr("Tools")}</th>
              <th scope="col" className="w-24 px-5 py-2 text-right">{tr("Tokens")}</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => {
              const left = (r.start / total) * 100;
              const width = Math.max(((r.end - r.start) / total) * 100, 0.6);
              const t = r.usage ? r.usage.input_tokens + r.usage.output_tokens + r.usage.thinking_tokens : null;
              return (
                <tr key={r.name} className="border-t border-border">
                  <th scope="row" className="truncate px-5 py-2 text-left text-xs font-medium text-text">{tr(r.label)}</th>
                  <td className="px-3 py-2">
                    <div className="relative h-2 rounded-full bg-surface-muted" aria-hidden>
                      <div className="absolute inset-y-0 rounded-full bg-primary" style={{ left: `${left}%`, width: `${width}%` }} />
                    </div>
                    <span className="sr-only">{tr("from {0} to {1}", seconds(r.start), seconds(r.end))}</span>
                  </td>
                  <td className="num px-3 py-2 text-right text-xs text-text">{seconds(r.end - r.start)}</td>
                  <td className="num px-3 py-2 text-right text-xs text-text">{r.tools}</td>
                  <td className="num px-5 py-2 text-right text-xs text-text"
                    title={r.usage ? tr("{0} calls · {1} in · {2} out · {3} thinking", qty(r.usage.model_calls), qty(r.usage.input_tokens), qty(r.usage.output_tokens), qty(r.usage.thinking_tokens)) : undefined}>
                    {t != null ? tokens(t) : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
