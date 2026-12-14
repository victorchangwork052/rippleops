"use client";

import { LoaderCircle, Sparkles } from "lucide-react";

import { GroundedText, SourceTags } from "@/components/grounded-text";
import { useT } from "@/lib/i18n";
import { api } from "@/lib/api";
import { useLoad } from "@/lib/use-load";

import { GroundingBadge, SourceBadge } from "./ai-badges";

/** Gemini's explanation of one product's calculated impact (deterministic text if Gemini is unavailable). */
export function AiExplanation({ eventId, productId }: { eventId: string; productId: string }) {
  const tr = useT();
  const res = useLoad(() => api.explain(eventId, productId), `${eventId}|${productId}`, { refetchOnReset: false });
  return (
    <div className="mt-3 rounded-lg border border-primary-border bg-primary-soft/40 p-3">
      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-primary">
        <Sparkles className="size-3.5" aria-hidden />{" "}{tr("Why this matters")}
      </p>
      {res.loading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted">
          <LoaderCircle className="size-4 animate-spin" aria-hidden />{" "}{tr("Explaining the calculated results…")}
        </p>
      ) : res.error || !res.data ? (
        <p className="text-sm text-muted">{tr("An explanation is not available right now. The calculated results above are unaffected.")}</p>
      ) : (
        <>
          <GroundedText text={res.data.text} references={res.data.grounding.references} className="text-sm leading-relaxed text-text" />
          <SourceTags references={res.data.grounding.references} className="mt-2" />
          <div className="mt-2 flex flex-wrap gap-1.5">
            <SourceBadge ai={res.data.method === "gemini"} model={res.data.model} />
            <GroundingBadge grounding={res.data.grounding} />
          </div>
        </>
      )}
    </div>
  );
}
