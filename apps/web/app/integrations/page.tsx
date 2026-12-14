import {
  ArrowRight,
  CircleCheck,
  CircleDashed,
  Database,
  FlaskConical,
  KeyRound,
  Plug,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";

import { Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { CLOUDS, type CloudKey, type Status } from "@/features/integrations/clouds";
import { getT } from "@/lib/i18n/server";
import { cn } from "@/lib/utils";

const STATUS: Record<Status, { label: string; tone: "success" | "warning" | "neutral"; icon: LucideIcon }> = {
  LIVE: { label: "Live", tone: "success", icon: CircleCheck },
  MOCK: { label: "Mock · interface ready", tone: "warning", icon: FlaskConical },
  PLANNED: { label: "Planned", tone: "neutral", icon: CircleDashed },
};

async function StatusBadge({ status }: { status: Status }) {
  const tr = await getT();
  const s = STATUS[status];
  return <Badge tone={s.tone}><s.icon aria-hidden /> {tr(s.label)}</Badge>;
}

const CLOUD_TABS: { key: CloudKey; label: string }[] = [
  { key: "gcp", label: "Google Cloud" },
  { key: "azure", label: "Microsoft Azure" },
];

/** Links, so the chosen view can be shared: /integrations?cloud=azure. It only changes this page. */
async function CloudSwitch({ cloud }: { cloud: CloudKey }) {
  const tr = await getT();
  return (
    <nav aria-label={tr("Cloud platform")} className="inline-flex rounded-lg border border-border bg-surface p-1">
      {CLOUD_TABS.map((t) => (
        <Link key={t.key} href={t.key === "gcp" ? "/integrations" : `/integrations?cloud=${t.key}`} scroll={false} replace
          aria-current={cloud === t.key ? "page" : undefined}
          className={cn("inline-flex h-9 items-center whitespace-nowrap rounded-md px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary",
            cloud === t.key ? "bg-primary-soft text-primary" : "text-muted hover:text-text")}>
          {tr(t.label)}
        </Link>
      ))}
    </nav>
  );
}

export default async function IntegrationsPage({ searchParams }: {
  searchParams: Promise<{ cloud?: string | string[] }>;
}) {
  const tr = await getT();
  const cloud: CloudKey = (await searchParams).cloud === "azure" ? "azure" : "gcp";
  const design = cloud === "azure";
  const { connectors, flow, controls, roadmap } = CLOUDS[cloud];
  return (
    <div className="space-y-6">
      <PageHeader title={tr("Integrations & Data Protection")}
        description={tr("How company data reaches RippleOps, which connectors are live, and how business data is protected.")}
        actions={<CloudSwitch cloud={cloud} />} />

      {design && (
        <Card className="flex gap-3 px-5 py-4">
          <CircleDashed className="mt-0.5 size-4 shrink-0 text-subtle" aria-hidden />
          <div>
            <p className="text-sm font-semibold text-text">{tr("Azure deployment design")}</p>
            <p className="text-[13px] leading-snug text-muted">
              {tr("How RippleOps would run in your Azure environment. This demo runs on Google Cloud; the Azure services below are planned, not deployed.")}
            </p>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader icon={Plug} title={tr("Connectors")} description={tr("Mock connectors sit behind the same interface a real API will implement.")} />
        <ul className="grid grid-cols-1 gap-3 p-5 md:grid-cols-2 xl:grid-cols-3">
          {connectors.map((c) => (
            <li key={c.name} className="flex min-w-0 flex-col gap-2 rounded-lg border border-border p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-text">{tr(c.name)}</p>
                <StatusBadge status={c.status} />
              </div>
              <p className="text-[13px] leading-snug text-muted">{tr(c.provides)}</p>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <CardHeader icon={Database} title={tr("How data comes in")} description={tr("From the systems of record to the agents")} />
        <ol className="grid grid-cols-1 gap-3 p-5 md:grid-cols-2 xl:grid-cols-5">
          {flow.map((f, i) => (
            <li key={f.step} className="relative flex min-w-0 flex-col gap-2 rounded-lg bg-surface-muted p-3.5">
              <div className="flex items-center gap-2">
                <span className="num grid size-6 shrink-0 place-items-center rounded-full bg-surface text-xs font-semibold text-text ring-1 ring-border">{i + 1}</span>
                <p className="text-sm font-semibold text-text">{tr(f.step)}</p>
              </div>
              <p className="text-[13px] leading-snug text-muted">{tr(f.detail)}</p>
              <div className="mt-auto"><StatusBadge status={f.status} /></div>
              {i < flow.length - 1 && (
                <ArrowRight aria-hidden className="absolute -right-3 top-1/2 hidden size-4 -translate-y-1/2 text-subtle xl:block" />
              )}
            </li>
          ))}
        </ol>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader icon={ShieldCheck} title={design ? tr("Data protection design") : tr("Data protection in place")}
            description={design ? tr("How the same controls would work on Azure") : tr("What the deployed prototype does today")} />
          <ul className="divide-y divide-border">
            {controls.map((p) => (
              <li key={p.title} className="flex gap-3 px-5 py-3">
                {design
                  ? <CircleDashed className="mt-0.5 size-4 shrink-0 text-subtle" aria-hidden />
                  : <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />}
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text">{tr(p.title)}</p>
                  <p className="text-[13px] leading-snug text-muted">{tr(p.detail)}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader icon={KeyRound} title={tr("Data protection roadmap")} description={tr("For a production rollout at a manufacturer")} />
          <ul className="divide-y divide-border">
            {roadmap.map((p) => (
              <li key={p.title} className="flex gap-3 px-5 py-3">
                <CircleDashed className="mt-0.5 size-4 shrink-0 text-subtle" aria-hidden />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text">{tr(p.title)}</p>
                  <p className="text-[13px] leading-snug text-muted">{tr(p.detail)}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
