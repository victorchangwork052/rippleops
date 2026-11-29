"""R4: guardrail log, live guardrail steps and the DEMO_GUARDRAIL_TEST switch."""

import dataclasses
import json

import pytest
from fastapi.testclient import TestClient

from app.agents import workflow
from app.agents.workflow import GUARDRAIL_TEST_SENTENCE, Recorder, _pool, agent_tree, build_agents
from app.agents.workflow_tools import WorkflowTools
from app.ai.grounding import unverified_numbers
from app.api import deps
from app.main import app
from app.models.workflow import WorkflowRun
from app.services.response import EventContext

client = TestClient(app)


def _event() -> str:
    client.post("/api/demo/reset")
    return client.post("/api/events", json={"event_type": "COMPONENT_EOL", "part_id": "MCU-X100",
                                            "recommended_alternative_part_id": "MCU-X200",
                                            "source": "demo"}).json()["event_id"]


def _stream(eid: str) -> tuple[list[dict], dict]:
    steps, done, event = [], None, None
    with client.stream("POST", "/api/workflow/run", json={"event_id": eid}) as r:
        for line in r.iter_lines():
            if line.startswith("event:"):
                event = line[6:].strip()
            elif line.startswith("data:"):
                data = json.loads(line[5:])
                if event == "step":
                    steps.append(data)
                elif event == "done":
                    done = data
    return steps, done


@pytest.fixture
def switch_on(monkeypatch):
    on = dataclasses.replace(deps.settings(), demo_guardrail_test=True)
    app.dependency_overrides[deps.settings] = lambda: on
    yield on
    app.dependency_overrides.pop(deps.settings, None)


def test_switch_is_off_by_default():
    assert deps.settings().demo_guardrail_test is False


def test_switch_off_shows_all_verified_with_count():
    steps, run = _stream(_event())
    assert run["guardrail_events"] == [] and not any(s["type"] == "guardrail" for s in steps)
    assert run["figures_checked"] > 20
    assert all(f["grounded"] for f in run["findings"])


def test_switch_on_catches_exactly_one_figure(switch_on):
    steps, run = _stream(_event())
    [event] = run["guardrail_events"]
    assert event["agent"] == "impact_analyst" and event["unverified_values"] == ["$9.87M"]
    assert event["original_text"].endswith(GUARDRAIL_TEST_SENTENCE.strip())
    impact = next(f for f in run["findings"] if f["agent"] == "impact_analyst")
    assert event["replacement_text"] == impact["text"] and "$9.87M" not in impact["text"]
    assert not impact["grounded"] and impact["unverified_values"] == ["$9.87M"]
    # The catch is streamed live as its own step.
    [live] = [s for s in steps if s["type"] == "guardrail"]
    assert live["agent"] == "impact_analyst" and live["guardrail"] == event
    # Every other agent is untouched.
    assert all(f["grounded"] for f in run["findings"] if f["agent"] != "impact_analyst")


def test_injected_figure_is_never_a_real_tool_value(switch_on):
    eid = _event()
    _stream(eid)
    st = deps.store()
    ctx = EventContext(deps.repo(), st, switch_on, st.get_event(eid))
    run = WorkflowRun(run_id="T", event_id=eid, mode="deterministic", model=None, status="RUNNING", started_at="",
                      tree=agent_tree(), steps=[], findings=[])
    assert unverified_numbers(GUARDRAIL_TEST_SENTENCE, _pool(ctx, Recorder(run, None), "impact_analyst")) == ["$9.87M"]


def test_adk_ground_callback_logs_the_replacement():
    from google.adk.models import LlmResponse
    from google.genai import types

    eid = _event()
    st = deps.store()
    ctx = EventContext(deps.repo(), st, deps.settings(), st.get_event(eid))
    run = WorkflowRun(run_id="T", event_id=eid, mode="adk_gemini", model="m", status="RUNNING", started_at="",
                      tree=agent_tree(), steps=[], findings=[])
    rec = Recorder(run, None)
    root = build_agents(ctx, WorkflowTools(ctx), rec)
    agent = root.sub_agents[0]
    assert agent.name == "impact_analyst"

    class Cb:
        agent_name = "impact_analyst"

    text = "MCU-X100 affects 12 products and $123.45M of revenue."
    agent.after_model_callback(Cb(), LlmResponse(content=types.Content(role="model", parts=[types.Part(text=text)])))
    [event] = run.guardrail_events
    assert event.original_text == text and event.unverified_values == ["$123.45M"]
    assert event.replacement_text == workflow.deterministic_finding("impact_analyst", ctx)
    assert run.steps[-1].type == "guardrail" and run.figures_checked == 2


def test_after_model_records_token_usage_per_agent():
    from google.adk.models import LlmResponse
    from google.genai import types

    eid = _event()
    st = deps.store()
    ctx = EventContext(deps.repo(), st, deps.settings(), st.get_event(eid))
    run = WorkflowRun(run_id="T", event_id=eid, mode="adk_gemini", model="m", status="RUNNING", started_at="",
                      tree=agent_tree(), steps=[], findings=[])
    agent = build_agents(ctx, WorkflowTools(ctx), Recorder(run, None)).sub_agents[0]

    class Cb:
        agent_name = "impact_analyst"

    meta = types.GenerateContentResponseUsageMetadata(prompt_token_count=1200, candidates_token_count=80,
                                                      thoughts_token_count=300)
    call = types.Part(function_call=types.FunctionCall(name="analyze_change_impact", args={}))
    for part in (call, types.Part(text="Done.")):
        agent.after_model_callback(Cb(), LlmResponse(content=types.Content(role="model", parts=[part]),
                                                     usage_metadata=meta))
    u = run.usage["impact_analyst"]
    assert (u.model_calls, u.input_tokens, u.output_tokens, u.thinking_tokens) == (2, 2400, 160, 600)


def test_deterministic_run_has_no_token_usage():
    _, run = _stream(_event())
    assert run["usage"] == {} and run["model_location"] is None
