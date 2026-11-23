"""R2: market intelligence from Google Search grounding, with a cached fallback."""

from fastapi.testclient import TestClient
from google.genai import types

from app.agents.workflow import Recorder, _pool, agent_tree, build_agents
from app.agents.workflow_tools import WorkflowTools
from app.api.deps import repo, settings, store
from app.main import app
from app.models.workflow import WorkflowRun
from app.services import market
from app.services.response import EventContext

client = TestClient(app)


def _ctx() -> EventContext:
    client.post("/api/demo/reset")
    eid = client.post("/api/events", json={"event_type": "COMPONENT_EOL", "part_id": "MCU-X100",
                                           "recommended_alternative_part_id": "MCU-X200",
                                           "source": "demo"}).json()["event_id"]
    st = store()
    return EventContext(repo(), st, settings(), st.get_event(eid))


def _built(ctx):
    run = WorkflowRun(run_id="T", event_id=ctx.event_id, mode="adk_gemini", model="m", status="RUNNING",
                      started_at="", tree=agent_tree(), steps=[], findings=[])
    rec = Recorder(run, None)
    root = build_agents(ctx, WorkflowTools(ctx), rec)

    def walk(a):
        yield a
        for s in a.sub_agents:
            yield from walk(s)

    return {a.name: a for a in walk(root)}, rec


def _web(uri, title):
    return types.GroundingChunk(web=types.GroundingChunkWeb(uri=uri, title=title))


def _support(text, *idx):
    return types.GroundingSupport(segment=types.Segment(text=text), grounding_chunk_indices=list(idx))


CITED_1 = "MCU lead times reached 30 to 52 weeks"
CITED_2 = "Copper fell to $12,235 per tonne."
UNCITED = "Freight will rise 40% next year."
METADATA = types.GroundingMetadata(
    grounding_chunks=[_web("https://redirect/1", "example.com"), _web("https://redirect/2", "mining.com"),
                      types.GroundingChunk()],
    grounding_supports=[_support(CITED_1, 0), _support(CITED_2, 1, 0), _support(UNCITED), _support("x", 2)],
    web_search_queries=["copper price trend 2026"],
    search_entry_point=types.SearchEntryPoint(rendered_content="<div>chip</div>"))


def test_topics_come_from_the_event_not_supplier_names():
    topics = market.market_topics(_ctx())
    assert topics == ["32-bit industrial microcontroller supply, lead times and allocation",
                      "copper price trend", "Taiwan to United States ocean freight rates"]
    assert not any("NovaChip" in t for t in topics)


def test_only_cited_sentences_become_findings():
    findings = market.findings_from_grounding(METADATA)
    assert [f.text for f in findings] == [CITED_1 + ".", CITED_2]
    assert [s.domain for s in findings[1].sources] == ["mining.com", "example.com"]
    assert findings[0].sources[0].url == "https://redirect/1"
    assert market.findings_from_grounding(None) == []
    assert market.live_signals(_ctx(), types.GroundingMetadata(grounding_supports=[_support(UNCITED)])) is None


def test_cached_fixture_has_real_cited_findings():
    signals = market.cached_signals(_ctx(), "n")
    assert signals.status == "CACHED" and 3 <= len(signals.findings) <= 5
    for f in signals.findings:
        assert f.sources and all(s.url.startswith("https://") and "vertexaisearch" not in s.url for s in f.sources)


def test_market_agent_uses_google_search_only():
    from google.adk.tools import google_search

    agents, _ = _built(_ctx())
    agent = agents["market_intelligence"]
    assert agent.tools == [google_search]
    assert "copper price trend" in agent.instruction and "NovaChip" not in agent.instruction.split("Event:")[0]
    assert "market_intelligence" in [a.name for a in agents["supplier_due_diligence"].sub_agents]
    assert "{market_findings?}" in agents["supplier_evaluator"].instruction
    assert "{market_findings?}" in agents["response_coordinator"].instruction


def test_grounding_callback_keeps_cited_sentences_and_records_signals():
    from google.adk.models import LlmResponse

    ctx = _ctx()
    agents, rec = _built(ctx)

    class Cb:
        agent_name = "market_intelligence"

    text = f"{CITED_1}. {CITED_2} {UNCITED}"
    response = LlmResponse(content=types.Content(role="model", parts=[types.Part(text=text)]),
                           grounding_metadata=METADATA)
    replaced = agents["market_intelligence"].after_model_callback(Cb(), response)
    assert replaced.content.parts[-1].text == f"{CITED_1}. {CITED_2}"
    assert rec.run.market.status == "LIVE" and rec.run.market.search_entry_point_html == "<div>chip</div>"
    finding = next(f for f in rec.run.findings if f.agent == "market_intelligence")
    assert finding.method == "adk_gemini" and "40%" not in finding.text
    # Cited web figures may be quoted by the agents that read the market findings, and only by them.
    assert 12235.0 in _pool(ctx, rec, "supplier_evaluator")
    assert 12235.0 not in _pool(ctx, rec, "impact_analyst")


def test_search_failure_falls_back_to_cache():
    agents, rec = _built(_ctx())

    class Cb:
        agent_name = "market_intelligence"

    response = agents["market_intelligence"].on_model_error_callback(Cb(), None, RuntimeError("search down"))
    assert rec.run.market.status == "CACHED" and "unavailable" in rec.run.market.notice
    assert response.content.parts[0].text == market.finding_text(rec.run.market)


def test_deterministic_run_shows_cached_signals_on_sourcing_page():
    ctx = _ctx()
    before = client.get(f"/api/sourcing/{ctx.event_id}").json()["market"]
    assert before["status"] == "CACHED"
    with client.stream("POST", "/api/workflow/run", json={"event_id": ctx.event_id}) as r:
        for _ in r.iter_lines():
            pass
    run = client.get(f"/api/workflow/{ctx.event_id}").json()
    assert run["market"]["status"] == "CACHED" and "not configured" in run["market"]["notice"]
    finding = next(f for f in run["findings"] if f["agent"] == "market_intelligence")
    assert finding["method"] == "deterministic"
    view = client.get(f"/api/sourcing/{ctx.event_id}").json()["market"]
    assert view["findings"] == run["market"]["findings"]
