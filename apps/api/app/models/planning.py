from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

ForecastMethod = Literal["bigquery_timesfm", "seasonal_trend"]


class HistoryPoint(BaseModel):
    month: str
    qty: float


class ForecastPoint(BaseModel):
    month: str
    plan_qty: float
    forecast_qty: float
    lower: float
    upper: float


class ProductForecast(BaseModel):
    product_id: str
    name: str
    history: list[HistoryPoint]
    points: list[ForecastPoint]
    plan_total: float
    forecast_total: float
    delta_pct: float  # statistical forecast vs. demand plan


class DemandForecast(BaseModel):
    method: ForecastMethod
    model: str
    horizon_months: int
    confidence_level: float
    products: list[ProductForecast]
    notice: str | None = None


class MaterialWeek(BaseModel):
    week: str
    requirement: float  # component units needed by the current work orders
    requirement_forecast: float  # same, with demand scaled to the statistical forecast
    projected_available: float
    projected_available_forecast: float


class MaterialPlan(BaseModel):
    part_id: str
    available_qty: float
    weeks: list[MaterialWeek]
    total_requirement: float
    stockout_week: str | None
    stockout_week_forecast: str | None
    products: dict[str, float]  # component units per product over the plan horizon


class PlanKpis(BaseModel):
    demand_units: float
    built_units: float
    unmet_units: float
    fill_rate: float
    affected_fill_rate: float
    strategic_fill_rate: float
    late_unit_weeks: float
    gross_margin: float  # after any bridge-buy premium
    bridge_premium: float
    component_used: float
    component_supply: float
    component_remaining: float
    alternative_used: float
    units_moved: float = 0  # units built in a different week or on a different line than scheduled
    work_orders_changed: int = 0


class LineWeekLoad(BaseModel):
    line_id: str
    week: str
    capacity_hours: float
    planned_hours: float
    utilization: float


class ProductPlanRow(BaseModel):
    product_id: str
    name: str
    affected: bool
    strategic: bool
    primary_line: str
    demand: float
    baseline_built: float
    built: float
    built_with_original: float
    built_with_alternative: float
    built_on_alternate_line: float
    unmet: float
    alternative_from_week: str | None  # first week the alternative may be used
    unit_margin_original: float
    unit_margin_alternative: float | None


class ScheduleCell(BaseModel):
    product_id: str
    line_id: str
    week: str
    qty: float
    alternative_qty: float


class PlanChange(BaseModel):
    kind: Literal["SWITCH_COMPONENT", "RESERVE_STOCK", "MOVE_LINE", "UNMET_DEMAND", "BRIDGE_BUY"]
    product_ids: list[str]
    units: float
    description: str


class SolverInfo(BaseModel):
    name: str
    status: str
    objective: float
    variables: int
    constraints: int
    solve_ms: int
    gap_limit: float  # OPTIMAL means within this relative gap of the proven bound


class PlanInputs(BaseModel):
    part_id: str
    alternative_part_id: str | None
    bridge_buy_qty: int
    bridge_arrival_week: str | None
    component_on_hand: float
    alternative_early_supply: float
    alternative_lead_time_weeks: int


PlanStrategy = Literal["MARGIN", "SERVICE", "STABILITY"]


class ProductionPlan(BaseModel):
    plan_id: str
    event_id: str | None
    strategy: PlanStrategy = "MARGIN"
    recommended: bool = False
    recommendation_rationale: str | None = None
    label: str
    weeks: list[str]
    inputs: PlanInputs
    solver: SolverInfo
    baseline: PlanKpis
    optimized: PlanKpis
    products: list[ProductPlanRow]
    schedule: list[ScheduleCell]
    line_loads: list[LineWeekLoad]
    baseline_line_loads: list[LineWeekLoad]  # work orders as scheduled, before re-planning
    lines: dict[str, str]
    changes: list[PlanChange]
    status: Literal["DRAFT", "PROPOSED", "APPROVED", "REJECTED"] = "DRAFT"
    proposal_note: str | None = None
    decided_by: str | None = None
    decided_at: str | None = None
    decision_reason: str | None = None


class PlanDecision(BaseModel):
    decision: Literal["APPROVED", "REJECTED"]
    decided_by: str = "Operations Manager"
    reason: str | None = None  # required when approving a plan that is not the recommended one


# -- last-time buy --------------------------------------------------------------

LtbOptionKey = Literal["CONSERVATIVE", "BASE", "PROTECTIVE"]


class LtbProduct(BaseModel):
    product_id: str
    usage: float  # component units per product unit
    needs_until: str | None  # date the product stops needing the component (None = switches now)
    reason: Literal["APPROVED_ALTERNATIVE", "VALIDATION", "END_OF_PRODUCTION"]
    switch_date: str | None = None  # when it moves to the alternative (None = stays to end of production)
    plan_use_base: float = 0  # component units the production plan builds it with, base demand
    requirement_low: float
    requirement_base: float
    requirement_high: float


class LtbOption(BaseModel):
    key: LtbOptionKey
    label: str
    demand_case: Literal["low", "base", "high"]
    requirement: float  # component units needed in that demand case
    quantity: int  # units to buy, rounded up to the supplier lot size
    purchase_cost: float
    excess_units: float  # left over if demand comes in low
    write_off_cost: float
    shortfall_units: float  # missing if demand comes in high
    lost_margin: float
    weeks_of_coverage: float  # on-hand + quantity at base demand


class LastTimeBuy(BaseModel):
    part_id: str
    as_of: str
    last_time_buy_date: str | None
    days_remaining: int | None
    on_hand: float
    lot_size: int
    unit_price: float
    interval: str  # how the low / high demand cases were set
    assumption: str
    products: list[LtbProduct]
    options: list[LtbOption]
    recommended: LtbOptionKey
    rationale: str
    method: Literal["agent", "deterministic"]
    alternative_part_id: str | None = None
    basis_plan_id: str | None = None  # production plan whose component use the buy is based on
    plan_end: str | None = None  # end of that plan's horizon
    plan_use: float = 0  # component units the plan uses within its horizon, base demand
    bridge_supply: float = 0  # broker units the plan buys, counted as supply
    contingency_units: float = 0  # extra need if the products in validation fail qualification
    contingency_quantity: int = 0  # that extra, rounded up to supplier lots (not bought)
