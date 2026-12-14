/**
 * What the Integrations page shows per cloud. The product runs on Google Cloud; the Azure
 * entries are a deployment design, so none of them may be LIVE until it is really deployed.
 */
export type Status = "LIVE" | "MOCK" | "PLANNED";
export type CloudKey = "gcp" | "azure";

interface Point { title: string; detail: string }

interface Cloud {
  connectors: { name: string; provides: string; status: Status }[];
  flow: { step: string; detail: string; status: Status }[];
  controls: Point[];
  roadmap: Point[];
}

/** Connectors that do not depend on the cloud. */
const SHARED_CONNECTORS: Cloud["connectors"] = [
  { name: "Distributor catalog", provides: "Cross-references, stock and lead times from electronics distributors.", status: "MOCK" },
  { name: "Sanctions screening", provides: "Supplier checks against sanctions and export-control lists.", status: "MOCK" },
  { name: "Supplier news", provides: "Capacity, quality and financial-risk news per supplier.", status: "MOCK" },
  { name: "ERP", provides: "Item master, BOM, inventory, open orders and standard costs (e.g. SAP S/4HANA, Oracle).", status: "PLANNED" },
  { name: "PLM", provides: "Engineering BOM, approved alternates and change orders.", status: "PLANNED" },
  { name: "MES", provides: "Work orders, line capacity and actual output.", status: "PLANNED" },
];

