"use client";

import type { LucideIcon } from "lucide-react";
import { History } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useId, useState } from "react";

import { Button, Card, EmptyState, ErrorState, LoadingState, buttonVariants } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { api } from "@/lib/api";
import { useCurrentEvent } from "@/lib/current-event";
import { date } from "@/lib/format";
import { useLoad } from "@/lib/use-load";

/**
 * Shown on an event-scoped page when no event is selected. Picks up an event that is
 * already analyzed instead of asking the user to start over; nothing is created or run here.
 */
export function NoEventSelected({ icon, description }: { icon: LucideIcon; description: string }) {
  const tr = useT();
  const router = useRouter();
  const pathname = usePathname();
  const { setEventId, ready } = useCurrentEvent();
  const events = useLoad(() => api.events(), "events");
  const analyzed = (events.data ?? []).filter((e) => e.latest_analysis_id);
  const [picked, setPicked] = useState("");
  const id = useId();

  function open(eventId: string) {
    setEventId(eventId);
    router.replace(`${pathname}?event=${encodeURIComponent(eventId)}`);
  }

  if (!ready || events.loading) return <Card><LoadingState label={tr("Looking for analyzed events…")} /></Card>;
  if (events.error) {
    return <ErrorState title={tr("We couldn't load your events")} message={events.error}
      action={<Button variant="secondary" size="sm" onClick={events.reload}>{tr("Try again")}</Button>} />;
  }
  if (!analyzed.length) {
    return (
      <Card>
        <EmptyState icon={icon} title={tr("No analyzed change events yet")} description={description}
          actions={<Link href="/events/new" className={buttonVariants()}>{tr("Analyze a Change")}</Link>} />
      </Card>
    );
  }

  const latest = analyzed[0];
  const choice = picked || latest.event_id;
  return (
    <Card>
      <EmptyState icon={icon} title={tr("Choose a change event")}
        description={tr("Pick up an analysis that already exists. Opening one does not re-run anything.")}
        actions={
          <div className="flex w-full max-w-md flex-col items-stretch gap-3">
            <Button onClick={() => open(latest.event_id)}>
              <History aria-hidden />{" "}{tr("Open latest analysis · {0}", latest.event_id)}
            </Button>
            {analyzed.length > 1 && (
              <div className="flex items-center gap-2">
                <label htmlFor={id} className="sr-only">{tr("Analyzed change event")}</label>
                <select id={id} value={choice} onChange={(e) => setPicked(e.target.value)}
                  className="h-10 min-w-0 flex-1 rounded-lg border border-border-strong bg-surface px-2 text-sm text-text">
                  {analyzed.map((e) => (
                    <option key={e.event_id} value={e.event_id}>{e.event_id} · {tr(e.title)} · {tr(date(e.event_date))}</option>
                  ))}
                </select>
                <Button variant="secondary" onClick={() => open(choice)}>{tr("Open")}</Button>
              </div>
            )}
          </div>
        } />
    </Card>
  );
}
