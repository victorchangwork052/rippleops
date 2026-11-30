"""Last-time-buy quantity recommendation (deterministic, no solver).

The buy shares the production plan's assumptions, so the two never ask for the same stock twice:

* Inside the 13-week plan, the component need is what the selected plan actually builds with it
  (`built_with_original` × units per product), scaled to the low / base / high demand case.
  On-hand stock and the plan's bridge buy are the supply for it.
* After the plan, a product needs the component until it switches: now if its alternative is
  APPROVED, after its qualification lead time if it is in VALIDATION, and to its end of production
  (`product_lifecycle`) if it has no approved alternative.
* requirement − on-hand − bridge buy, rounded up to the supplier lot size, is the buy.
* The contingency is the extra the VALIDATION products would need if qualification fails (they then
  stay on the component to end of production); it is reported, not bought.

Without a plan, the need starts at the baseline date with on-hand stock as the only supply.
Low / base / high demand come from the forecast interval (or ±15% around the forecast if there is
no interval). Months beyond the forecast horizon repeat the last forecast month.

Three options buy for the low, base and high case. Each is scored on purchase cost, write-off of
excess stock if demand comes in low, and lost margin if demand comes in high. The deterministic
choice is the option with the lowest write-off + lost margin (ties: the smaller buy).
"""

from __future__ import annotations

import math
from datetime import date, timedelta

from app.db.repository import Repository
from app.models.planning import DemandForecast, LastTimeBuy, LtbOption, LtbProduct, ProductionPlan
from app.services.costing import CostEngine

FALLBACK_INTERVAL = 0.15
CASES = ("low", "base", "high")
OPTIONS = (("CONSERVATIVE", "Conservative", "low"), ("BASE", "Base", "base"), ("PROTECTIVE", "Protective", "high"))


def _month_start(d: date) -> date:
    return d.replace(day=1)


def _next_month(d: date) -> date:
    return (d.replace(day=28) + timedelta(days=4)).replace(day=1)


def _monthly(forecast_product, case: str) -> dict[date, float]:
    out = {}
    for pt in forecast_product.points:
        m = date.fromisoformat(pt.month[:10])
        if case == "base":
            out[m] = pt.forecast_qty
        elif pt.upper > pt.lower:
            out[m] = pt.lower if case == "low" else pt.upper
        else:
            out[m] = pt.forecast_qty * (1 - FALLBACK_INTERVAL if case == "low" else 1 + FALLBACK_INTERVAL)
    return out


def demand_between(monthly: dict[date, float], start: date, end: date) -> float:
    """Product demand in [start, end), pro-rata by days; months past the horizon repeat the last one."""
    if end <= start or not monthly:
        return 0.0
    last = monthly[max(monthly)]
    total = 0.0
    m = _month_start(start)
    while m < end:
        nxt = _next_month(m)
        overlap = (min(nxt, end) - max(m, start)).days
        if overlap > 0:
            total += monthly.get(m, last if m > max(monthly) else 0.0) * overlap / (nxt - m).days
        m = nxt
    return total


def _round_up(qty: float, lot: int) -> int:
    return int(math.ceil(qty / lot) * lot) if qty > 0 else 0


def _day(d: date) -> str:
    return f"{d:%b} {d.day}, {d.year}"


def _assumption(part: str, plan: ProductionPlan | None, plan_end: date) -> str:
    if plan is None:
        return (f"No production plan yet: need starts on the baseline date. Products with an approved alternative "
                f"switch now, products in validation switch when qualified, and the rest stay on {part} to end "
                f"of production.")
    return (f"Uses {plan.plan_id}'s {part} use for its {len(plan.weeks)} weeks. After {_day(plan_end)}, "
            f"products switch to {plan.inputs.alternative_part_id} as approved or qualified; the rest stay on "
            f"{part} to end of production.")


