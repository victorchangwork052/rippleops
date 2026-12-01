"""The multi-agent change-response workflow (deterministic mode, no Gemini)."""

import json

from fastapi.testclient import TestClient

from app.agents.workflow import AGENTS, Recorder, agent_tree, build_agents
from app.main import app

client = TestClient(app)


def _new_event() -> str:
    client.post("/api/demo/reset")
    r = client.post("/api/events", json={"event_type": "COMPONENT_EOL", "part_id": "MCU-X100",
                                         "recommended_alternative_part_id": "MCU-X200", "source": "demo"})
    return r.json()["event_id"]


def test_agent_tree_shape():
    tree = agent_tree()
    assert tree.kind == "sequential"
    assert [c.name for c in tree.children] == ["impact_analyst", "response_research", "response_coordinator"]
    research = tree.children[1]
    assert research.kind == "parallel"
    assert [c.name for c in research.children] == ["sourcing_team", "planning_team"]


def test_adk_agents_build_without_calling_gemini():
    from google.adk.agents import LlmAgent, ParallelAgent, SequentialAgent

    from app.agents.workflow_tools import WorkflowTools
    from app.api.deps import repo, settings, store
    from app.models.workflow import WorkflowRun
    from app.services.response import EventContext

    eid = _new_event()
    st = store()
    ctx = EventContext(repo(), st, settings(), st.get_event(eid))
    run = WorkflowRun(run_id="T", event_id=eid, mode="adk_gemini", model="m", status="RUNNING", started_at="",
                      tree=agent_tree(), steps=[], findings=[])
    root = build_agents(ctx, WorkflowTools(ctx), Recorder(run, None))
    assert isinstance(root, SequentialAgent)

    def walk(a):
        yield a
        for s in a.sub_agents:
            yield from walk(s)

    agents = list(walk(root))
    llm = [a for a in agents if isinstance(a, LlmAgent)]
    assert len(llm) == 10 and sum(isinstance(a, ParallelAgent) for a in agents) == 2
    assert {a.name for a in agents} == set(AGENTS)
    planner = next(a for a in llm if a.name == "production_planner")
    assert {t.__name__ for t in planner.tools} == {"optimize_production_plan", "get_bridge_supply_options",
                                                   "compare_production_strategies", "propose_production_plan",
                                                   "recommend_last_time_buy", "choose_last_time_buy"}


def test_workflow_streams_steps_and_proposes_a_plan():
    eid = _new_event()
    steps, done = [], None
    with client.stream("POST", "/api/workflow/run", json={"event_id": eid}) as r:
        event = None
        for line in r.iter_lines():
            if line.startswith("event:"):
                event = line[6:].strip()
            elif line.startswith("data:"):
                data = json.loads(line[5:])
                if event == "step":
                    steps.append(data)
                elif event == "done":
                    done = data
    assert done["status"] == "COMPLETED" and done["mode"] == "deterministic"
    started = {s["agent"] for s in steps if s["type"] == "agent_started"}
    assert started == set(AGENTS)
    tools = [s["tool"] for s in steps if s["type"] == "tool_call"]
    assert tools.count("optimize_production_plan") == 2  # without and with the bridge buy
    assert tools.count("compare_production_strategies") == 1
    assert len(done["findings"]) == 10 and all(f["grounded"] for f in done["findings"])

    plan_id = done["proposed_plan_id"]
    planning = client.get(f"/api/planning/{eid}").json()
    assert planning["proposed_plan_id"] == plan_id
    assert [p["strategy"] for p in planning["strategies"]] == ["MARGIN", "SERVICE", "STABILITY"]
    proposed = next(p for p in planning["strategies"] if p["plan_id"] == plan_id)
    assert proposed["status"] == "PROPOSED" and proposed["recommended"] and proposed["recommendation_rationale"]
    assert planning["strategies"][0]["inputs"]["bridge_buy_qty"] == 1000  # the bridge buy chosen as before

    # Human-in-the-loop approval closes the matching action.
    decided = client.post(f"/api/planning/plans/{plan_id}/decision", json={"decision": "APPROVED"}).json()
    assert decided["status"] == "APPROVED"
    actions = client.get(f"/api/actions?event_id={eid}").json()["actions"]
    assert next(a for a in actions if a["rule"] == "approve_replan")["status"] == "DONE"
    assert {a["department"] for a in actions} >= {"Procurement", "Operations"}


