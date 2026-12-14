"""Change-response workflow: a Google ADK multi-agent system.

    change_response_workflow            SequentialAgent
    ├─ impact_analyst                   LlmAgent  (BOM trace + business impact)
    ├─ response_research                ParallelAgent
    │   ├─ sourcing_team                SequentialAgent
    │   │   ├─ sourcing_scout           LlmAgent  (approved vendors + distributor catalog)
    │   │   ├─ supplier_due_diligence   ParallelAgent
    │   │   │   ├─ performance_auditor  LlmAgent  (ERP / quality KPIs)
    │   │   │   ├─ compliance_screener  LlmAgent  (sanctions / export control)
    │   │   │   ├─ risk_news_monitor    LlmAgent  (supplier news, demo fixture)
    │   │   │   └─ market_intelligence  LlmAgent  (Google Search: market, commodity, freight)
    │   │   └─ supplier_evaluator       LlmAgent  (weighted scorecards)
    │   └─ planning_team                SequentialAgent
    │       ├─ demand_planner           LlmAgent  (TimesFM forecast + material requirements)
    │       └─ production_planner       LlmAgent  (OR-Tools re-plan, proposes for approval)
    └─ response_coordinator             LlmAgent  (action plan + executive brief)

Agents choose and sequence deterministic tools and explain the results; the
numbers come from the tools. Agents share findings through session state
(`output_key` + `{key?}` instruction templating). ADK callbacks stream every
agent and tool step to the UI, and an `after_model_callback` replaces any
agent text that quotes a number no tool returned. The production plan is only
proposed; a person approves it. Without Gemini, the same tools run in the same
order and deterministic findings are written instead.
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from app.agents.orchestrator import _configure_adk_env
from app.agents.workflow_tools import WorkflowTools, choose_plan, choose_strategy, deterministic_finding
from app.ai.grounding import (
    collect_numbers,
    collect_sources,
    count_figures,
    number_references,
    unverified_numbers,
)
from app.ai.language import language_rule, versioned
from app.config import get_settings
from app.models.workflow import AgentFinding, AgentNode, AgentStep, AgentUsage, GuardrailEvent, WorkflowRun
from app.observability import Timer
from app.services import market
from app.services.ltb import deterministic_rationale as ltb_rationale
from app.services.response import EventContext

log = logging.getLogger("rippleops.workflow")
APP_NAME = "rippleops_change_response"
PROMPT_VERSION = "change-response/v1"
# Full gemini-3.5-flash runs measured 66-189 s (production_planner on "high" is the longest
# agent); the margin keeps a slow run on Gemini instead of cutting the last agent over to the
# fallback. gemini-3.8-flash took 226 s and over 330 s, so it is not the default. Cloud Run's
# request timeout is 600 s.
TIMEOUT_S = 330
DETERMINISTIC_PACING_S = 0.25

# name: (label, description, tools, output_key)
AGENTS: dict[str, tuple[str, str, list[str], str | None]] = {
    "change_response_workflow": ("Change Response Workflow", "Coordinates the full response to a change event.", [],
                                 None),
    "impact_analyst": ("Impact Analyst", "Traces the BOM and quantifies the business impact.",
                       ["analyze_change_impact"], "impact_findings"),
    "response_research": ("Response Research", "Runs sourcing and planning in parallel.", [], None),
    "sourcing_team": ("Sourcing Team", "Finds and evaluates alternative sources.", [], None),
    "sourcing_scout": ("Sourcing Scout", "Searches approved vendors and the distributor catalog.",
                       ["find_sourcing_options"], "sourcing_options"),
    "supplier_due_diligence": ("Supplier Due Diligence", "Checks every candidate supplier in parallel.", [], None),
    "performance_auditor": ("Performance Auditor", "Reviews delivery, quality and lead-time history.",
                            ["get_supplier_performance"], "performance_findings"),
    "compliance_screener": ("Compliance Screener", "Screens suppliers against sanctions and export-control lists.",
                            ["screen_suppliers"], "compliance_findings"),
    "risk_news_monitor": ("Risk News Monitor", "Scans supplier news for capacity, quality and financial risk.",
                          ["search_supplier_news"], "news_findings"),
    "market_intelligence": ("Market Intelligence",
                            "Searches the web for component, commodity and freight signals around the event.",
                            ["google_search"], "market_findings"),
    "supplier_evaluator": ("Supplier Evaluator", "Scores the options and recommends a sourcing strategy.",
                           ["score_suppliers"], "sourcing_recommendation"),
    "planning_team": ("Planning Team", "Forecasts demand and re-plans production.", [], None),
    "demand_planner": ("Demand Planner", "Forecasts demand and finds when the component runs out.",
                       ["forecast_demand", "calculate_material_requirements"], "demand_findings"),
    "production_planner": ("Production Planner", "Re-plans lines and weeks with OR-Tools and proposes a plan.",
                           ["optimize_production_plan", "get_bridge_supply_options", "compare_production_strategies",
                            "propose_production_plan",
                            "recommend_last_time_buy", "choose_last_time_buy"],
                           "production_findings"),
    "response_coordinator": ("Response Coordinator", "Builds the action plan and the executive brief.",
                             ["generate_action_plan"], "executive_brief"),
}

# Gemini 3.x reasoning depth per LLM agent: "low" for tool-and-summarise steps, "high" where the
# agent weighs trade-offs and makes a decision. Sent as thinking_level only (never thinking_budget).
THINKING_LEVELS: dict[str, str] = {
    "sourcing_scout": "low",
    "performance_auditor": "low",
    "compliance_screener": "low",
    "risk_news_monitor": "low",
    "market_intelligence": "low",
    "demand_planner": "low",
    "impact_analyst": "low",
    "production_planner": "high",
    "supplier_evaluator": "high",
    "response_coordinator": "high",
}

TREE = ("change_response_workflow", "sequential", [
    ("impact_analyst", "llm", []),
    ("response_research", "parallel", [
        ("sourcing_team", "sequential", [
            ("sourcing_scout", "llm", []),
            ("supplier_due_diligence", "parallel", [
                ("performance_auditor", "llm", []),
                ("compliance_screener", "llm", []),
                ("risk_news_monitor", "llm", []),
                ("market_intelligence", "llm", []),
            ]),
            ("supplier_evaluator", "llm", []),
        ]),
        ("planning_team", "sequential", [
            ("demand_planner", "llm", []),
            ("production_planner", "llm", []),
        ]),
    ]),
    ("response_coordinator", "llm", []),
])

COMMON = """\
You are the {role} in RippleOps, an enterprise team of AI agents responding to a supply change.
Event: {event}

