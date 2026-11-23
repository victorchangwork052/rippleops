"use client";

import { useId } from "react";

import { Badge } from "@/components/ui";
import type { NumberReference, SourceKind } from "@/lib/types";
import { cn } from "@/lib/utils";

const KIND: Record<SourceKind, { tag: string; origin: string }> = {
  CALCULATED: { tag: "Calculated", origin: "Calculated by a deterministic tool" },
  NOTICE: { tag: "Notice text", origin: "Stated in the supplier notice" },
  WEB: { tag: "Web source", origin: "Cited by Google Search grounding" },
  FIXTURE: { tag: "Demo fixture", origin: "Fictional demo data" },
};
const KIND_ORDER: SourceKind[] = ["CALCULATED", "NOTICE", "WEB", "FIXTURE"];

type Segment = string | NumberReference;

/** Split `text` around each referenced number, in order of appearance. */
function segments(text: string, refs: NumberReference[]): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  for (const ref of refs) {
    const i = text.indexOf(ref.raw, at);
    if (i < 0) continue;
    if (i > at) out.push(text.slice(at, i));
    out.push(ref);
    at = i + ref.raw.length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

function formatValue(v: number): string {
  return Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { maximumFractionDigits: 4 });
}

function NumberChip({ reference }: { reference: NumberReference }) {
  const id = useId();
  const s = reference.source;
  const verified = reference.status === "VERIFIED" && s;
  return (
    <span className="group relative inline-block">
      <span tabIndex={0} aria-describedby={id}
        className={cn("cursor-help rounded-sm underline decoration-dotted decoration-[1.5px] underline-offset-[3px] outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
          verified ? "decoration-primary" : "decoration-warning")}>
        {reference.raw}
      </span>
      <span id={id} role="tooltip"
        className="pointer-events-none absolute bottom-full left-0 z-30 mb-1.5 hidden w-64 max-w-[80vw] rounded-xl border border-border bg-surface p-3 text-left text-xs leading-snug shadow-[0_4px_12px_rgba(16,24,40,0.08)] group-focus-within:block group-hover:block">
        {verified ? (
          <>
            <span className="num block text-sm font-semibold text-text">{formatValue(reference.value)}</span>
            <span className="mt-1 block text-muted">{s.label} · <code className="text-[11px]">{s.tool}</code></span>
            <span className="mt-0.5 block break-all font-mono text-[11px] text-subtle">{s.path}</span>
            <span className="mt-1.5 block text-subtle">{KIND[s.kind].origin}</span>
          </>
        ) : (
          <span className="block text-warning">Not found in any tool output</span>
        )}
      </span>
    </span>
  );
}

/** AI text with each figure linked to the tool output it came from. */
export function GroundedText({ text, references, className }: {
  text: string;
  references?: NumberReference[] | null;
  className?: string;
}) {
  const refs = references ?? [];
  return (
    <p className={className}>
      {segments(text, refs).map((seg, i) => (typeof seg === "string" ? seg : <NumberChip key={i} reference={seg} />))}
    </p>
  );
}

/** Compact row of the source kinds a text used: Calculated · Notice text · Web source · Demo fixture. */
export function SourceTags({ references, className }: { references?: NumberReference[] | null; className?: string }) {
  const used = new Set((references ?? []).flatMap((r) => (r.source ? [r.source.kind] : [])));
  if (!used.size) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)} aria-label="Sources of the figures">
      <span className="text-[11px] text-subtle">Sources:</span>
      {KIND_ORDER.filter((k) => used.has(k)).map((k) => (
        <Badge key={k} tone={k === "CALCULATED" ? "primary" : "neutral"} className="text-[11px]">{KIND[k].tag}</Badge>
      ))}
    </div>
  );
}