def test_sourcing_endpoint():
    eid = _new_event()
    body = client.get(f"/api/sourcing/{eid}").json()
    assert len(body["sourcing"]["candidates"]) == 5
    assert body["assessment"]["blocked_candidate_ids"] == ["HMX-100@EXT-HANS"]


def test_non_component_events_are_rejected():
    client.post("/api/demo/reset")
    assert client.get("/api/sourcing/EVT-1002").status_code == 422


def _built_llm_agents():
    from google.adk.agents import LlmAgent

    from app.agents.workflow_tools import WorkflowTools
    from app.api.deps import repo, settings, store
    from app.models.workflow import WorkflowRun
    from app.services.response import EventContext

    eid = _new_event()
    st = store()
    ctx = EventContext(repo(), st, settings(), st.get_event(eid))
    run = WorkflowRun(run_id="T", event_id=eid, mode="adk_gemini", model="m", status="RUNNING", started_at="",
                      tree=agent_tree(), steps=[], findings=[])
    rec = Recorder(run, None)
    root = build_agents(ctx, WorkflowTools(ctx), rec)

    def walk(a):
        yield a
        for s in a.sub_agents:
            yield from walk(s)

    return {a.name: a for a in walk(root) if isinstance(a, LlmAgent)}, rec


def test_every_llm_agent_uses_its_thinking_level_and_no_temperature():
    from app.agents.workflow import THINKING_LEVELS

    llm, _ = _built_llm_agents()
    assert set(THINKING_LEVELS) == set(llm)
    assert {n for n, lvl in THINKING_LEVELS.items() if lvl == "high"} == {
        "production_planner", "supplier_evaluator", "response_coordinator"}
    for name, agent in llm.items():
        cfg = agent.generate_content_config
        assert cfg.temperature is None
        assert cfg.thinking_config.thinking_budget is None  # never both
        assert cfg.thinking_config.thinking_level.value == THINKING_LEVELS[name].upper()


def test_agent_tree_reports_thinking_level_for_llm_agents_only():
    tree = agent_tree()
    assert tree.thinking_level is None
    assert tree.children[0].thinking_level == "low"
    assert tree.children[2].thinking_level == "high"
    assert tree.model_dump()["children"][2]["thinking_level"] == "high"


def test_guardrail_replacement_keeps_thought_parts_and_signature():
    from google.adk.models import LlmResponse
    from google.genai import types

    llm, rec = _built_llm_agents()
    agent = llm["impact_analyst"]
    thought = types.Part(text="Reasoning about the tool output.", thought=True)
    answer = types.Part(text="MCU-X100 exposes $987.65M of revenue.", thought_signature=b"sig-123")
    response = LlmResponse(content=types.Content(role="model", parts=[thought, answer]))

    class Ctx:
        agent_name = "impact_analyst"

    replaced = agent.after_model_callback(Ctx(), response)
    assert replaced is not None
    parts = replaced.content.parts
    assert parts[0].thought and parts[0].text == thought.text
    assert parts[-1].thought_signature == b"sig-123" and not parts[-1].thought
    assert "987.65" not in parts[-1].text
    finding = next(f for f in rec.run.findings if f.agent == "impact_analyst")
    assert finding.method == "deterministic" and finding.unverified_values == ["$987.65M"]

    # A tool-call turn (with its own signature) is passed through untouched.
    call = types.Part(function_call=types.FunctionCall(name="analyze_change_impact", args={}),
                      thought_signature=b"sig-call")
    tool_turn = LlmResponse(content=types.Content(role="model", parts=[thought, call]))
    assert agent.after_model_callback(Ctx(), tool_turn) is None