Rules:
- Get facts only by calling your tools. Never calculate, estimate or invent a number.
- Quote numbers exactly as the tools return them. Fractions such as 0.958 are percentages (95.8%).
- Be consistent: the same tool results must always lead to the same conclusion and the same figures.
- Write money of a million dollars or more as $X.XXM (for example $4.20M), other money in whole dollars.
- Write at most 60 words of plain business English: the conclusion first, then the key figures.
  No markdown, no lists, no headings, no restating of other agents' findings.
"""

INSTRUCTIONS = {
    "impact_analyst": "Call analyze_change_impact. Summarise the scale of the impact: products, families, "
                      "revenue exposure, inventory coverage and products without an approved alternative.",
    "sourcing_scout": "Call find_sourcing_options. Summarise the options by where they came from (approved-vendor "
                      "list or distributor catalog) and how they differ in approval, price change and lead time.",
    "performance_auditor": "Call get_supplier_performance. Point out the strongest and weakest delivery records, "
                           "any declining trend, and which suppliers have no history.",
    "compliance_screener": "Call screen_suppliers. State clearly which supplier, if any, must be excluded and why.",
    "risk_news_monitor": "Call search_supplier_news. Summarise only high- and medium-severity risks and what they "
                         "mean for sourcing.",
    "market_intelligence": "Use Google Search to research these real-world topics: {topics}. The suppliers in "
                           "this event are fictional, so never search for supplier or part names. Write 3 to 5 "
                           "sentences (this overrides the 60-word limit; at most 110 words), one finding per "
                           "sentence, each stating a recent fact from a search result and what it means for "
                           "sourcing this component. Only state figures that a search result gives.",
    "supplier_evaluator": "Call score_suppliers. Recommend the transition part, the long-term second source and "
                          "why, whether broker stock may be used only as a bridge, and which suppliers are blocked.\n"
                          "Team findings: performance: {performance_findings?} compliance: {compliance_findings?} "
                          "news: {news_findings?}\n"
                          "Market signals (web sources): {market_findings?}",
    "demand_planner": "Call forecast_demand and calculate_material_requirements. Explain where the statistical "
                      "forecast differs most from the plan and in which week the component runs out.",
    "production_planner": "1) Call optimize_production_plan with bridge_buy_qty 0.\n"
                          "2) If unmet_products is not empty, call get_bridge_supply_options, then call "
                          "optimize_production_plan again with bridge_buy_qty set to suggested_bridge_qty (never more "
                          "than the broker's available_stock).\n"
                          "3) Choose the bridge buy: prefer the plan that fills more demand unless its gross margin "
                          "is lower (gross_margin already deducts the broker premium).\n"
                          "4) Call compare_production_strategies with that bridge_buy_qty. Weigh affected_fill_rate, "
                          "gross_margin, late_unit_weeks and units_moved across the three strategies, then call "
                          "propose_production_plan with the recommended strategy's plan_id and one or two sentences "
                          "on why it beats the other two, quoting their figures.\n"
                          "5) Call recommend_last_time_buy and pick one option with choose_last_time_buy, giving "
                          "one or two sentences that weigh write-off cost against lost margin.\n"
                          "6) Summarise the proposed plan against the current schedule, say it awaits approval, and "
                          "name the last-time-buy quantity you recommend.\n"
                          "Demand context: {demand_findings?}",
    "response_coordinator": "Call generate_action_plan. Then write an executive brief of at most 90 words (this "
                            "overrides the 60-word limit) that connects the team's findings and ends with the "
                            "decision that needs human approval.\n"
                            "Impact: {impact_findings?}\nSourcing: {sourcing_recommendation?}\n"
                            "Production: {production_findings?}\nMarket signals (web sources): "
                            "{market_findings?}",
}


def agent_tree(name: str = TREE[0], kind: str = TREE[1], children: list | None = None) -> AgentNode:
    children = TREE[2] if children is None else children
    label, desc, tools, _ = AGENTS[name]
    return AgentNode(name=name, label=label, kind=kind, description=desc, tools=tools,
                     thinking_level=THINKING_LEVELS.get(name) if kind == "llm" else None,
                     children=[agent_tree(n, k, c) for n, k, c in children])


def _llm_order(node: tuple = TREE) -> list[str]:
    name, kind, children = node
    if kind == "llm":
        return [name]
    return [n for child in children for n in _llm_order(child)]


class Recorder:
    """Appends steps to the run and pushes them to the live stream."""

    def __init__(self, run: WorkflowRun, queue: asyncio.Queue | None) -> None:
        self.run = run
        self.queue = queue
        self._t0 = time.perf_counter()
        self.finished: set[str] = set()
        self.tool_outputs: list[Any] = []  # every tool result, for the grounding check
        self.tool_log: list[tuple[str, str, Any]] = []  # (agent, tool, result), in call order
        self.ctx: EventContext | None = None  # set to attach number-level references to findings

    def emit(self, type_: str, **kw: Any) -> AgentStep:
        step = AgentStep(seq=len(self.run.steps) + 1, type=type_,
                         at_ms=int((time.perf_counter() - self._t0) * 1000), **kw)
        self.run.steps.append(step)
        if self.queue is not None:
            self.queue.put_nowait(step)
        return step

    def record_tool(self, agent: str, tool: str, result: Any) -> None:
        self.tool_outputs.append(result)
        self.tool_log.append((agent, tool, result))

    def finding(self, agent: str, text: str, method: str, unverified: list[str]) -> None:
        refs = references(self.ctx, self, agent, text) if self.ctx is not None else []
        self.run.findings = [f for f in self.run.findings if f.agent != agent] + [AgentFinding(
            agent=agent, label=AGENTS[agent][0], text=text, method=method, grounded=not unverified,
            unverified_values=unverified, references=refs)]

    def usage(self, agent: str, meta: Any) -> None:
        """Add one Gemini response's token counts to the agent's total."""
        u = self.run.usage.setdefault(agent, AgentUsage())
        u.model_calls += 1
        if meta is not None:
            u.input_tokens += getattr(meta, "prompt_token_count", None) or 0
            u.output_tokens += getattr(meta, "candidates_token_count", None) or 0
            u.thinking_tokens += getattr(meta, "thoughts_token_count", None) or 0

    def text_of(self, agent: str) -> str | None:
        return next((f.text for f in self.run.findings if f.agent == agent), None)


def _event_line(ctx: EventContext) -> str:
    ev = ctx.event
    alt = ctx.alternative()
    return (f"{ev.event_id}, {ev.title} ({ev.event_type}) from {ev.supplier_name or 'the supplier'}"
            + (f"; recommended replacement {alt}" if alt else "") + ".")


# Agents that read the market findings may quote their (cited) web figures.
READS_MARKET = {"supplier_evaluator", "response_coordinator"}


def _pool(ctx: EventContext, rec: Recorder, agent: str | None = None) -> set[float]:
    plan_weeks = {float(len(p.weeks)) for p in ctx.store.event_plans(ctx.event_id)}
    pool = (collect_numbers(ctx.numbers_pool()) | collect_numbers(rec.tool_outputs) | plan_weeks
            | {float(ctx.settings.demand_horizon_months)})
    if agent in READS_MARKET and rec.run.market:
        pool |= collect_numbers([f.text for f in rec.run.market.findings])
    return pool


def references(ctx: EventContext, rec: Recorder, agent: str, text: str):
    """Where each figure in `agent`'s text came from: its own latest tool output first, then other
    agents' outputs (latest first), the cached artifacts, and cited web findings."""
    own = [collect_sources(out, tool) for a, tool, out in reversed(rec.tool_log) if a == agent]
    others = [collect_sources(out, tool) for a, tool, out in reversed(rec.tool_log) if a != agent]
    artifacts = [collect_sources(obj, tool) for tool, obj in ctx.named_artifacts()]
    extra = [collect_sources({"plan_weeks": [len(p.weeks) for p in ctx.store.event_plans(ctx.event_id)],
                              "demand_horizon_months": ctx.settings.demand_horizon_months}, "event_context")]
    web: list = []
    if rec.run.market and (agent == "market_intelligence" or agent in READS_MARKET):
        web = [collect_sources({"findings": [{"text": f.text, "source": f.sources[0].domain}
                                             for f in rec.run.market.findings]}, "google_search")]
    groups = web + own if agent == "market_intelligence" else own + others + artifacts + extra + web
    return number_references(text, groups)


