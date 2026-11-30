"""One place to compute (and cache) the response artifacts for an event.

The API routes and the ADK agent tools both go through `EventContext`, so a
number shown on a page is the same number an agent saw in its tool output.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from app.ai.grounding import collect_numbers, unverified_numbers
from app.config import Settings
from app.db.repository import Repository
from app.integrations.providers import Integrations, get_integrations
from app.models.actions import ActionPlan
from app.models.events import ChangeEventOut
from app.models.impact import ImpactAnalysis
from app.models.planning import DemandForecast, LastTimeBuy, LtbOptionKey, MaterialPlan, ProductionPlan
from app.models.scenario import ScenarioRequest, ScenarioResult
from app.models.sourcing import SourcingResult, SupplierAssessment, SupplierEvidence
from app.services import forecast as forecast_service
from app.services import ltb as ltb_service
from app.services import planning, sourcing
from app.services.actions import build_plan
from app.services.scenario import run_scenario
from app.services.store import DemoStore


def _money(x: float) -> str:
    return f"${x / 1_000_000:.2f}M" if abs(x) >= 1_000_000 else f"${x:,.0f}"


def proposed_plan(store: DemoStore, event_id: str) -> ProductionPlan | None:
    """The event's approved production plan, else the latest proposed one."""
    plans = store.event_plans(event_id)
    for status in ("APPROVED", "PROPOSED"):
        match = [p for p in plans if p.status == status]
        if match:
            return match[-1]
    return None


def strategy_rationale(pick: ProductionPlan, plans: list[ProductionPlan]) -> str:
    """The calculated rationale for the deterministic pick (no Gemini)."""
    o = pick.optimized
    label = planning.STRATEGIES[pick.strategy].label
    text = (f"{label} fills {o.affected_fill_rate:.1%} of affected demand with {_money(o.gross_margin)} gross "
            f"margin and moves {o.units_moved:,.0f} units")
    text += f", with a {pick.inputs.bridge_buy_qty:,}-unit bridge buy." if pick.inputs.bridge_buy_qty else "."
    others = [p for p in plans if p.plan_id != pick.plan_id]
    if others:
        text += " It has the best affected fill rate" + (
            "; ties go to higher margin, then fewer units moved." if any(
                p.optimized.affected_fill_rate == o.affected_fill_rate for p in others) else ".")
    return text

EVIDENCE_PARTS = ("performance", "sanctions", "news")


