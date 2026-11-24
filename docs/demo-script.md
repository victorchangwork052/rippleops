# 3-Minute Demo Script

## Before recording

1. Start the API with `DEMO_GUARDRAIL_TEST=true`, so the guardrail has one wrong
   figure to catch. It is off by default.
2. Select **Reset Demo** in the sidebar, then load the MCU-X100 notice and run the
   workflow once on **Agent Activity**. A full Gemini run takes about 3 minutes,
   so run it before recording and show the finished results.
3. Check the recommended strategy on **Production Plan**. The figures below come
   from the calculated run (no Gemini). With Gemini, the Production Planner may
   pick a different strategy and the market findings may change, so read those
   figures from the screen.
4. Go back to the Overview at 1280 px wide (projector size).

## Script

| Time | Screen | Action | Narration |
|---|---|---|---|
| 0:00–0:15 | Overview | — | "When one supplier changes one component, working out the impact on products, margin and every team takes days." |
| 0:15–0:30 | New Change Event | **Analyze a Change → Use Demo Notice**. Gemini extracts MCU-X100, End-of-Life, last-time buy Jan 30, 2027, replacement MCU-X200. **Analyze Impact**. | "RippleOps reads the supplier notice and checks the part against our product data." |
| 0:30–0:50 | Impact Analysis | Point at the KPIs, then click **P300** in the graph. | "12 products across 3 families, $4.2M of revenue exposure and 58 days of inventory. P300 uses MCU-X100 through two BOM paths." |
| 0:50–1:10 | Agent Activity | Show the agent board: ten agents, each with a thinking-level badge. Hover **$4.20M** in the Impact Analyst finding to open its source popover. | "Ten Gemini agents split the work. Hover any figure to see where it came from: this one is the BigQuery Graph trace, not the model." |
| 1:10–1:30 | Agent Activity | Scroll to the **Guardrail log**. Point at the caught **$9.87M** and the replacement text. | "Every figure an agent writes is checked against its tool outputs. Here an agent claimed $9.87M that no tool returned. The guardrail caught it and replaced it with the calculated text." |
| 1:30–1:50 | Sourcing | Show **Market signals**. Open one source link. | "The market agent grounds itself in Google Search. Every sentence cites a real publisher. Here: industrial MCU lead times of 30 to 52 weeks." |
| 1:50–2:30 | Production Plan | Show the three strategy cards and the trade-off chart. Select **Minimal disruption**, and the page below updates. Select **Protect delivery** again and select **Approve Plan**. | "OR-Tools solves three strategies. Protect delivery fills 100% of affected demand with 1 late unit-week, but needs a 2,000-unit bridge buy. Minimal disruption moves only 129 units but fills 93.2%. The Production Planner recommends Protect delivery and explains why. A person approves; approving a different plan asks for a reason." |
| 2:30–2:45 | Production Plan | Scroll to **Last-time buy**. | "For the last-time buy, the Base option of 10,000 units costs $150,000. Its risk is $39,952 of write-off if demand comes in low, against $2,337 of lost margin if demand comes in high." |
| 2:45–2:55 | Recommended Response | Highlight "Place a last-time buy of 10,000 units of MCU-X100" (Procurement) and "Approve the re-planned 13-week production schedule" (Operations). | "Every team gets an action that cites the calculated facts behind it." |
| 2:55–3:00 | — | End card. | "One change. Every impact. One decision." |

## Optional

- **Scenario Simulator**: run MCU-X200 with Copper +12% and TW → US Ocean +15%.
  5 products fall below the 20% margin target.
- **Ask RippleOps**: ask "Why is P300 high risk?" and hover the figures in the
  answer to see their sources.