# DEMO_GUARDRAIL_TEST: the agent whose text gets one wrong figure before the check, and that figure.
GUARDRAIL_TEST_AGENT = "impact_analyst"
GUARDRAIL_TEST_SENTENCE = " Expediting the switch would cost an extra $9.87M."


def guarded_text(ctx: EventContext, agent: str, text: str) -> str:
    """The text the guardrail checks: unchanged, unless the demo switch injects a wrong figure."""
    if ctx.settings.demo_guardrail_test and agent == GUARDRAIL_TEST_AGENT:
        return text.rstrip() + GUARDRAIL_TEST_SENTENCE
    return text


def check_figures(ctx: EventContext, rec: Recorder, agent: str, text: str) -> list[str]:
    """Count the figures in `text` and return the ones no tool output supports."""
    rec.run.figures_checked += count_figures(text)
    return unverified_numbers(text, _pool(ctx, rec, agent))


def record_guardrail(rec: Recorder, agent: str, original: str, bad: list[str], replacement: str) -> None:
    step = rec.emit("guardrail", agent=agent, summary=f"Replaced {len(bad)} unverified figure"
                    + ("" if len(bad) == 1 else "s") + ": " + ", ".join(bad))
    event = GuardrailEvent(agent=agent, at_ms=step.at_ms, original_text=original, unverified_values=bad,
                           replacement_text=replacement)
    step.guardrail = event
    rec.run.guardrail_events.append(event)


