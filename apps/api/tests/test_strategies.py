"""R6: three production strategies, a recommendation, and approval of a non-recommended plan."""

import pytest
from fastapi.testclient import TestClient

from app.integrations.providers import get_integrations
from app.main import app
from app.services import planning

client = TestClient(app)


@pytest.fixture(scope="module")
def plans(seed_repo):
    return planning.strategy_plans(seed_repo, get_integrations(), "MCU-X100", "MCU-X200", 500)


def test_margin_strategy_is_the_existing_plan(seed_repo, plans):
    before = planning.optimize_production(seed_repo, get_integrations(), "MCU-X100", "MCU-X200", 500)
    margin = plans[0]
    assert margin.strategy == "MARGIN"
    assert margin.optimized.model_dump(exclude={"units_moved", "work_orders_changed"}) == \
        before.optimized.model_dump(exclude={"units_moved", "work_orders_changed"})
    assert margin.schedule == before.schedule


def test_three_strategies_are_clearly_different(plans):
    margin, service, stability = (p.optimized for p in plans)
    assert [p.strategy for p in plans] == ["MARGIN", "SERVICE", "STABILITY"]
    # Protect delivery buys more broker stock and clears the lateness, at some margin.
    assert plans[1].inputs.bridge_buy_qty > plans[0].inputs.bridge_buy_qty
    assert service.late_unit_weeks < margin.late_unit_weeks / 10
    assert service.gross_margin < margin.gross_margin
    # Minimal disruption moves far fewer units, at the cost of fill rate.
    assert stability.units_moved < margin.units_moved / 10
    assert stability.work_orders_changed < margin.work_orders_changed
    assert stability.affected_fill_rate < margin.affected_fill_rate


def test_disruption_kpis_count_moved_units(plans):
    base = plans[0].baseline
    assert base.units_moved > 0 and base.work_orders_changed > 0  # the current schedule carries late units forward
    assert all(p.optimized.units_moved >= 0 for p in plans)


def test_deterministic_pick_follows_fill_then_margin_then_moves(plans):
    pick = planning.deterministic_strategy(plans)
    best_fill = max(p.optimized.affected_fill_rate for p in plans)
    tied = [p for p in plans if p.optimized.affected_fill_rate == best_fill]
    assert pick in tied
    assert pick.optimized.gross_margin == max(p.optimized.gross_margin for p in tied)


def test_strategies_are_deterministic(seed_repo, plans):
    again = planning.strategy_plans(seed_repo, get_integrations(), "MCU-X100", "MCU-X200", 500)
    assert [p.optimized for p in again] == [p.optimized for p in plans]


def _event() -> str:
    client.post("/api/demo/reset")
    r = client.post("/api/events", json={"event_type": "COMPONENT_EOL", "part_id": "MCU-X100",
                                         "recommended_alternative_part_id": "MCU-X200", "source": "demo"})
    return r.json()["event_id"]


def test_planning_view_recommends_one_strategy_with_a_reason():
    view = client.get(f"/api/planning/{_event()}").json()
    assert [p["strategy"] for p in view["strategies"]] == ["MARGIN", "SERVICE", "STABILITY"]
    recommended = [p for p in view["strategies"] if p["recommended"]]
    assert len(recommended) == 1 and recommended[0]["recommendation_rationale"]
    assert view["recommendation_references"]
    assert all(r["status"] == "VERIFIED" for r in view["recommendation_references"])


def test_approving_a_non_recommended_plan_needs_a_reason():
    view = client.get(f"/api/planning/{_event()}").json()
    other = next(p for p in view["strategies"] if not p["recommended"])
    url = f"/api/planning/plans/{other['plan_id']}/decision"
    refused = client.post(url, json={"decision": "APPROVED"})
    assert refused.status_code == 422 and refused.json()["error"]["code"] == "reason_required"
    ok = client.post(url, json={"decision": "APPROVED", "reason": "The line supervisors asked for no moves."}).json()
    assert ok["status"] == "APPROVED" and ok["decision_reason"].startswith("The line supervisors")


def test_ungrounded_rationale_is_replaced(seed_repo):
    from app.agents.workflow_tools import WorkflowTools
    from app.api.deps import settings, store
    from app.api.routes_response import event_context

    eid = _event()
    ctx = event_context(eid, store(), seed_repo, settings())
    tools = WorkflowTools(ctx)
    rows = tools.compare_production_strategies(500)["strategies"]
    out = ctx.propose(rows[2]["plan_id"], "It keeps $9.87M of margin.", recommend=True)
    assert out.recommended and "$9.87M" not in out.recommendation_rationale
