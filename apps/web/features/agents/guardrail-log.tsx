"use client";

import { ArrowRight, ShieldAlert, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";

import { Badge, Card, CardHeader } from "@/components/ui";
import type { GuardrailEvent } from "@/lib/types";
import { cn } from "@/lib/utils";

/** `text` with every unverified figure highlighted in the warning colour. */
function highlight(text: string, values: string[]): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let key = 0;
  while (rest) {
    const hits = values.map((v) => ({ v, i: rest.indexOf(v) })).filter((h) => h.i >= 0);
    if (!hits.length) break;
    const { v, i } = hits.reduce((a, b) => (b.i < a.i ? b : a));
    if (i > 0) out.push(rest.slice(0, i));
    out.push(<mark key={key++} className="rounded-sm bg-warning-soft px-0.5 font-semibold text-warning ring-1 ring-warning-border">{v}</mark>);
    rest = rest.slice(i + v.length);
  }
  if (rest) out.push(rest);
  return out;
}

/** "N figures checked · M replaced" for the Agents page header. */
export function GuardrailCounter({ checked, replaced }: { checked?: number | null; replaced: number }) {
  return (
    <span className="num flex items-center gap-1.5 whitespace-nowrap text-sm text-muted">
      {replaced ? <ShieldAlert className="size-4 text-warning" aria-hidden /> : <ShieldCheck className="size-4 text-success" aria-hidden />}
      {checked != null ? `${checked.toLocaleString("en-US")} figures checked · ` : ""}{replaced} replaced
    </span>
  );
}

/** Each time the grounding guardrail caught a figure no tool returned, and what replaced the text. */
export function GuardrailLog({ events, checked, labels, pending = false }: {
  events: GuardrailEvent[];
  checked?: number | null;
  labels: Record<string, string>;
  pending?: boolean;
}) {
  return (
    <Card className={cn(events.length > 0 && "border-warning-border")}>
      <CardHeader icon={events.length ? ShieldAlert : ShieldCheck} title="Guardrail log"
        description="Every figure an agent writes is checked against its tool outputs before anyone sees it."
        action={<GuardrailCounter checked={checked} replaced={events.length} />} />
      {events.length === 0 ? (
        <div className="flex items-center gap-2.5 px-5 py-4 text-sm text-text">
          <ShieldCheck className="size-5 shrink-0 text-success" aria-hidden />
          {pending ? "Checking figures as the agents write…"
            : `All figures verified against tool outputs${checked != null ? ` (${checked.toLocaleString("en-US")} checked)` : ""}.`}
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {events.map((e, i) => (
            <li key={`${e.agent}-${e.at_ms}-${i}`} className="fade-in px-5 py-4">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-text">{labels[e.agent] ?? e.agent}</span>
                <Badge tone="warning">Caught {e.unverified_values.join(", ")}</Badge>
                <span className="num text-xs text-subtle">at {(e.at_ms / 1000).toFixed(1)} s</span>
              </div>
              <div className="grid items-start gap-3 md:grid-cols-[1fr_auto_1fr]">
                <div>
                  <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Agent wrote</p>
                  <p className="text-sm leading-relaxed text-muted line-through decoration-warning/40">{highlight(e.original_text, e.unverified_values)}</p>
                </div>
                <ArrowRight className="hidden size-5 self-center text-subtle md:block" aria-label="replaced with" />
                <div>
                  <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Shown instead (calculated)</p>
                  <p className="text-sm leading-relaxed text-text">{e.replacement_text}</p>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
