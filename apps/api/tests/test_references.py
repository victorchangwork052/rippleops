"""R3: number-level source references for AI text."""

from fastapi.testclient import TestClient

from app.agents.workflow import Recorder, agent_tree, references
from app.ai.grounding import collect_numbers, collect_sources, number_references, unverified_numbers
from app.api.deps import repo, settings, store
from app.main import app
from app.models.workflow import WorkflowRun
from app.services.response import EventContext

client = TestClient(app)


def _event() -> str:
    client.post("/api/demo/reset")
    return client.post("/api/events", json={"event_type": "COMPONENT_EOL", "part_id": "MCU-X100",
                                            "recommended_alternative_part_id": "MCU-X200",
                                            "source": "demo"}).json()["event_id"]


def _run_workflow(eid: str) -> dict:
    with client.stream("POST", "/api/workflow/run", json={"event_id": eid}) as r:
        for _ in r.iter_lines():
            pass
    return client.get(f"/api/workflow/{eid}").json()


def test_done_when_58_days_points_at_inventory_coverage_days():
    run = _run_workflow(_event())
    impact = next(f for f in run["findings"] if f["agent"] == "impact_analyst")
    ref = next(r for r in impact["references"] if r["raw"] == "58")
    assert "58 days" in impact["text"] and ref["status"] == "VERIFIED"
    assert ref["source"] == {"tool": "analyze_change_impact", "path": "inventory_coverage_days",
                             "label": "BigQuery Graph trace", "kind": "CALCULATED"}
    # Every figure in every finding is traced to a source.
    for f in run["findings"]:
        assert all(r["status"] == "VERIFIED" and r["source"] for r in f["references"]), f["agent"]


def test_each_kind_of_origin():
    groups = [collect_sources({"lead_weeks": 52}, "google_search"),
              collect_sources({"shipments": 7}, "search_supplier_news"),
              collect_sources({"ltb_qty": 2500}, "change_notice"),
              collect_sources({"forecast": {"delta": 0.063}}, "forecast_demand")]
    refs = number_references("52 weeks, 7 delays, 2,500 units, +6.3% vs plan", groups)
    assert [(r.raw, r.source.kind, r.source.label, r.source.path) for r in refs] == [
        ("52", "WEB", "Google Search", "lead_weeks"),
        ("7", "FIXTURE", "Supplier news fixture", "shipments"),
        ("2,500", "NOTICE", "Supplier notice", "ltb_qty"),
        ("6.3%", "CALCULATED", "BigQuery AI.FORECAST (TimesFM)", "forecast.delta"),
    ]


def test_priority_and_ranking():
    newer = collect_sources({"headline": "58 days left", "nested": {"coverage": 58}}, "analyze_change_impact")
    older = collect_sources({"coverage_days": 58}, "get_product_impact")
    # First group wins, and inside it a numeric field beats a number parsed from a sentence.
    ref = number_references("58 days", [newer, older])[0]
    assert (ref.source.tool, ref.source.path) == ("analyze_change_impact", "nested.coverage")
    # Exact beats rounded; as-is beats a percentage of a fraction.
    group = collect_sources({"rounded": 6.3, "share": 0.06, "months": 6}, "forecast_demand")
    assert number_references("6 months", [group])[0].source.path == "months"


def test_unverified_numbers_is_unchanged():
    pool_obj = {"margin": 0.218, "revenue": 4_200_147, "days": 58}
    for text in ("21.8% margin, $4.20M revenue, 58 days", "invented $9.99M and 77 days", "on Jan 30, 2027 with 3"):
        refs = number_references(text, [collect_sources(pool_obj, "t")])
        assert [r.raw for r in refs if r.status == "UNVERIFIED"] == unverified_numbers(text, collect_numbers(pool_obj))


def test_writing_agents_own_output_is_preferred():
    eid = _event()
    st = store()
    ctx = EventContext(repo(), st, settings(), st.get_event(eid))
    run = WorkflowRun(run_id="T", event_id=eid, mode="deterministic", model=None, status="RUNNING", started_at="",
                      tree=agent_tree(), steps=[], findings=[])
    rec = Recorder(run, None)
    rec.record_tool("impact_analyst", "analyze_change_impact", {"x": 41})
    rec.record_tool("demand_planner", "forecast_demand", {"y": 41})
    assert references(ctx, rec, "demand_planner", "41 units")[0].source.tool == "forecast_demand"
    assert references(ctx, rec, "impact_analyst", "41 units")[0].source.tool == "analyze_change_impact"


def test_explanation_carries_references():
    eid = _event()
    r = client.post(f"/api/impact/{eid}/explain", json={"product_id": "P300"})
    refs = r.json()["grounding"]["references"]
    assert refs and all(x["source"]["kind"] == "CALCULATED" for x in refs if x["status"] == "VERIFIED")
