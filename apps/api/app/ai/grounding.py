"""Guardrail against invented business values.

Every number in an AI answer must be traceable to a structured tool output or
the event context (allowing for display formatting: percent, $K/$M, rounding).
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any

from app.models.grounding import NumberReference, SourceKind, SourceRef

# A number not glued to letters/hyphens (so P300, MCU-X100, EVT-2001 are ignored).
_NUM = re.compile(
    r"(?<![A-Za-z0-9_\-])(?P<neg>[-−])?\$?(?P<num>\d{1,3}(?:,\d{3})+|\d+)(?:\.(?P<dec>\d+))?"
    r"\s?(?P<suffix>[KkMm](?![A-Za-z])|[萬億]|%|\s?pts?(?![A-Za-z])|\s?percentage points\b)?")
_NUM_IN_TEXT = re.compile(r"-?\d+(?:\.\d+)?")
ALWAYS_OK = {0.0, 1.0, 2.0, 3.0, 100.0}
_MONTH_BEFORE = re.compile(r"(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+$", re.IGNORECASE)
# 2027 年 1 月 30 日: 月 follows the month and precedes the day. "6 個月" is a duration, so it is checked.
_ZH_MONTH_AFTER = re.compile(r"\s?月")
_ZH_MONTH_BEFORE = re.compile(r"月\s?$")
_SCALE = {"m": 1e6, "k": 1e3, "萬": 1e4, "億": 1e8}


def collect_numbers(obj: Any, out: set[float] | None = None) -> set[float]:
    out = set() if out is None else out
    if isinstance(obj, bool):
        return out
    if isinstance(obj, (int, float)):
        out.add(float(obj))
    elif isinstance(obj, str):
        for m in _NUM_IN_TEXT.findall(obj.replace(",", "")):
            out.add(float(m))
    elif isinstance(obj, dict):
        for v in obj.values():
            collect_numbers(v, out)
    elif isinstance(obj, (list, tuple, set)):
        for v in obj:
            collect_numbers(v, out)
    elif hasattr(obj, "model_dump"):
        collect_numbers(obj.model_dump(), out)
    return out


def _candidates(pool: Iterable[float]) -> list[float]:
    cands = []
    for p in pool:
        for v in (p, p * 100.0):
            cands.append(abs(v))
    return cands


@dataclass(frozen=True)
class _Mention:
    raw: str
    target: float
    tol: float


def _mentions(text: str) -> list[_Mention]:
    """Every number in `text` that must be traced (small counts, years and dates are exempt)."""
    out = []
    for m in _NUM.finditer(text):
        raw = m.group(0).strip()
        if _MONTH_BEFORE.search(text[max(0, m.start() - 12):m.start()]):
            continue  # day of month in a written date
        before, after = text[max(0, m.start() - 2):m.start()], text[m.end():]
        if _ZH_MONTH_AFTER.match(after) or _ZH_MONTH_BEFORE.search(before) and after.lstrip().startswith("日"):
            continue  # month or day in a Chinese date
        digits = m.group("num").replace(",", "")
        dec = m.group("dec") or ""
        value = float(f"{digits}.{dec}" if dec else digits)
        suffix = (m.group("suffix") or "").strip().lower()
        scale = _SCALE.get(suffix, 1.0)
        target = value * scale
        # Half a unit in the last shown decimal place, at the shown scale.
        tol = 0.5 * (10 ** -len(dec)) * scale + 1e-9
        if target in ALWAYS_OK or 2000 <= target <= 2100 and not dec:  # small counts, calendar years
            continue
        out.append(_Mention(raw, target, tol))
    return out


def count_figures(text: str) -> int:
    """How many figures in `text` the guardrail traces."""
    return len(_mentions(text))


def unverified_numbers(text: str, pool: set[float]) -> list[str]:
    """Return the raw number strings in `text` that no source value supports."""
    cands = _candidates(pool)
    return [m.raw for m in _mentions(text) if not any(abs(c - m.target) <= m.tol for c in cands)]


# -- number-level references ------------------------------------------------------

# tool -> (human label, origin). Anything not listed is a calculated artifact.
TOOL_SOURCES: dict[str, tuple[str, SourceKind]] = {
    "analyze_change_impact": ("BOM graph trace", "CALCULATED"),
    "calculate_business_impact": ("BOM graph trace", "CALCULATED"),
    "trace_bom_impact": ("BOM graph trace", "CALCULATED"),
    "get_product_impact": ("Impact engine", "CALCULATED"),
    "find_sourcing_options": ("Approved vendors + distributor catalog", "CALCULATED"),
    "get_supplier_performance": ("Supplier KPIs (ERP)", "CALCULATED"),
    "screen_suppliers": ("Sanctions screening", "CALCULATED"),
    "search_supplier_news": ("Supplier news fixture", "FIXTURE"),
    "score_suppliers": ("Weighted supplier scorecard", "CALCULATED"),
    "get_sourcing_assessment": ("Weighted supplier scorecard", "CALCULATED"),
    "forecast_demand": ("Demand forecast model", "CALCULATED"),
    "get_demand_forecast": ("Demand forecast model", "CALCULATED"),
    "calculate_material_requirements": ("Material requirements", "CALCULATED"),
    "get_bridge_supply_options": ("Broker stock (distributor catalog)", "CALCULATED"),
    "optimize_production_plan": ("OR-Tools CP-SAT", "CALCULATED"),
    "get_production_plan": ("OR-Tools CP-SAT", "CALCULATED"),
    "compare_production_strategies": ("OR-Tools CP-SAT", "CALCULATED"),
    "propose_production_plan": ("OR-Tools CP-SAT", "CALCULATED"),
    "recommend_last_time_buy": ("Last-time-buy calculator", "CALCULATED"),
    "choose_last_time_buy": ("Last-time-buy calculator", "CALCULATED"),
    "run_scenario": ("What-if cost engine", "CALCULATED"),
    "generate_action_plan": ("Rule-based action plan", "CALCULATED"),
    "get_action_plan": ("Rule-based action plan", "CALCULATED"),
    "change_notice": ("Supplier notice", "NOTICE"),
    "google_search": ("Web search", "WEB"),
    "event_context": ("Event context", "CALCULATED"),
}


def source_info(tool: str) -> tuple[str, SourceKind]:
    return TOOL_SOURCES.get(tool, (tool.replace("_", " ").capitalize(), "CALCULATED"))


@dataclass(frozen=True)
class SourcedValue:
    value: float
    tool: str
    path: str
    depth: int
    from_text: bool = False  # parsed out of a string (a headline or summary), not a numeric field


def collect_sources(obj: Any, tool: str, path: str = "", depth: int = 0,
                    out: list[SourcedValue] | None = None) -> list[SourcedValue]:
    """Like `collect_numbers`, but remembers which tool and JSON path each value came from."""
    out = [] if out is None else out
    if isinstance(obj, bool):
        return out
    if isinstance(obj, (int, float)):
        out.append(SourcedValue(float(obj), tool, path or "$", depth))
    elif isinstance(obj, str):
        for m in _NUM_IN_TEXT.findall(obj.replace(",", "")):
            out.append(SourcedValue(float(m), tool, path or "$", depth, from_text=True))
    elif isinstance(obj, dict):
        for k, v in obj.items():
            collect_sources(v, tool, f"{path}.{k}" if path else str(k), depth + 1, out)
    elif isinstance(obj, (list, tuple)):
        for i, v in enumerate(obj):
            collect_sources(v, tool, f"{path}[{i}]", depth + 1, out)
    elif hasattr(obj, "model_dump"):
        collect_sources(obj.model_dump(mode="json"), tool, path, depth, out)
    return out


def number_references(text: str, groups: list[list[SourcedValue]]) -> list[NumberReference]:
    """Match every traced number in `text` to a source value.

    `groups` is in priority order (e.g. the writing agent's latest tool output
    first); the first group with a match wins. Within a group a numeric field
    beats a number parsed out of a sentence, a value shown as-is beats one shown
    as a percentage of a fraction, an exact value beats a rounded one, and
    shallower paths beat deeper ones."""
    refs: list[NumberReference] = []
    for m in _mentions(text):
        best: SourcedValue | None = None
        for group in groups:
            hits = []
            for sv in group:
                for scaled, cand in ((0, abs(sv.value)), (1, abs(sv.value) * 100.0)):
                    err = abs(cand - m.target)
                    if err <= m.tol:
                        hits.append(((sv.from_text, scaled, err > 1e-6, sv.depth), sv))
                        break
            if hits:
                best = min(hits, key=lambda h: h[0])[1]
                break
        if best is None:
            refs.append(NumberReference(raw=m.raw, value=m.target, status="UNVERIFIED"))
            continue
        label, kind = source_info(best.tool)
        refs.append(NumberReference(raw=m.raw, value=best.value, status="VERIFIED",
                                    source=SourceRef(tool=best.tool, path=best.path, label=label, kind=kind)))
    return refs


def session_references(text: str, session: Any, context: Any = None) -> list[NumberReference]:
    """References for assistant / explanation text: latest tool call first, then the event context."""
    groups = [collect_sources(out, call["name"]) for call, out in reversed(list(zip(session.calls, session.outputs,
                                                                                     strict=False)))]
    if context is not None:
        groups.append(collect_sources(context, "event_context"))
    return number_references(text, groups)