def _use_cached_market(ctx: EventContext, rec: Recorder, notice: str) -> str:
    rec.run.market = market.cached_signals(ctx, notice)
    text = market.finding_text(rec.run.market)
    rec.finding("market_intelligence", text, "deterministic", [])
    return text


# -- ADK ------------------------------------------------------------------------


def replacement_content(content, text: str):
    """The grounded replacement for an agent's final text.

    Gemini 3.x may return thought parts and attach a thought signature to the
    text part. Thought parts are kept, and the first signature is carried over to
    the new text part, so the conversation history ADK sends on the next turn
    stays valid."""
    from google.genai import types

    thoughts = [p for p in content.parts if getattr(p, "thought", False)]
    signature = next((p.thought_signature for p in content.parts
                      if not getattr(p, "thought", False) and getattr(p, "thought_signature", None)), None)
    return types.Content(role=content.role or "model",
                         parts=[*thoughts, types.Part(text=text, thought_signature=signature)])


def build_agents(ctx: EventContext, tools: WorkflowTools, rec: Recorder):
    from google.adk.agents import LlmAgent, ParallelAgent, SequentialAgent
    from google.adk.models import LlmResponse
    from google.genai import types

    settings = get_settings()
    fns = tools.all()

    def config(name: str):
        return types.GenerateContentConfig(thinking_config=types.ThinkingConfig(thinking_level=THINKING_LEVELS[name]))

    event = _event_line(ctx)

    def before_agent(callback_context):
        rec.emit("agent_started", agent=callback_context.agent_name)

    def after_agent(callback_context):
        name = callback_context.agent_name
        rec.finished.add(name)
        rec.emit("agent_finished", agent=name, text=rec.text_of(name))

    def before_tool(tool, args, tool_context):
        rec.emit("tool_call", agent=tool_context.agent_name, tool=tool.name, args=dict(args or {}))

    def after_tool(tool, args, tool_context, tool_response):
        rec.record_tool(tool_context.agent_name, tool.name, tool_response)
        summary = tool_response.get("headline") if isinstance(tool_response, dict) else None
        rec.emit("tool_result", agent=tool_context.agent_name, tool=tool.name, summary=summary)

    def after_model(callback_context, llm_response):
        rec.usage(callback_context.agent_name, getattr(llm_response, "usage_metadata", None))
        return ground(callback_context, llm_response)

    def ground(callback_context, llm_response):
        """Guardrail: every number in an agent's final text must come from a tool output."""
        content = llm_response.content
        if not content or not content.parts or any(p.function_call for p in content.parts):
            return None
        text = "".join(p.text or "" for p in content.parts if not getattr(p, "thought", False)).strip()
        if not text:
            return None
        agent = callback_context.agent_name
        if agent == "market_intelligence":
            return ground_market(llm_response, content, text)
        text = guarded_text(ctx, agent, text)
        bad = check_figures(ctx, rec, agent, text)
        if not bad:
            rec.finding(agent, text, "adk_gemini", [])
            return None
        log.warning("ungrounded_agent_text", extra={"agent": agent, "values": bad})
        fallback = deterministic_finding(agent, ctx)
        record_guardrail(rec, agent, text, bad, fallback)
        rec.finding(agent, fallback, "deterministic", bad)
        return LlmResponse(content=replacement_content(content, fallback))

    def ground_market(llm_response, content, text):
        """Keep only the sentences Google Search grounding cites; otherwise use the cache."""
        rec.emit("tool_call", agent="market_intelligence", tool="google_search",
                 args={"queries": list(getattr(llm_response.grounding_metadata, "web_search_queries", None) or [])})
        signals = market.live_signals(ctx, llm_response.grounding_metadata)
        if signals is None:
            cached = _use_cached_market(ctx, rec, "Web search returned no cited findings, so cached findings "
                                                  "are shown.")
            rec.emit("tool_result", agent="market_intelligence", tool="google_search",
                     summary="No cited findings; using cached findings")
            return LlmResponse(content=replacement_content(content, cached))
        rec.run.market = signals
        kept = market.finding_text(signals)
        sources = {s.url for f in signals.findings for s in f.sources}
        rec.emit("tool_result", agent="market_intelligence", tool="google_search",
                 summary=f"{len(signals.findings)} findings from {len(sources)} web sources")
        rec.finding("market_intelligence", kept, "adk_gemini", [])
        return None if kept == text else LlmResponse(content=replacement_content(content, kept))

    def market_failed(callback_context, llm_request, error):
        """Search failures must not stop the run: show the cached findings instead."""
        if callback_context.agent_name != "market_intelligence":
            return None
        log.warning("market_search_failed", extra={"error_category": type(error).__name__,
                                                   "detail": str(error)[:300]})
        cached = _use_cached_market(ctx, rec, "Web search was unavailable, so cached findings are shown.")
        return LlmResponse(content=types.Content(role="model", parts=[types.Part(text=cached)]))

    def llm(name: str) -> LlmAgent:
        from google.adk.tools import google_search

        label, desc, tool_names, output_key = AGENTS[name]
        instruction = INSTRUCTIONS[name].replace("{topics}", "; ".join(market.market_topics(ctx)))
        # Built-in Google Search cannot share an agent with function tools.
        agent_tools = [google_search] if tool_names == ["google_search"] else [fns[t] for t in tool_names]
        return LlmAgent(
            name=name, model=settings.gemini_model, description=desc,
            instruction=COMMON.replace("{role}", label).replace("{event}", event) + "\n" + instruction
            + language_rule(),
            tools=agent_tools, output_key=output_key, generate_content_config=config(name),
            on_model_error_callback=market_failed if name == "market_intelligence" else None,
            disallow_transfer_to_parent=True, disallow_transfer_to_peers=True,
            before_agent_callback=before_agent, after_agent_callback=after_agent,
            before_tool_callback=before_tool, after_tool_callback=after_tool, after_model_callback=after_model)

    def build(node: tuple):
        name, kind, children = node
        if kind == "llm":
            return llm(name)
        cls = SequentialAgent if kind == "sequential" else ParallelAgent
        return cls(name=name, description=AGENTS[name][1], sub_agents=[build(c) for c in children],
                   before_agent_callback=before_agent, after_agent_callback=after_agent)

    return build(TREE)


