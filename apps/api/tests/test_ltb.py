"""R5: last-time-buy quantity recommendation, sharing the production plan's assumptions."""

import json
import math
from datetime import date

from fastapi.testclient import TestClient

from app.api.deps import repo, settings, store
from app.main import app
from app.services.ltb import demand_between, risk_key
from app.services.response import EventContext

client = TestClient(app)
VALIDATING = {"P300", "P410", "P420", "P500"}
EOP = {"P300": "2027-06-30", "P410": "2027-03-31", "P420": "2027-04-30", "P500": "2027-09-30"}
QUALIFIED = {"P300": "2027-02-28", "P410": "2026-11-15", "P420": "2026-11-15", "P500": "2027-02-28"}  # 150 / 45 days


def _demo_ctx() -> EventContext:
    client.post("/api/demo/reset")
    client.post("/api/demo/load")
    st = store()
    return EventContext(repo(), st, settings(), st.events["EVT-2001"])


def _check_formula(r) -> None:
    by_case = {"low": "requirement_low", "base": "requirement_base", "high": "requirement_high"}
    supply = r.on_hand + r.bridge_supply
    for o in r.options:
        need = sum(getattr(p, by_case[o.demand_case]) for p in r.products)
        assert abs(o.requirement - need) <= len(r.products)  # per-product rounding
        assert o.quantity == max(0, math.ceil((o.requirement - supply) / r.lot_size) * r.lot_size)
        assert o.quantity % r.lot_size == 0 and o.purchase_cost == o.quantity * r.unit_price
    assert [o.key for o in r.options] == ["CONSERVATIVE", "BASE", "PROTECTIVE"]
    low, base, high = r.options
    assert low.requirement < base.requirement < high.requirement and low.quantity <= base.quantity <= high.quantity


def test_demand_is_pro_rata_and_repeats_the_last_month():
    monthly = {date(2026, 10, 1): 310.0, date(2026, 11, 1): 300.0}
    assert demand_between(monthly, date(2026, 10, 1), date(2026, 10, 16)) == 150.0
    assert demand_between(monthly, date(2026, 10, 1), date(2027, 1, 1)) == 310 + 300 + 300  # Dec repeats Nov
    assert demand_between(monthly, date(2026, 10, 1), date(2026, 10, 1)) == 0.0


def test_switch_timing_without_a_plan():
    r = _demo_ctx().ltb()
    assert (r.part_id, r.lot_size, r.unit_price, r.on_hand) == ("MCU-X100", 2500, 15.0, 9937.0)
    assert (r.last_time_buy_date, r.days_remaining) == ("2027-01-30", 121)
    assert r.basis_plan_id is None and r.plan_use == 0 and r.bridge_supply == 0
    # Approved products switch now; the four in validation switch when qualified, not at end of production.
    reasons = {p.product_id: p.reason for p in r.products}
    assert {p for p, why in reasons.items() if why == "VALIDATION"} == VALIDATING
    assert {p.product_id: p.switch_date for p in r.products if p.reason == "VALIDATION"} == QUALIFIED
    assert all(p.requirement_base == 0 for p in r.products if p.reason == "APPROVED_ALTERNATIVE")
    _check_formula(r)
    assert r.contingency_quantity > 0 and r.contingency_quantity % r.lot_size == 0


def test_buy_shares_the_plans_component_use_and_bridge_buy():
    ctx = _demo_ctx()
    ctx.ensure_strategies()
    plan = ctx.ltb_basis_plan()
    r = ctx.ltb()
    assert r.basis_plan_id == plan.plan_id and r.bridge_supply == plan.inputs.bridge_buy_qty
    usage = {p.product_id: p.usage for p in r.products}
    used = sum(row.built_with_original * usage[row.product_id] for row in plan.products if row.product_id in usage)
    assert abs(r.plan_use - used) <= 1  # the plan's own MCU-X100 use, not on-hand stock counted twice
    assert r.plan_end == "2027-01-04"
    rows = {row.product_id: row for row in plan.products}
    validating = [p for p in r.products if p.reason == "VALIDATION"]
    # Qualified inside the plan: the plan's first week on the alternative. Later: still on the part after the plan.
    assert all(p.switch_date == rows[p.product_id].alternative_from_week for p in validating
               if rows[p.product_id].alternative_from_week)
    late = [p for p in validating if not rows[p.product_id].alternative_from_week]
    assert {p.product_id for p in late} == {"P300", "P500"}
    assert all(p.switch_date > r.plan_end and p.requirement_base > p.plan_use_base for p in late)
    _check_formula(r)
    assert r.options[1].quantity > 0  # validation ends after the deadline, so the base case buys
    # If validation fails, the four products need the part to end of production: reported, not bought.
    assert r.contingency_units > 0 and all(r.contingency_quantity > o.quantity for o in r.options)


def test_buy_follows_the_plan_the_event_works_to():
    ctx = _demo_ctx()
    ctx.ensure_strategies()
    first = ctx.ltb().basis_plan_id
    other = next(p for p in ctx.strategies() if p.plan_id != first)
    ctx.propose(other.plan_id, "Testing a different plan.")
    assert ctx.ltb().basis_plan_id == other.plan_id


def test_deterministic_pick_is_lowest_combined_risk():
    r = _demo_ctx().ltb()
    best = min(r.options, key=risk_key)
    assert r.recommended == best.key and r.method == "deterministic"
    assert f"${best.write_off_cost:,.0f}" in r.rationale


def test_agent_choice_and_procurement_action_use_the_same_quantity():
    ctx = _demo_ctx()
    ctx.choose_ltb("PROTECTIVE", "Shortage is costlier than write-off for strategic customers.")
    pick = next(o for o in ctx.ltb().options if o.key == "PROTECTIVE")
    action = next(a for a in ctx.action_plan(rewrite=False).actions if a.rule == "ltb_allocation")
    assert f"{pick.quantity:,} units" in " ".join(action.facts) and "58 days" in action.reason
    assert ctx.ltb().method == "agent"


def test_workflow_planner_recommends_and_page_shows_it():
    client.post("/api/demo/reset")
    client.post("/api/demo/load")
    with client.stream("POST", "/api/workflow/run", json={"event_id": "EVT-2001"}) as r:
        steps = [json.loads(line[5:]) for line in r.iter_lines() if line.startswith("data:")]
    tools = [s.get("tool") for s in steps if s.get("type") == "tool_call" and s.get("agent") == "production_planner"]
    assert tools[-2:] == ["recommend_last_time_buy", "choose_last_time_buy"]
    view = client.get("/api/planning/EVT-2001").json()
    ltb = view["ltb"]
    assert ltb["basis_plan_id"] == view["proposed_plan_id"]  # the buy and the proposed plan agree
    pick = next(o for o in ltb["options"] if o["key"] == ltb["recommended"])
    actions = client.get("/api/actions?event_id=EVT-2001").json()["actions"]
    ltb_action = next(a for a in actions if a["rule"] == "ltb_allocation")
    assert f"Last-time-buy quantity: {pick['quantity']:,} units" in ltb_action["facts"]
    assert f"Contingency if validation fails: {ltb['contingency_quantity']:,} units" in ltb_action["facts"]
    run = client.get("/api/workflow/EVT-2001").json()
    planner = next(f for f in run["findings"] if f["agent"] == "production_planner")
    assert f"{ltb['contingency_quantity']:,}" in planner["text"] and planner["grounded"]