def recommend(repo: Repository, part_id: str, alternative: str | None, forecast: DemandForecast,
              last_time_buy_date: date | None, plan: ProductionPlan | None = None) -> LastTimeBuy:
    index = repo.index()
    as_of = index.as_of
    usage = {p.product_id: p.effective_component_qty for p in repo.trace(part_id).products}
    eop = {r.product_id: r.end_of_production_date for r in index.snapshot.product_lifecycle}
    horizon_end = as_of + timedelta(days=int(forecast.horizon_months * 30.4375))
    engine = CostEngine(index)
    plan_start = date.fromisoformat(plan.weeks[0][:10]) if plan else as_of
    plan_end = date.fromisoformat(plan.weeks[-1][:10]) + timedelta(days=7) if plan else as_of
    rows = {r.product_id: r for r in plan.products} if plan else {}
    bridge = float(plan.inputs.bridge_buy_qty or 0) if plan else 0.0

    products: list[LtbProduct] = []
    req = dict.fromkeys(CASES, 0.0)
    in_plan = dict.fromkeys(CASES, 0.0)
    contingency = 0.0
    weighted_margin = high_units = 0.0
    windows: list[tuple[dict[date, float], float, date, date]] = []  # base demand, usage, from, until
    for fp in forecast.products:
        p = fp.product_id
        if p not in usage:
            continue
        approval = index.approval_for(part_id, alternative, p) if alternative else None
        status = approval.approval_status if approval else None
        if status == "APPROVED":
            switch, reason = as_of, "APPROVED_ALTERNATIVE"
        elif status == "VALIDATION_REQUIRED":
            switch, reason = as_of + timedelta(days=approval.qualification_lead_time_days), "VALIDATION"
        else:
            switch, reason = eop.get(p, horizon_end), "END_OF_PRODUCTION"
        row = rows.get(p)
        if reason == "VALIDATION" and row is not None and row.alternative_from_week:
            switch = date.fromisoformat(row.alternative_from_week[:10])  # the plan's first week on the alternative
        until = min(switch, eop.get(p, switch))
        monthly = {c: _monthly(fp, c) for c in CASES}
        # Inside the plan: what the plan builds with the component, scaled to each demand case.
        base_window = demand_between(monthly["base"], plan_start, plan_end)
        plan_use = dict.fromkeys(CASES, 0.0)
        if row is not None and base_window > 0:
            for c in CASES:
                scale = demand_between(monthly[c], plan_start, plan_end) / base_window
                plan_use[c] = row.built_with_original * usage[p] * scale
        # After the plan: demand until the product switches or ends production.
        after = {c: demand_between(monthly[c], plan_end, until) * usage[p] for c in CASES}
        need = {c: plan_use[c] + after[c] for c in CASES}
        for c in CASES:
            req[c] += need[c]
            in_plan[c] += plan_use[c]
        if reason == "VALIDATION":
            # If qualification fails: units the plan builds on the alternative, plus demand from the
            # switch (or plan end) to end of production.
            built_alt = (row.built_with_alternative if row is not None else 0.0) * usage[p]
            stay = demand_between(monthly["base"], max(plan_end, switch), eop.get(p, horizon_end)) * usage[p]
            contingency += built_alt + stay
        if need["high"] > 0:
            margin = index.selling_price[p] - engine.cost(p).total
            weighted_margin += need["high"] * margin / usage[p]
            high_units += need["high"]
            windows.append((monthly["base"], usage[p], plan_end, until))
        # The plan may keep using up stock after a product could switch, so it needs the part until then.
        last_use = max(until, plan_end) if plan_use["base"] > 0 else until
        products.append(LtbProduct(
            product_id=p, usage=usage[p], reason=reason,
            needs_until=None if last_use <= as_of else last_use.isoformat(),
            switch_date=None if reason == "END_OF_PRODUCTION" else switch.isoformat(),
            plan_use_base=round(plan_use["base"]),
            requirement_low=round(need["low"]), requirement_base=round(need["base"]),
            requirement_high=round(need["high"])))

    sp = index.supplier_part[part_id]
    lot = int(sp.minimum_order_qty or 1)
    price = sp.current_unit_price
    on_hand = index.available_qty.get(part_id, 0.0)
    supply = on_hand + bridge
    margin_per_unit = weighted_margin / high_units if high_units else 0.0

    def weeks_of_coverage(stock: float) -> float:
        """Weeks from the baseline until `stock` runs out: plan use first, then demand to each switch."""
        left = stock - in_plan["base"]
        if left < 0:
            return float(max(0, math.floor((plan_end - as_of).days / 7 * stock / max(in_plan["base"], 1))))
        week = (plan_end - as_of).days // 7
        last = max((u for *_, u in windows), default=plan_end)
        while left > 0 and as_of + timedelta(weeks=week) < last:
            start = as_of + timedelta(weeks=week)
            left -= sum(demand_between(m, max(start, f), min(start + timedelta(weeks=1), u)) * use
                        for m, use, f, u in windows)
            week += 1
        return float(week)

    options = []
    for key, label, case in OPTIONS:
        qty = _round_up(req[case] - supply, lot)
        excess = max(0.0, supply + qty - req["low"])
        short = max(0.0, req["high"] - supply - qty)
        options.append(LtbOption(
            key=key, label=label, demand_case=case, requirement=round(req[case]), quantity=qty,
            purchase_cost=round(qty * price, 2), excess_units=round(excess), write_off_cost=round(excess * price, 2),
            shortfall_units=round(short), lost_margin=round(short * margin_per_unit, 2),
            weeks_of_coverage=weeks_of_coverage(supply + qty)))
    best = min(options, key=risk_key)
    return LastTimeBuy(
        part_id=part_id, as_of=as_of.isoformat(),
        last_time_buy_date=last_time_buy_date.isoformat() if last_time_buy_date else None,
        days_remaining=(last_time_buy_date - as_of).days if last_time_buy_date else None,
        on_hand=on_hand, lot_size=lot, unit_price=price,
        interval=(f"{forecast.model} {forecast.confidence_level * 100:.0f}% interval" if forecast.confidence_level
                  else f"±{FALLBACK_INTERVAL * 100:.0f}% around the forecast"),
        assumption=_assumption(part_id, plan, plan_end), products=products, options=options, recommended=best.key,
        rationale=deterministic_rationale(best), method="deterministic",
        alternative_part_id=alternative, basis_plan_id=plan.plan_id if plan else None,
        plan_end=plan_end.isoformat() if plan else None,
        plan_use=round(in_plan["base"]), bridge_supply=bridge,
        contingency_units=round(contingency), contingency_quantity=_round_up(contingency, lot))


def risk_key(o: LtbOption) -> tuple:
    """Lowest write-off + lost margin; then the smaller buy; then the forecast (base) case."""
    return (o.write_off_cost + o.lost_margin, o.quantity, o.demand_case != "base")


def deterministic_rationale(best: LtbOption) -> str:
    return (f"{best.label} has the lowest combined risk: ${best.write_off_cost:,.0f} of write-off if demand comes in "
            f"low and ${best.lost_margin:,.0f} of lost margin if it comes in high.")
