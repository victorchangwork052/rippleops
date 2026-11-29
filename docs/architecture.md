# Architecture

```text
Browser ── Next.js web (Cloud Run) ── /api/* proxy ──▶ FastAPI + ADK (Cloud Run)
                                                         │
                         ┌───────────────────────────────┼──────────────────────────┐
                         ▼                               ▼                          ▼
                  Gemini (Vertex AI)              Deterministic engines        BigQuery
                  notice extraction               bom · costing · impact       18 tables
                  ADK multi-agent workflow        scenario · risk · actions    bom_graph (GQL)
                  ADK assistant                   sourcing · scorecards        AI.FORECAST (TimesFM)
                  explanations / wording          OR-Tools CP-SAT planner
                                                         │
                                                  Mock third-party connectors
                                                  catalog · sanctions · news
                  Google Search grounding (market intelligence: component, commodity, freight)
                  Firestore (demo state per workspace: events, agent runs, plans, approvals)
```

## Backend (`apps/api/app`)

| Module | Responsibility |
|---|---|
| `seed/generator.py` | Deterministic, narrative-driven demo dataset (single source for local and BigQuery). |
| `db/repository.py` | `LocalRepository` (in-memory seed) and `get_repository()` backend switch. |
| `db/bigquery_repo.py` | Loads tables from BigQuery; traces the BOM with GQL (needs an Enterprise reservation), then recursive SQL, then in-memory. |
| `services/bom.py` | Path enumeration; effective qty = Σ over paths of Π edge qty. |
| `services/costing.py` | Cost roll-up: processing + purchase + raw material + freight + Σ qty × child. |
| `services/impact.py` | Current-state impact, coverage, alternative comparison, graph payload. |
| `services/scenario.py` | What-if engine with fixed-order driver attribution (replacement → material → freight). |
| `services/risk.py` | Deterministic Critical / High / Medium / Low rules with reasons. |
| `services/notice.py` | PDF/TXT/DOCX text extraction, Gemini structured extraction, rule fallback, validation. |
| `services/actions.py` | Rule-based action candidates; Gemini rewrites wording only if grounded. |
| `tools/registry.py` | Typed tools for the agent: `calculate_business_impact`, `trace_bom_impact`, `get_product_impact`, `run_scenario`, `get_action_plan`. |
| `agents/orchestrator.py` | Single ADK `LlmAgent` + tools; grounding check; deterministic fallback. |
| `ai/prompts.py` | All prompts, versioned. |
| `ai/grounding.py` | Flags numbers in AI text that are not traceable to tool output, and maps each figure to its source (`tool`, JSON `path`, label, kind: CALCULATED / NOTICE / WEB / FIXTURE). The writing agent's latest tool output is searched first, then other agents' outputs, cached artifacts and cited web findings. |
| `seed/operations.py` | Production lines, routings, 13 weeks of work orders, 24 months of shipment history, supplier KPIs (own RNG, so core numbers never move). |
| `integrations/providers.py` | Interfaces + mock implementations for the distributor catalog, sanctions screening and supplier news. |
| `services/sourcing.py` | Merges approved vendors and catalog cross-references; weighted 0-100 scorecards with a compliance gate. |
| `services/forecast.py` | BigQuery `AI.FORECAST` (TimesFM) per product, or a local seasonal-trend method. |
| `services/market.py` | Search topics from the event, cited findings from Google Search grounding metadata, cached fallback. |
| `services/planning.py` | Weekly material requirements; OR-Tools CP-SAT re-plan (lines × weeks × alternative part) vs. the current schedule. Three strategies, solved in parallel: `MARGIN` (the original objective), `SERVICE` (lateness penalty ×4, plus the smallest extra broker lots that bring late unit-weeks under 0.1% of demand, because in this data delivery is limited by component supply, not by the objective weights), `STABILITY` (penalty of 50% of the selling price per unit built off its scheduled week or line). KPIs add `units_moved` and `work_orders_changed`. Deterministic pick: best affected fill rate, then margin, then fewest units moved. |
| `services/ltb.py` | Last-time-buy options: Σ demand until each product switches (approved alternative: now) or ends production (`product_lifecycle`) × usage − on-hand, rounded up to the supplier lot size; low / base / high from the forecast interval; write-off vs. lost-margin risk; deterministic pick = lowest combined risk. |
| `services/state_store.py` | Demo state backend: in memory, or written through to Firestore per workspace (only changed items; deletes after a reset); loads a workspace back after a restart. |
| `api/workspace.py` | Middleware: the request's workspace (`X-RippleOps-Workspace`), the `API_SHARED_KEY` check, and saving changed state after each request. |
| `services/response.py` | `EventContext`: computes and caches every artifact once, for both pages and agents. |
| `models/grounding.py` | `NumberReference` / `SourceRef` attached to findings, explanations and assistant answers. |
| `agents/workflow.py` | ADK multi-agent tree (Sequential / Parallel / LlmAgent), per-agent thinking levels, streaming callbacks, grounding callback with a guardrail log (`guardrail_events`, `figures_checked`, live `guardrail` steps, `DEMO_GUARDRAIL_TEST` switch), deterministic fallback. |
| `agents/workflow_tools.py` | The agents' tools and deterministic findings. |
| `observability.py` | JSON logs with request ID, tool, duration, Gemini / BigQuery status, error category. |