async def _run_adk(ctx: EventContext, tools: WorkflowTools, rec: Recorder) -> None:
    from google.adk.apps import App
    from google.adk.runners import Runner
    from google.adk.sessions import InMemorySessionService
    from google.genai import types

    _configure_adk_env()
    root = build_agents(ctx, tools, rec)
    runner = Runner(app=App(name=APP_NAME, root_agent=root), session_service=InMemorySessionService(),
                    auto_create_session=True)
    message = types.Content(role="user", parts=[types.Part(text=f"Respond to change event {ctx.event_id}.")])
    async for _ in runner.run_async(user_id="demo-user", session_id=rec.run.run_id, new_message=message):
        pass


# -- deterministic ----------------------------------------------------------------


async def _run_deterministic(ctx: EventContext, tools: WorkflowTools, rec: Recorder, only: set[str] | None) -> None:
    fns = tools.all()

    def call(agent: str) -> Callable[..., dict]:
        def run_tool(name: str, **args) -> dict:
            rec.emit("tool_call", agent=agent, tool=name, args=args)
            result = fns[name](**args)
            rec.record_tool(agent, name, result)
            rec.emit("tool_result", agent=agent, tool=name, summary=result.get("headline"))
            return result
        return run_tool

    async def visit(node: tuple) -> None:
        name, kind, children = node
        if only is not None and kind == "llm" and name not in only:
            return
        rec.emit("agent_started", agent=name)
        if kind == "llm":
            run_tool = call(name)
            if name == "production_planner":
                plan_id, _ = choose_plan(run_tool)
                bridge = ctx.store.get_production_plan(plan_id).inputs.bridge_buy_qty
                plan_id, why = choose_strategy(run_tool, bridge)
                run_tool("propose_production_plan", plan_id=plan_id, rationale=why)
                options = run_tool("recommend_last_time_buy")
                pick = next(o for o in ctx.ltb().options if o.key == options["lowest_risk_option"])
                run_tool("choose_last_time_buy", option=pick.key, rationale=ltb_rationale(pick))
            elif name == "market_intelligence":
                notice = ("Web search was unavailable, so cached findings are shown." if rec.run.mode == "adk_gemini"
                          else "The AI model is not configured, so cached findings are shown.")
                _use_cached_market(ctx, rec, notice)
                await asyncio.sleep(DETERMINISTIC_PACING_S)
                rec.finished.add(name)
                rec.emit("agent_finished", agent=name, text=rec.text_of(name))
                return
            else:
                for tool in AGENTS[name][2]:
                    run_tool(tool)
            fallback = deterministic_finding(name, ctx)
            text = guarded_text(ctx, name, fallback)
            bad = check_figures(ctx, rec, name, text)
            if bad:  # only with the demo switch: deterministic text is built from the tool outputs
                record_guardrail(rec, name, text, bad, fallback)
            rec.finding(name, fallback, "deterministic", bad)
            await asyncio.sleep(DETERMINISTIC_PACING_S)
        else:
            for child in children:
                await visit(child)
        rec.finished.add(name)
        rec.emit("agent_finished", agent=name, text=rec.text_of(name))

    await visit(TREE)


