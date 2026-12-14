"use client";

import { ArrowRight, Plus, Radio } from "lucide-react";
import Link from "next/link";

import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader, buttonVariants } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { useCurrentEvent } from "@/lib/current-event";
import { api } from "@/lib/api";
import { EVENT_TYPE_LABEL, date } from "@/lib/format";
import { useLoad } from "@/lib/use-load";

const SOURCE_LABEL = { seed: "Monitoring feed", demo: "Demo notice", upload: "Uploaded notice", manual: "Manual entry" };

export default function EventsPage() {
  const tr = useT();
  const events = useLoad(() => api.events(), "events");
  const { setEventId } = useCurrentEvent();

  return (
    <div className="space-y-6">
      <PageHeader title={tr("Events")} description={tr("Business changes reported by suppliers, markets and logistics partners.")}
        actions={<Link href="/events/new" className={buttonVariants()}><Plus aria-hidden />{" "}{tr("Analyze a Change")}</Link>} />
      <Card>
        {events.loading ? (
          <LoadingState label={tr("Loading events…")} />
        ) : events.error ? (
          <div className="p-4"><ErrorState message={events.error} /></div>
        ) : !events.data?.length ? (
          <EmptyState icon={Radio} title={tr("No change events yet")}
            description={tr("Upload a supplier notice or load the demo scenario to see how RippleOps maps business impact.")} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <caption className="sr-only">{tr("Change events")}</caption>
              <thead>
                <tr className="border-b border-border bg-surface-muted text-left text-xs text-subtle">
                  <th scope="col" className="px-5 py-2.5 font-medium">{tr("Event")}</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">{tr("Type")}</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">{tr("Supplier")}</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">{tr("Source")}</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">{tr("Date")}</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">{tr("Status")}</th>
                  <th scope="col" className="px-5 py-2.5"><span className="sr-only">{tr("Open")}</span></th>
                </tr>
              </thead>
              <tbody>
                {events.data.map((e) => (
                  <tr key={e.event_id} className="border-b border-border last:border-0">
                    <td className="px-5 py-3">
                      <p className="font-semibold text-text">{tr(e.title)}</p>
                      <p className="line-clamp-1 max-w-md text-xs text-subtle">{e.event_id} · {tr(e.summary)}</p>
                    </td>
                    <td className="px-3 py-3 text-muted">{tr(EVENT_TYPE_LABEL[e.event_type])}</td>
                    <td className="px-3 py-3 text-muted">{e.supplier_name ?? "—"}</td>
                    <td className="px-3 py-3 text-muted">{tr(SOURCE_LABEL[e.source])}</td>
                    <td className="px-3 py-3 text-muted">{tr(date(e.event_date))}</td>
                    <td className="px-3 py-3">
                      <Badge tone={e.status === "ANALYZED" ? "primary" : e.status === "NEW" ? "warning" : "neutral"}>
                        {e.status === "ANALYZED" ? tr("Analyzed") : e.status === "NEW" ? tr("New") : tr("Monitoring")}
                      </Badge>
                    </td>
                    <td className="px-5 py-3 text-right">
                      {e.analyzable ? (
                        <Link href={`/analysis?event=${e.event_id}`} onClick={() => setEventId(e.event_id)}
                          className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                          {e.status === "ANALYZED" ? tr("Open analysis") : tr("Analyze Impact")} <ArrowRight className="size-4" aria-hidden />
                        </Link>
                      ) : (
                        <span className="text-xs text-subtle">{tr("Model in Scenario Simulator")}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