### Gemini configuration

All calls use `GEMINI_MODEL` (default `gemini-3.5-flash`) on the `GEMINI_LOCATION` endpoint
(default `global`: Google routes each request to an available region, so one region's outage does not stop the agents). Cloud Run and BigQuery keep their own region (`GOOGLE_CLOUD_LOCATION`, the
dataset location). Gemini 3.x settings:

* Reasoning depth is set with `thinking_level` only, never `thinking_budget`. Workflow agents use the
  `THINKING_LEVELS` table in `agents/workflow.py` (`high` for `supplier_evaluator`,
  `production_planner` and `response_coordinator`, `low` for the others); notice extraction,
  explanations and the assistant use `low`.
* No `temperature` is sent. Where repeatable output matters, the system instruction says so.
* When the grounding callback replaces an agent's text, it keeps the response's thought parts and
  carries the thought signature over to the replacement text, so the next turn's history is valid.

### Cost model

Purchased components carry a purchase price (excluding index-linked raw
material), a raw-material surcharge (`material_weight_kg × price_per_kg`) and
inbound freight (`unit_weight_kg × lane rate`). Assemblies and finished goods add
their processing cost and roll up children by BOM quantity. Gross margin is
`(price − cost) / price`; changes are reported in percentage points.

### Inventory coverage

`coverage = available stock / (Σ effective qty × forecast over the horizon / horizon days)`.
Product-level coverage adds that product's finished-goods stock.

### Demo state

Business data lives in BigQuery. Demo state (events, analyses, scenarios, action
plans, sourcing and planning results, agent runs, plan approvals and their
reasons) belongs to a workspace: the web app tells the API which one with
`X-RippleOps-Workspace` (`team` or `judge`, from the password used to sign in),
and each workspace has its own `DemoStore`. **Reset Demo** clears only the
current workspace.

With `STATE_BACKEND=firestore` (`services/state_store.py`) every item is written
through to Firestore as compressed JSON at `workspaces/{workspace}/state/{item}`.
After each request only the items that changed are written, items removed by a
reset are deleted, and a workspace is loaded back from Firestore on its first
request after a restart or redeploy. Locally the backend is in memory.

The API still runs as one Cloud Run instance, because each instance keeps an
in-memory copy of the state and agent runs execute in-process. Scaling out
means reading through Firestore on every request (or adding cache invalidation)
and running workflows as jobs; the state layer is already the only place that
needs to change.

When `API_SHARED_KEY` is set, every `/api` request except `/api/health` must carry
it in `X-RippleOps-Key`; only the web service has it. On Cloud Run the key and both
passwords are Secret Manager secrets, mounted as environment variables. The API and the
web service each run as their own service account; the web account can only read its
secrets.

## Frontend (`apps/web`)

Next.js App Router with client pages that call the same-origin `/api/*` proxy
(`app/api/[...path]/route.ts`), which forwards to `API_BASE_URL` at request time.

When `APP_PASSWORD` or `JUDGE_PASSWORD` is set on the web service, `proxy.ts` sends every page to
`/login` and answers `/api/*` with 401 until the visitor signs in. Each password opens its own
workspace (`team` / `judge`); the `/api/*` proxy forwards it as `X-RippleOps-Workspace` together with
`API_SHARED_KEY`. The session cookie is httpOnly and holds the workspace and a hash of its password,
not the password. Without either password (local development) every page is open and uses `team`.

| Route | Screen |
|---|---|
| `/` | Overview: exposure KPIs, active events, recent analysis |
| `/events`, `/events/new` | Event list; upload / demo notice / manual entry with Gemini extraction |
| `/analysis?event=` | Analysis workspace: dependency map (React Flow), KPIs, alternatives, product table, "Why?" panel |
| `/planning?event=` | Production Plan: three strategy cards (radio group) with a shared-scale bar per KPI, a margin vs. fill-rate trade-off chart, "Why this plan" with number-level sources; the selected strategy drives the changes list, line heatmap (changed cells outlined) and product table. Approving a strategy that was not recommended needs a one-line reason (`PlanDecision.reason`). |
| `/scenarios?event=` | Scenario Simulator with current-vs-scenario comparison and margin chart |
| `/actions?event=` | Recommended Response by department with status tracking |
| `/data` | Read-only browser for the demo tables |
| `/demo/mcu-x100` | One-step demo loader |
