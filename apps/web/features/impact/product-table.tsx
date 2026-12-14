"use client";

import { ApprovalBadge, RiskBadge } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { days, money, moneyCompact, pct } from "@/lib/format";
import type { ProductImpact } from "@/lib/types";
import { cn } from "@/lib/utils";

export function ProductTable({ products, partId, selectedId, onSelect, threshold }: {
  products: ProductImpact[];
  partId: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  threshold: number;
}) {
  const tr = useT();
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[960px] text-sm">
        <caption className="sr-only">{tr("Finished products that use {0}, sorted by risk", partId)}</caption>
        <thead>
          <tr className="border-b border-border bg-surface-muted text-left text-xs font-medium text-subtle">
            <th scope="col" className="px-5 py-2.5 font-medium">{tr("Product")}</th>
            <th scope="col" className="px-3 py-2.5 text-right font-medium">{tr("Usage per unit")}</th>
            <th scope="col" className="px-3 py-2.5 text-right font-medium">{tr("Unit cost")}</th>
            <th scope="col" className="px-3 py-2.5 text-right font-medium">{tr("Gross margin")}</th>
            <th scope="col" className="px-3 py-2.5 text-right font-medium">{tr("Revenue exposure")}</th>
            <th scope="col" className="px-3 py-2.5 text-right font-medium">{tr("Coverage")}</th>
            <th scope="col" className="px-3 py-2.5 font-medium">{tr("Alternative")}</th>
            <th scope="col" className="px-5 py-2.5 font-medium">{tr("Risk")}</th>
          </tr>
        </thead>
        <tbody>
          {products.map((p) => (
            <tr
              key={p.product_id}
              onClick={() => onSelect(p.product_id)}
              className={cn("cursor-pointer border-b border-border last:border-0 hover:bg-surface-muted",
                selectedId === p.product_id && "bg-primary-soft hover:bg-primary-soft")}
            >
              <td className="px-5 py-2.5">
                <button type="button" className="text-left" onClick={(e) => { e.stopPropagation(); onSelect(p.product_id); }}
                  aria-label={tr("Show details for {0} {1}", p.product_id, p.name)}>
                  <span className="font-semibold text-text">{p.product_id}</span>{" "}
                  <span className="text-text">{p.name}</span>
                  <span className="block text-xs text-subtle">{p.product_family}</span>
                </button>
              </td>
              <td className="num px-3 py-2.5 text-right">
                <span className="font-semibold">{p.effective_component_qty}×</span>
                <span className="block text-xs text-subtle">{tr("{0} path{1}", p.paths_to_component, p.paths_to_component > 1 ? "s" : "")}</span>
              </td>
              <td className="num px-3 py-2.5 text-right">{money(p.unit_cost)}</td>
              <td className={cn("num px-3 py-2.5 text-right", p.current_margin < threshold + 0.02 && "font-semibold text-high")}>
                {pct(p.current_margin)}
              </td>
              <td className="num px-3 py-2.5 text-right">{moneyCompact(p.revenue_exposure)}</td>
              <td className="num px-3 py-2.5 text-right">{tr(days(p.inventory_coverage_days))}</td>
              <td className="px-3 py-2.5"><ApprovalBadge status={p.alternative?.approval_status} /></td>
              <td className="px-5 py-2.5"><RiskBadge level={p.risk_level} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
