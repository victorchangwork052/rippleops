import { CircleCheck, Sparkles, TriangleAlert } from "lucide-react";

import { Badge } from "@/components/ui";
import { useT } from "@/lib/i18n";
import type { Grounding } from "@/lib/types";

export function SourceBadge({ ai, model }: { ai: boolean; model?: string | null }) {
  const tr = useT();
  return ai ? (
    <Badge tone="primary" title={model ?? undefined}><Sparkles aria-hidden />{" "}{tr("AI generated")}</Badge>
  ) : (
    <Badge tone="neutral">{tr("Calculated summary")}</Badge>
  );
}

/** Shows whether every figure in the text matches a calculated result. */
export function GroundingBadge({ grounding }: { grounding: Grounding }) {
  const tr = useT();
  return grounding.verified ? (
    <Badge tone="success"><CircleCheck aria-hidden />{" "}{tr("Figures match calculated results")}</Badge>
  ) : (
    <Badge tone="warning" title={grounding.unverified_values.join(", ")}>
      <TriangleAlert aria-hidden />{" "}{tr("Unverified figures: {0}", grounding.unverified_values.join(", "))}
    </Badge>
  );
}