# -- entry point ----------------------------------------------------------------


def new_run(ctx: EventContext) -> WorkflowRun:
    settings = get_settings()
    run = WorkflowRun(
        run_id=ctx.store.next_run_id(), event_id=ctx.event_id,
        mode="adk_gemini" if settings.gemini_configured else "deterministic",
        model=settings.gemini_model if settings.gemini_configured else None, status="RUNNING",
        model_location=settings.gemini_location if settings.gemini_configured else None,
        started_at=datetime.now(UTC).isoformat(timespec="seconds"), tree=agent_tree(), steps=[], findings=[])
    ctx.store.workflow_runs[ctx.event_id] = run
    return run


async def execute(ctx: EventContext, run: WorkflowRun, queue: asyncio.Queue | None = None) -> WorkflowRun:
    rec = Recorder(run, queue)
    rec.ctx = ctx
    tools = WorkflowTools(ctx)
    started = time.perf_counter()
    rec.emit("run_started", summary=run.mode)
    try:
        if run.mode == "adk_gemini":
            try:
                with Timer("workflow_run", prompt_version=versioned(PROMPT_VERSION), model=run.model):
                    await asyncio.wait_for(_run_adk(ctx, tools, rec), TIMEOUT_S)
            except Exception as exc:  # noqa: BLE001 - finish the remaining agents deterministically
                log.warning("workflow_adk_failed", extra={"error_category": type(exc).__name__,
                                                          "detail": str(exc)[:300]})
                remaining = {a for a in _llm_order() if a not in rec.finished}
                run.notice = ("The AI model was unavailable for part of this run, so "
                              f"{len(remaining)} agent(s) finished with deterministic findings.")
                if remaining:
                    await _run_deterministic(ctx, tools, rec, remaining)
        else:
            run.notice = "The AI model is not configured, so agents ran their tools with deterministic findings."
            await _run_deterministic(ctx, tools, rec, None)

        # The workflow must always end with a proposal and an action plan.
        if ctx.proposed_plan() is None:
            direct = lambda name, **args: tools.all()[name](**args)  # noqa: E731
            plan_id, _ = choose_plan(direct)
            plan_id, why = choose_strategy(direct, ctx.store.get_production_plan(plan_id).inputs.bridge_buy_qty)
            ctx.propose(plan_id, why, recommend=True)
        if ctx.event_id not in ctx.store.action_plans:
            ctx.action_plan()
        if run.market is None:
            run.market = market.cached_signals(ctx, "Market search did not run, so cached findings are shown.")
        proposed = ctx.proposed_plan()
        run.proposed_plan_id = proposed.plan_id if proposed else None
        run.analysis_id = ctx.analysis().analysis_id
        run.status = "COMPLETED"
        rec.emit("run_finished", summary=run.proposed_plan_id)
    except Exception:  # noqa: BLE001 - surface a clean error to the UI
        log.exception("workflow_failed")
        run.status, run.error = "FAILED", "The response workflow could not finish. Please try again."
        rec.emit("error", summary=run.error)
    finally:
        run.finished_at = datetime.now(UTC).isoformat(timespec="seconds")
        run.duration_ms = int((time.perf_counter() - started) * 1000)
        if queue is not None:
            queue.put_nowait(None)
    return run
