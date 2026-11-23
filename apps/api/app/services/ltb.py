"""Last-time-buy quantity recommendation (deterministic, no solver).

requirement = Σ over affected products of demand until the product stops
needing the component × component units per product, minus on-hand stock,
rounded up to the supplier lot size.

* A product with an APPROVED alternative switches now and needs nothing more.
* Any other product has no approved alternative and stays on the component
  until its end-of-production date (`product_lifecycle`).
* Low / base / high demand come from the forecast interval (or ±15% around
  the forecast if there is no interval). Months beyond the forecast horizon
  repeat the last forecast month.

Three options buy for the low, base and high case. Each is scored on purchase
cost, write-off of excess stock if demand comes in low, and lost margin if
demand comes in high. The deterministic choice is the option with the lowest
write-off + lost margin (ties: the smaller buy).
"""

from __future__ import annotations

import math
from datetime import date, timedelta

from app.db.repository import Repository
from app.models.planning import DemandForecast, LastTimeBuy, LtbOption, LtbProduct
from app.services.costing import CostEngine

FALLBACK_INTERVAL = 0.15
CASES = ("low", "base", "high")
OPTIONS = (("CONSERVATIVE", "Conservative", "low"), ("BASE", "Base", "base"), ("PROTECTIVE", "Protective", "high"))
ASSUMPTION = ("Products without an approved alternative stay on {part} until their end of production; "
              "products with an approved alternative switch now.")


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


def recommend(repo: Repository, part_id: str, alternative: str | None, forecast: DemandForecast,
              last_time_buy_date: date | None) -> LastTimeBuy:
    index = repo.index()
    as_of = index.as_of
    usage = {p.product_id: p.effective_component_qty for p in repo.trace(part_id).products}
    eop = {r.product_id: r.end_of_production_date for r in index.snapshot.product_lifecycle}
    horizon_end = as_of + timedelta(days=int(forecast.horizon_months * 30.4375))
    engine = CostEngine(index)

    products: list[LtbProduct] = []
    req = dict.fromkeys(CASES, 0.0)
    weighted_margin = high_units = 0.0
    windows: list[tuple[dict[date, float], float, date]] = []  # base monthly demand, usage, needs-until
    for fp in forecast.products:
        p = fp.product_id
        if p not in usage:
            continue
        approval = index.approval_for(part_id, alternative, p) if alternative else None
        if approval is not None and approval.approval_status == "APPROVED":
            until, reason = as_of, "APPROVED_ALTERNATIVE"
        else:
            until, reason = eop.get(p, horizon_end), "END_OF_PRODUCTION"
        need = {c: demand_between(_monthly(fp, c), as_of, until) * usage[p] for c in CASES}
        for c in CASES:
            req[c] += need[c]
        if need["high"] > 0:
            margin = index.selling_price[p] - engine.cost(p).total
            weighted_margin += need["high"] * margin / usage[p]
            high_units += need["high"]
            windows.append((_monthly(fp, "base"), usage[p], until))
        products.append(LtbProduct(
            product_id=p, usage=usage[p], needs_until=None if until <= as_of else until.isoformat(), reason=reason,
            requirement_low=round(need["low"]), requirement_base=round(need["base"]),
            requirement_high=round(need["high"])))

    sp = index.supplier_part[part_id]
    lot = int(sp.minimum_order_qty or 1)
    price = sp.current_unit_price
    on_hand = index.available_qty.get(part_id, 0.0)
    margin_per_unit = weighted_margin / high_units if high_units else 0.0

    def weeks_of_coverage(stock: float) -> float:
        week, left = 0, stock
        last = max((u for _, _, u in windows), default=as_of)
        while left > 0 and as_of + timedelta(weeks=week) < last:
            start = as_of + timedelta(weeks=week)
            left -= sum(demand_between(m, start, min(start + timedelta(weeks=1), u)) * use for m, use, u in windows)
            week += 1
        return float(week)

    options = []
    for key, label, case in OPTIONS:
        qty = _round_up(req[case] - on_hand, lot)
        excess = max(0.0, on_hand + qty - req["low"])
        short = max(0.0, req["high"] - on_hand - qty)
        options.append(LtbOption(
            key=key, label=label, demand_case=case, requirement=round(req[case]), quantity=qty,
            purchase_cost=round(qty * price, 2), excess_units=round(excess), write_off_cost=round(excess * price, 2),
            shortfall_units=round(short), lost_margin=round(short * margin_per_unit, 2),
            weeks_of_coverage=weeks_of_coverage(on_hand + qty)))
    best = min(options, key=lambda o: (o.write_off_cost + o.lost_margin, o.quantity))
    return LastTimeBuy(
        part_id=part_id, as_of=as_of.isoformat(),
        last_time_buy_date=last_time_buy_date.isoformat() if last_time_buy_date else None,
        days_remaining=(last_time_buy_date - as_of).days if last_time_buy_date else None,
        on_hand=on_hand, lot_size=lot, unit_price=price,
        interval=(f"{forecast.model} {forecast.confidence_level * 100:.0f}% interval" if forecast.confidence_level
                  else f"±{FALLBACK_INTERVAL * 100:.0f}% around the forecast"),
        assumption=ASSUMPTION.format(part=part_id), products=products, options=options, recommended=best.key,
        rationale=deterministic_rationale(best), method="deterministic")


def deterministic_rationale(best: LtbOption) -> str:
    return (f"{best.label} has the lowest combined risk: ${best.write_off_cost:,.0f} of write-off if demand comes in "
            f"low and ${best.lost_margin:,.0f} of lost margin if it comes in high.")
