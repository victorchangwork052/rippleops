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

import { Badge, Card, CardHeader, PageHeader } from "@/components/ui";

type Status = "LIVE" | "MOCK" | "PLANNED";

const STATUS: Record<Status, { label: string; tone: "success" | "warning" | "neutral"; icon: LucideIcon }> = {
  LIVE: { label: "Live", tone: "success", icon: CircleCheck },
  MOCK: { label: "Mock · interface ready", tone: "warning", icon: FlaskConical },
  PLANNED: { label: "Planned", tone: "neutral", icon: CircleDashed },
};

const CONNECTORS: { name: string; provides: string; status: Status }[] = [
  { name: "BigQuery", provides: "Business data: items, BOM, inventory, demand, prices, suppliers, work orders (18 tables).", status: "LIVE" },
  { name: "BigQuery Graph", provides: "Traces every BOM path from a part to the finished products.", status: "LIVE" },
  { name: "BigQuery AI.FORECAST", provides: "TimesFM demand forecast with an 80% interval.", status: "LIVE" },
  { name: "Gemini 3.8 Flash on Vertex AI", provides: "Notice extraction, the ten agents and the assistant, on the global endpoint.", status: "LIVE" },
  { name: "Google Search grounding", provides: "Public market news on the component, commodities and freight lanes.", status: "LIVE" },
  { name: "Firestore", provides: "Workspace state: events, agent runs, plans and approvals.", status: "LIVE" },
  { name: "Distributor catalog", provides: "Cross-references, stock and lead times from electronics distributors.", status: "MOCK" },
  { name: "Sanctions screening", provides: "Supplier checks against sanctions and export-control lists.", status: "MOCK" },
  { name: "Supplier news", provides: "Capacity, quality and financial-risk news per supplier.", status: "MOCK" },
  { name: "ERP", provides: "Item master, BOM, inventory, open orders and standard costs (e.g. SAP S/4HANA, Oracle).", status: "PLANNED" },
  { name: "PLM", provides: "Engineering BOM, approved alternates and change orders.", status: "PLANNED" },
  { name: "MES", provides: "Work orders, line capacity and actual output.", status: "PLANNED" },
];

const FLOW: { step: string; detail: string; status: Status }[] = [
  { step: "Source systems", detail: "ERP, PLM, MES and supplier portals stay the systems of record.", status: "PLANNED" },
  { step: "Ingest", detail: "Scheduled exports through Cloud Storage or BigQuery Data Transfer Service; Datastream for change data capture.", status: "PLANNED" },
  { step: "BigQuery in your project", detail: "One dataset per company in the 18-table schema. The demo dataset is seeded today.", status: "LIVE" },
  { step: "Typed tools, read-only", detail: "The API reads BigQuery with a read-only service account and calculates every figure.", status: "LIVE" },
  { step: "Agents", detail: "Gemini receives tool outputs only, never whole tables.", status: "LIVE" },
];

const IN_PLACE: { title: string; detail: string }[] = [
  { title: "Data stays in your Google Cloud project", detail: "BigQuery (US multi-region), Firestore and both Cloud Run services (us-central1) run in one project." },
  { title: "Least-privilege access", detail: "The API's service account can read BigQuery, call Vertex AI and write workspace state. It cannot change business data." },
  { title: "Gemini sees results, not tables", detail: "Agents work through typed tools. Prompts carry calculated summaries, not raw rows." },
  { title: "Not used to train models", detail: "Google does not use Vertex AI customer data to train or fine-tune models without permission." },
  { title: "Web search sends public topics only", detail: "Queries name the part, commodities and freight lanes. Prices, volumes and customers are never searched." },
  { title: "Signed-in, separated workspaces", detail: "Each password opens its own workspace. Only the web app can call the API, with a key kept in Secret Manager." },
  { title: "Audit trail", detail: "Plan approvals are recorded, and overriding the recommendation needs a written reason." },
];

const ROADMAP: { title: string; detail: string }[] = [
  { title: "Regional processing", detail: "Where data residency is required, move Gemini from the global endpoint to the US multi-region or a regional endpoint. It is one setting." },
  { title: "VPC Service Controls", detail: "A perimeter around BigQuery, Vertex AI and Firestore, so data cannot leave the project." },
  { title: "Customer-managed encryption keys", detail: "CMEK through Cloud KMS for BigQuery and Firestore." },
  { title: "Sensitive Data Protection", detail: "Mask prices and customer names before any text reaches a prompt." },
  { title: "Company sign-in and roles", detail: "SSO through the company identity provider, with IAM roles per department." },
  { title: "Model Armor", detail: "Screen uploaded notices for prompt injection before Gemini reads them." },
  { title: "One project per customer", detail: "Separate datasets, workspaces and keys for each company." },
];

function StatusBadge({ status }: { status: Status }) {
  const s = STATUS[status];
  return <Badge tone={s.tone}><s.icon aria-hidden /> {s.label}</Badge>;
}

export default function IntegrationsPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Integrations & Data Protection"
        description="How company data reaches RippleOps, which connectors are live, and how business data is protected." />

      <Card>
        <CardHeader icon={Plug} title="Connectors" description="Mock connectors sit behind the same interface a real API will implement." />
        <ul className="grid grid-cols-1 gap-3 p-5 md:grid-cols-2 xl:grid-cols-3">
          {CONNECTORS.map((c) => (
            <li key={c.name} className="flex min-w-0 flex-col gap-2 rounded-lg border border-border p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-text">{c.name}</p>
                <StatusBadge status={c.status} />
              </div>
              <p className="text-[13px] leading-snug text-muted">{c.provides}</p>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <CardHeader icon={Database} title="How data comes in" description="From the systems of record to the agents" />
        <ol className="grid grid-cols-1 gap-3 p-5 md:grid-cols-2 xl:grid-cols-5">
          {FLOW.map((f, i) => (
            <li key={f.step} className="relative flex min-w-0 flex-col gap-2 rounded-lg bg-surface-muted p-3.5">
              <div className="flex items-center gap-2">
                <span className="num grid size-6 shrink-0 place-items-center rounded-full bg-surface text-xs font-semibold text-text ring-1 ring-border">{i + 1}</span>
                <p className="text-sm font-semibold text-text">{f.step}</p>
              </div>
              <p className="text-[13px] leading-snug text-muted">{f.detail}</p>
              <div className="mt-auto"><StatusBadge status={f.status} /></div>
              {i < FLOW.length - 1 && (
                <ArrowRight aria-hidden className="absolute -right-3 top-1/2 hidden size-4 -translate-y-1/2 text-subtle xl:block" />
              )}
            </li>
          ))}
        </ol>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader icon={ShieldCheck} title="Data protection in place" description="What the deployed prototype does today" />
          <ul className="divide-y divide-border">
            {IN_PLACE.map((p) => (
              <li key={p.title} className="flex gap-3 px-5 py-3">
                <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text">{p.title}</p>
                  <p className="text-[13px] leading-snug text-muted">{p.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader icon={KeyRound} title="Data protection roadmap" description="For a production rollout at a manufacturer" />
          <ul className="divide-y divide-border">
            {ROADMAP.map((p) => (
              <li key={p.title} className="flex gap-3 px-5 py-3">
                <CircleDashed className="mt-0.5 size-4 shrink-0 text-subtle" aria-hidden />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text">{p.title}</p>
                  <p className="text-[13px] leading-snug text-muted">{p.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