@dataclass
class EventContext:
    repo: Repository
    store: DemoStore
    settings: Settings
    event: ChangeEventOut
    integrations: Integrations = field(default_factory=get_integrations)
    _evidence: dict[str, SupplierEvidence] = field(default_factory=dict)
    _evidence_parts: set[str] = field(default_factory=set)

    @property
    def event_id(self) -> str:
        return self.event.event_id

    # -- impact -----------------------------------------------------------

    def analysis(self, refresh: bool = False) -> ImpactAnalysis:
        if not refresh and self.event_id in self.store.analyses:
            return self.store.analyses[self.event_id]
        from app.api.routes_core import analyze_event  # local import: routes depend on this module

        return analyze_event(self.store, self.repo, self.settings, self.event_id)

    @property
    def part_id(self) -> str:
        return self.analysis().component.part_id

    def product_ids(self) -> list[str]:
        return [p.product_id for p in self.analysis().products]

    def alternative(self) -> str | None:
        return self.event.recommended_alternative_item_id or self.analysis().summary.replacement_part_id

    # -- sourcing ---------------------------------------------------------

    def sourcing(self) -> SourcingResult:
        if self.event_id not in self.store.sourcing:
            self.store.sourcing[self.event_id] = sourcing.find_sourcing_options(
                self.repo.index(), self.integrations, self.part_id, self.product_ids(), self.event_id)
        return self.store.sourcing[self.event_id]

    def evidence(self, part: str) -> list[SupplierEvidence]:
        """Collect one kind of supplier evidence and merge it into the running set."""
        for ev in sourcing.gather_evidence(self.repo.index(), self.integrations, self.sourcing(), (part,)):
            cur = self._evidence.get(ev.supplier_id)
            if cur is None:
                self._evidence[ev.supplier_id] = ev
                continue
            if part == "performance":
                cur.performance = ev.performance
            elif part == "sanctions":
                cur.sanctions_screened, cur.sanctions_hits = True, ev.sanctions_hits
            else:
                cur.news = ev.news
        self._evidence_parts.add(part)
        return list(self._evidence.values())

    def assessment(self) -> SupplierAssessment:
        for part in EVIDENCE_PARTS:
            if part not in self._evidence_parts:
                self.evidence(part)
        result = sourcing.score_candidates(self.repo.index(), self.sourcing(), list(self._evidence.values()),
                                           sourcing.providers_of(self.integrations))
        self.store.assessments[self.event_id] = result
        return result

    def cached_assessment(self) -> SupplierAssessment:
        return self.store.assessments.get(self.event_id) or self.assessment()

    # -- planning ---------------------------------------------------------

    def forecast(self) -> DemandForecast:
        if self.event_id not in self.store.forecasts:
            self.store.forecasts[self.event_id] = forecast_service.forecast_demand(
                self.repo, self.product_ids(), self.settings.demand_horizon_months)
        return self.store.forecasts[self.event_id]

    def materials(self) -> MaterialPlan:
        if self.event_id not in self.store.material_plans:
            self.store.material_plans[self.event_id] = planning.material_plan(self.repo, self.part_id, self.forecast())
        return self.store.material_plans[self.event_id]

    def _cached_plan(self, bridge_buy_qty: int, strategy: str) -> ProductionPlan | None:
        for existing in self.store.event_plans(self.event_id):
            if (existing.inputs.bridge_buy_qty == bridge_buy_qty and existing.strategy == strategy
                    and existing.status != "REJECTED"):
                return existing
        return None

    def optimize(self, bridge_buy_qty: int = 0, label: str = "", strategy: str = "MARGIN") -> ProductionPlan:
        existing = self._cached_plan(bridge_buy_qty, strategy)
        if existing:
            return existing
        plan = planning.optimize_production(
            self.repo, self.integrations, self.part_id, self.alternative(), bridge_buy_qty,
            plan_id=self.store.next_plan_id(self.event_id), event_id=self.event_id, label=label, strategy=strategy)
        self.store.save_production_plan(plan)
        return plan

    def compare_strategies(self, bridge_buy_qty: int) -> list[ProductionPlan]:
        """Margin, delivery and stability plans for the chosen bridge buy (cached like every plan)."""
        cached = self.store.strategy_sets.get(self.event_id)
        if cached and cached[0] == bridge_buy_qty:
            return [self.store.get_production_plan(pid) for pid in cached[1]]
        out = []
        for plan in planning.strategy_plans(self.repo, self.integrations, self.part_id, self.alternative(),
                                            bridge_buy_qty):
            existing = self._cached_plan(plan.inputs.bridge_buy_qty, plan.strategy)
            if existing is None:
                existing = plan.model_copy(update={"plan_id": self.store.next_plan_id(self.event_id),
                                                   "event_id": self.event_id})
                self.store.save_production_plan(existing)
            out.append(existing)
        self.store.strategy_sets[self.event_id] = (bridge_buy_qty, [p.plan_id for p in out])
        return out

    def ensure_strategies(self) -> list[ProductionPlan]:
        """The strategy comparison for the Planning page. Without a workflow run, compare at no bridge
        buy and mark the deterministic pick as recommended (nothing is proposed)."""
        plans = self.strategies()
        if plans:
            return plans
        plans = self.compare_strategies(0)
        pick = planning.deterministic_strategy(plans)
        self.store.set_plan_status(pick.plan_id, recommended=True,
                                   recommendation_rationale=strategy_rationale(pick, plans))
        return self.strategies()

    def strategies(self) -> list[ProductionPlan]:
        cached = self.store.strategy_sets.get(self.event_id)
        return [self.store.get_production_plan(pid) for pid in cached[1]] if cached else []

    def propose(self, plan_id: str, note: str, recommend: bool = False) -> ProductionPlan:
        """Submit a plan for approval. With `recommend`, it also becomes the planner's recommended
        strategy, and `note` its rationale (replaced by the calculated one if it quotes a figure
        no tool returned)."""
        plan = self.store.get_production_plan(plan_id)
        if plan.event_id != self.event_id:
            raise planning.PlanningInputError(f"{plan_id} belongs to another event.")
        for other in self.store.event_plans(self.event_id):
            if other.plan_id != plan_id and other.status == "PROPOSED":
                self.store.set_plan_status(other.plan_id, status="DRAFT")
        update: dict[str, Any] = {"status": "PROPOSED", "proposal_note": note}
        if recommend and plan_id in [p.plan_id for p in self.strategies()]:
            if unverified_numbers(note, collect_numbers(self.numbers_pool())):
                note = strategy_rationale(plan, self.strategies())
            for other in self.strategies():
                if other.plan_id != plan_id:
                    self.store.set_plan_status(other.plan_id, recommended=False, recommendation_rationale=None)
            update |= {"recommended": True, "recommendation_rationale": note, "proposal_note": note}
        return self.store.set_plan_status(plan_id, **update)

    def proposed_plan(self) -> ProductionPlan | None:
        return proposed_plan(self.store, self.event_id)

    def ltb_basis_plan(self) -> ProductionPlan | None:
        """The plan the last-time buy shares assumptions with: approved, else proposed, else recommended."""
        plans = self.store.event_plans(self.event_id)
        for status in ("APPROVED", "PROPOSED"):
            hit = next((p for p in plans if p.status == status), None)
            if hit:
                return hit
        return next((p for p in self.strategies() if p.recommended), None)

    def ltb(self) -> LastTimeBuy:
        """Last-time-buy options, based on the plan the event is working to; the deterministic
        recommendation until an agent chooses one. Recalculated when that plan changes."""
        basis = self.ltb_basis_plan()
        cached = self.store.ltb.get(self.event_id)
        if cached is None or cached.basis_plan_id != (basis.plan_id if basis else None):
            self.store.ltb[self.event_id] = ltb_service.recommend(
                self.repo, self.part_id, self.alternative(), self.forecast(), self.event.last_time_buy_date, basis)
        return self.store.ltb[self.event_id]

    def choose_ltb(self, option: LtbOptionKey, rationale: str) -> LastTimeBuy:
        current = self.ltb()
        if option not in {o.key for o in current.options}:
            raise planning.PlanningInputError(f"Unknown last-time-buy option '{option}'.")
        chosen = current.model_copy(update={"recommended": option, "rationale": rationale, "method": "agent"})
        self.store.ltb[self.event_id] = chosen
        return chosen

    # -- response ---------------------------------------------------------

    def scenario(self) -> ScenarioResult:
        history = self.store.list_scenarios(self.event_id)
        if history:
            return history[0]
        a = self.analysis()
        req = ScenarioRequest(event_id=self.event_id, replacement_part_id=a.summary.replacement_part_id,
                              margin_threshold=a.summary.margin_threshold)
        result = run_scenario(self.repo, self.part_id, req, self.settings.demand_horizon_months)
        self.store.save_scenario(result)
        return result

    def action_plan(self, rewrite: bool = True) -> ActionPlan:
        plan = build_plan(self.event, self.analysis(), self.scenario(),
                          self.store.assessments.get(self.event_id), self.proposed_plan(), rewrite=rewrite,
                          ltb=self.ltb() if self.alternative() else None)
        self.store.save_plan(plan)
        return plan

    def named_artifacts(self) -> list[tuple[str, Any]]:
        """Every artifact the agents may quote numbers from, with the tool that produced it."""
        items: list[tuple[str, Any]] = [("change_notice", self.event.model_dump(mode="json"))]
        if self.event_id in self.store.analyses:
            items.append(("analyze_change_impact", self.store.analyses[self.event_id].model_dump(mode="json")))
        for tool, store_dict in (("find_sourcing_options", self.store.sourcing),
                                 ("score_suppliers", self.store.assessments),
                                 ("forecast_demand", self.store.forecasts),
                                 ("calculate_material_requirements", self.store.material_plans),
                                 ("generate_action_plan", self.store.action_plans)):
            if self.event_id in store_dict:
                items.append((tool, store_dict[self.event_id].model_dump(mode="json")))
        items += [("optimize_production_plan", p.model_dump(mode="json"))
                  for p in self.store.event_plans(self.event_id)]
        if self.event_id in self.store.ltb:
            items.append(("recommend_last_time_buy", self.store.ltb[self.event_id].model_dump(mode="json")))
        return items

    def numbers_pool(self) -> list[Any]:
        """Everything the agents may quote numbers from."""
        return [obj for _, obj in self.named_artifacts()]
