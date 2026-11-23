"""R5: last-time-buy quantity recommendation."""

import json
import math
from datetime import date

from fastapi.testclient import TestClient

from app.api.deps import repo, settings, store
from app.main import app
from app.services.ltb import demand_between
from app.services.response import EventContext

client = TestClient(app)


def _demo_ctx() -> EventContext:
    client.post("/api/demo/reset")
    client.post("/api/demo/load")
    st = store()
    return EventContext(repo(), st, settings(), st.events["EVT-2001"])


def test_demand_is_pro_rata_and_repeats_the_last_month():
    monthly = {date(2026, 10, 1): 310.0, date(2026, 11, 1): 300.0}
    assert demand_between(monthly, date(2026, 10, 1), date(2026, 10, 16)) == 150.0
    assert demand_between(monthly, date(2026, 10, 1), date(2027, 1, 1)) == 310 + 300 + 300  # Dec repeats Nov
    assert demand_between(monthly, date(2026, 10, 1), date(2026, 10, 1)) == 0.0


def test_formula_lots_and_three_options():
    r = _demo_ctx().ltb()
    assert (r.part_id, r.lot_size, r.unit_price, r.on_hand) == ("MCU-X100", 2500, 15.0, 9937.0)
    assert (r.last_time_buy_date, r.days_remaining) == ("2027-01-30", 121)
    # Approved products switch now; the four without an approved alternative run to end of production.
    stay = {p.product_id: p.needs_until for p in r.products if p.reason == "END_OF_PRODUCTION"}
    assert stay == {"P300": "2027-06-30", "P410": "2027-03-31", "P420": "2027-04-30", "P500": "2027-09-30"}
    assert all(p.requirement_base == 0 for p in r.products if p.reason == "APPROVED_ALTERNATIVE")
    by_case = {"low": "requirement_low", "base": "requirement_base", "high": "requirement_high"}
    for o in r.options:
        need = sum(getattr(p, by_case[o.demand_case]) for p in r.products)
        assert abs(o.requirement - need) <= len(r.products)  # per-product rounding
        assert o.quantity == math.ceil((o.requirement - r.on_hand) / r.lot_size) * r.lot_size
        assert o.quantity % r.lot_size == 0 and o.purchase_cost == o.quantity * r.unit_price
    low, base, high = r.options
    assert [o.key for o in r.options] == ["CONSERVATIVE", "BASE", "PROTECTIVE"]
    assert low.quantity < base.quantity < high.quantity
    assert low.shortfall_units > 0 and high.shortfall_units == 0 and high.excess_units > low.excess_units


def test_deterministic_pick_is_lowest_combined_risk():
    r = _demo_ctx().ltb()
    best = min(r.options, key=lambda o: (o.write_off_cost + o.lost_margin, o.quantity))
    assert r.recommended == best.key == "BASE" and r.method == "deterministic"
    assert f"${best.write_off_cost:,.0f}" in r.rationale


def test_agent_choice_and_procurement_action_use_the_same_quantity():
    ctx = _demo_ctx()
    ctx.choose_ltb("PROTECTIVE", "Shortage is costlier than write-off for strategic customers.")
    pick = next(o for o in ctx.ltb().options if o.key == "PROTECTIVE")
    action = next(a for a in ctx.action_plan(rewrite=False).actions if a.rule == "ltb_allocation")
    assert f"{pick.quantity:,} units" in action.title and "58 days" in action.reason
    assert ctx.ltb().method == "agent"


def test_workflow_planner_recommends_and_page_shows_it():
    client.post("/api/demo/reset")
    client.post("/api/demo/load")
    with client.stream("POST", "/api/workflow/run", json={"event_id": "EVT-2001"}) as r:
        steps = [json.loads(line[5:]) for line in r.iter_lines() if line.startswith("data:")]
    tools = [s.get("tool") for s in steps if s.get("type") == "tool_call" and s.get("agent") == "production_planner"]
    assert tools[-2:] == ["recommend_last_time_buy", "choose_last_time_buy"]
    view = client.get("/api/planning/EVT-2001").json()["ltb"]
    pick = next(o for o in view["options"] if o["key"] == view["recommended"])
    actions = client.get("/api/actions?event_id=EVT-2001").json()["actions"]
    ltb_action = next(a for a in actions if a["rule"] == "ltb_allocation")
    assert f"{pick['quantity']:,} units of MCU-X100" in ltb_action["title"]
    run = client.get("/api/workflow/EVT-2001").json()
    planner = next(f for f in run["findings"] if f["agent"] == "production_planner")
    assert f"{pick['quantity']:,} units" in planner["text"] and planner["grounded"]