export const CLOUDS: Record<CloudKey, Cloud> = {
  gcp: {
    connectors: [
      { name: "BigQuery", provides: "Business data: items, BOM, inventory, demand, prices, suppliers, work orders (18 tables).", status: "LIVE" },
      { name: "BigQuery Graph", provides: "Traces every BOM path from a part to the finished products.", status: "LIVE" },
      { name: "BigQuery AI.FORECAST", provides: "TimesFM demand forecast with an 80% interval.", status: "LIVE" },
      { name: "Gemini 3.5 Flash on Vertex AI", provides: "Notice extraction, the ten agents and the assistant, on the global endpoint.", status: "LIVE" },
      { name: "Google Search grounding", provides: "Public market news on the component, commodities and freight lanes.", status: "LIVE" },
      { name: "Firestore", provides: "Workspace state: events, agent runs, plans and approvals.", status: "LIVE" },
      ...SHARED_CONNECTORS,
    ],
    flow: [
      { step: "Source systems", detail: "ERP, PLM, MES and supplier portals stay the systems of record.", status: "PLANNED" },
      { step: "Ingest", detail: "Scheduled exports through Cloud Storage or BigQuery Data Transfer Service; Datastream for change data capture.", status: "PLANNED" },
      { step: "BigQuery in your project", detail: "One dataset per company in the 18-table schema. The demo dataset is seeded today.", status: "LIVE" },
      { step: "Typed tools, read-only", detail: "The API reads BigQuery with a read-only service account and calculates every figure.", status: "LIVE" },
      { step: "Agents", detail: "Gemini receives tool outputs only, never whole tables.", status: "LIVE" },
    ],
    controls: [
      { title: "Data stays in your Google Cloud project", detail: "BigQuery (US multi-region), Firestore and both Cloud Run services (us-central1) run in one project." },
      { title: "Least-privilege access", detail: "The API's service account can read BigQuery, call Vertex AI and write workspace state. It cannot change business data." },
      { title: "Gemini sees results, not tables", detail: "Agents work through typed tools. Prompts carry calculated summaries, not raw rows." },
      { title: "Not used to train models", detail: "Google does not use Vertex AI customer data to train or fine-tune models without permission." },
      { title: "Web search sends public topics only", detail: "Queries name the part, commodities and freight lanes. Prices, volumes and customers are never searched." },
      { title: "Signed-in, separated workspaces", detail: "Each password opens its own workspace. Only the web app can call the API, with a key kept in Secret Manager." },
      { title: "Audit trail", detail: "Plan approvals are recorded, and overriding the recommendation needs a written reason." },
    ],
    roadmap: [
      { title: "Regional processing", detail: "Where data residency is required, move Gemini from the global endpoint to the US multi-region or a regional endpoint. It is one setting." },
      { title: "VPC Service Controls", detail: "A perimeter around BigQuery, Vertex AI and Firestore, so data cannot leave the project." },
      { title: "Customer-managed encryption keys", detail: "CMEK through Cloud KMS for BigQuery and Firestore." },
      { title: "Sensitive Data Protection", detail: "Mask prices and customer names before any text reaches a prompt." },
      { title: "Company sign-in and roles", detail: "SSO through the company identity provider, with IAM roles per department." },
      { title: "Model Armor", detail: "Screen uploaded notices for prompt injection before Gemini reads them." },
      { title: "One project per customer", detail: "Separate datasets, workspaces and keys for each company." },
    ],
  },
  azure: {
    connectors: [
      { name: "Microsoft Fabric Data Warehouse", provides: "Business data: items, BOM, inventory, demand, prices, suppliers, work orders (18 tables).", status: "PLANNED" },
      { name: "Graph in Microsoft Fabric", provides: "Traces every BOM path from a part to the finished products.", status: "PLANNED" },
      { name: "Demand forecasting model", provides: "Demand forecast with an interval. The model is chosen and validated during setup.", status: "PLANNED" },
      { name: "Azure OpenAI models in Microsoft Foundry", provides: "Notice extraction, the ten agents and the assistant, built on Microsoft Agent Framework.", status: "PLANNED" },
      { name: "Web search in Foundry Agent Service", provides: "Public market news on the component, commodities and freight lanes, from Bing.", status: "PLANNED" },
      { name: "Azure Cosmos DB", provides: "Workspace state: events, agent runs, plans and approvals.", status: "PLANNED" },
      ...SHARED_CONNECTORS,
    ],
    flow: [
      { step: "Source systems", detail: "ERP, PLM, MES and supplier portals stay the systems of record.", status: "PLANNED" },
      { step: "Ingest", detail: "Scheduled copies through Data Factory in Microsoft Fabric; Mirroring for supported databases.", status: "PLANNED" },
      { step: "Fabric in your tenant", detail: "One workspace per company in the same 18-table schema.", status: "PLANNED" },
      { step: "Typed tools, read-only", detail: "The API runs on Azure Container Apps, reads the warehouse with a read-only managed identity and calculates every figure.", status: "PLANNED" },
      { step: "Agents", detail: "The model receives tool outputs only, never whole tables.", status: "PLANNED" },
    ],
    controls: [
      { title: "Data stays in your Azure subscription", detail: "Fabric, Cosmos DB and both Container Apps run in the tenant and Azure region you choose." },
      { title: "Least-privilege access", detail: "A managed identity can read business data, call the model and write workspace state. It cannot change business data." },
      { title: "The model sees results, not tables", detail: "Agents work through typed tools. Prompts carry calculated summaries, not raw rows." },
      { title: "Not used to train models", detail: "Microsoft states that prompts and completions are not used to train the base models it sells through Foundry." },
      { title: "Web search sends public topics only", detail: "Queries name the part, commodities and freight lanes. Prices, volumes and customers are never searched." },
      { title: "Signed-in, separated workspaces", detail: "Only the web app can call the API, with a key kept in Azure Key Vault." },
      { title: "Audit trail", detail: "Plan approvals are recorded, and overriding the recommendation needs a written reason." },
    ],
    roadmap: [
      { title: "Regional processing", detail: "Where data residency is required, use a regional model deployment instead of a global one." },
      { title: "Private networking", detail: "Private endpoints for data, model and state services, with a network security perimeter where the service supports it." },
      { title: "Customer-managed encryption keys", detail: "Keys in Azure Key Vault for Fabric workspaces and Cosmos DB." },
      { title: "Sensitive data masking", detail: "Mask prices and customer names before any text reaches a prompt." },
      { title: "Company sign-in and roles", detail: "SSO through Microsoft Entra ID, with Azure roles per department." },
      { title: "Prompt Shields", detail: "Azure AI Content Safety screens uploaded notices for prompt injection before the model reads them." },
      { title: "One environment per customer", detail: "Separate resource groups, workspaces and keys for each company." },
    ],
  },
};
