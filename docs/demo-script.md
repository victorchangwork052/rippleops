# 3-Minute Demo Script

## Before recording

1. Open the deployed web app and sign in with the team password (`APP_PASSWORD`).
   This opens the **team** workspace. Judges sign in with `0000` and get the
   separate **judge** workspace, so their resets and runs never touch yours.
2. The deployed API already runs with `DEMO_GUARDRAIL_TEST=true`, so the
   guardrail has one wrong figure to catch. For a local run, start the API with
   it; it is off by default.
3. Select **Reset Demo** in the sidebar, then load the MCU-X100 notice and run the
   workflow once on **Agent Activity**. A full Gemini run takes about 3 minutes,
   so run it before recording and show the finished results. The results are
   saved in Firestore and survive API restarts and redeploys, so you can prepare
   the day before; check them again on the morning of the finale.
4. Check the recommended strategy on **Production Plan**. The figures below are
   for the Cloud Run deployment (BigQuery data, TimesFM forecast) and come from
   the calculated run (no Gemini). A local run on macOS gives slightly different
   plan and last-time-buy figures, because the solver's near-optimal stopping
   point depends on the platform and the local forecast method differs. With
   Gemini, the Production Planner may pick a different strategy and the market
   findings may change, so read those figures from the screen.
5. Go back to the Overview at 1280 px wide (projector size).

## At the jury table

- Present from your own laptop, signed in to the **team** workspace with the
  prepared run.
- If a judge wants to try it, give them the password `0000`. The judge workspace
  starts empty: **Analyze a Change → Use Demo Notice → Analyze Impact**, then run
  the agents on **Agent Activity** (about 3 minutes).
- To clear the judge workspace between judges, sign in with `0000` and select
  **Reset Demo**. Your team workspace is not affected.

## Script

| Time | Screen | Action | Narration |
|---|---|---|---|
| 0:00–0:15 | Overview | — | "When one supplier changes one component, working out the impact on products, margin and every team takes days." |
| 0:15–0:30 | New Change Event | **Analyze a Change → Use Demo Notice**. Gemini extracts MCU-X100, End-of-Life, last-time buy Jan 30, 2027, replacement MCU-X200. **Analyze Impact**. | "RippleOps reads the supplier notice and checks the part against our product data." |
| 0:30–0:50 | Impact Analysis | Point at the KPIs, then click **P300** in the graph. | "12 products across 3 families, $4.2M of revenue exposure and 58 days of inventory. P300 uses MCU-X100 through two BOM paths." |
| 0:50–1:10 | Agent Activity | Show the agent board: ten agents, each with a thinking-level badge. Hover **$4.20M** in the Impact Analyst finding to open its source popover. | "Ten Gemini agents split the work. Hover any figure to see where it came from: this one is the BigQuery Graph trace, not the model." |
| 1:10–1:30 | Agent Activity | Scroll to the **Guardrail log**. Point at the caught **$9.87M** and the replacement text. | "Every figure an agent writes is checked against its tool outputs. Here an agent claimed $9.87M that no tool returned. The guardrail caught it and replaced it with the calculated text." |
| 1:30–1:50 | Sourcing | Show **Market signals**. Open one source link. | "The market agent grounds itself in Google Search. Every sentence cites a real publisher. Here: industrial MCU lead times of 30 to 52 weeks." |
| 1:50–2:30 | Production Plan | Show the three strategy cards and the trade-off chart. Select **Minimal disruption**, and the page below updates. Select **Protect margin** again and select **Approve Plan**. | "OR-Tools solves three strategies. Protect margin and Protect delivery both fill 100% of affected demand; Protect margin keeps more margin, $2.34M, with a 500-unit bridge buy. Protect delivery cuts lateness to 4 unit-weeks but needs a 1,500-unit bridge buy. Minimal disruption moves only 134 units but fills 93.2%. The Production Planner recommends Protect margin and explains why. A person approves; approving a different plan asks for a reason." |
| 2:30–2:45 | Production Plan | Scroll to **Last-time buy**. | "For the last-time buy, the Base option of 10,000 units costs $150,000. Its risk is $56,070 of write-off if demand comes in low, and no lost margin if demand comes in high." |
| 2:45–2:55 | Recommended Response | Highlight "Place a last-time buy of 10,000 units of MCU-X100" (Procurement) and "Approve the re-planned 13-week production schedule" (Operations). | "Every team gets an action that cites the calculated facts behind it." |
| 2:55–3:00 | — | End card. | "One change. Every impact. One decision." |

## Optional

- **Run insights** (Agent Activity, below the agent board): the model and its global
  endpoint, wall-clock time, tokens and a per-agent timeline where the parallel agents
  overlap. Use it for questions on cost, speed or reliability.
- **Integrations** (sidebar): which connectors are live, mock or planned, how company
  data reaches BigQuery and the agents, and data protection in place versus the
  roadmap. Use it for questions on connecting ERP data or protecting business data.
- **Scenario Simulator**: run MCU-X200 with Copper +12% and TW → US Ocean +15%.
  5 products fall below the 20% margin target.
- **Ask RippleOps**: ask "Why is P300 high risk?" and hover the figures in the
  answer to see their sources.
