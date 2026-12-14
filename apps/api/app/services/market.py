"""Market intelligence from Google Search grounding.

The suppliers in the dataset are fictional, so their names are never searched.
The `market_intelligence` agent searches real topics derived from the event
instead: the component category, the commodity with the largest cost share in
the affected BOMs (or the commodities a scenario moved), and the shipping lanes
the component travels on.

Only sentences that Gemini's `grounding_metadata` ties to at least one web
source become findings; every other sentence (and any number in it) is
dropped. Without Gemini, or when search fails or cites nothing, the cached
fixture is shown and labelled "Cached".
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from functools import lru_cache
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from app.models.workflow import MarketFinding, MarketSignals, MarketSource
from app.services.response import EventContext

CACHE_FILE = Path(__file__).resolve().parent.parent / "integrations" / "fixtures" / "market_signals.json"
MAX_FINDINGS = 5
MIN_FINDINGS = 1  # fewer cited sentences than this falls back to the cache


def _component_topic(ctx: EventContext) -> str:
    item = ctx.repo.index().items[ctx.part_id]
    category = (item.description or item.item_name).split(".")[0].strip()
    return f"{category} supply, lead times and allocation"


def _material_cost(ctx: EventContext) -> dict[str, float]:
    """Raw-material cost per unit, summed over the affected finished goods' BOMs."""
    index = ctx.repo.index()
    cost: dict[str, float] = defaultdict(float)

    def walk(item: str, qty: float) -> None:
        for exp in index.exposures.get(item, []):
            cost[exp.material_code] += qty * exp.material_weight_kg * index.material_price.get(exp.material_code, 0.0)
        for edge in index.children.get(item, []):
            walk(edge.child_item_id, qty * edge.qty_per_parent)

    for product in ctx.product_ids():
        walk(product, 1.0)
    return dict(cost)


def market_topics(ctx: EventContext) -> list[str]:
    """Real-world search topics for the event, in a fixed order."""
    index = ctx.repo.index()
    scenario = next((s for s in ctx.store.list_scenarios(ctx.event_id)
                     if s.inputs.commodity_adjustments or s.inputs.freight_adjustments), None)
    materials = [m for m, v in (scenario.inputs.commodity_adjustments.items() if scenario else []) if v]
    if not materials:
        cost = _material_cost(ctx)
        materials = [max(cost, key=cost.get)] if cost else []
    lane_ids = [ln for ln, v in (scenario.inputs.freight_adjustments.items() if scenario else []) if v]
    if not lane_ids:
        sp = index.supplier_part.get(ctx.part_id)
        lane_ids = [sp.shipping_lane_id] if sp and sp.shipping_lane_id else []
    lanes = {ln.shipping_lane_id: ln for ln in index.snapshot.shipping_lanes}
    topics = [_component_topic(ctx)]
    topics += [f"{m.lower()} price trend" for m in materials]
    topics += [f"{lanes[ln].origin} to {lanes[ln].destination} {lanes[ln].mode.lower()} freight rates"
               for ln in lane_ids if ln in lanes]
    return topics


def _domain(web: Any) -> str:
    domain = getattr(web, "domain", None) or ""
    if domain:
        return domain
    host = urlparse(getattr(web, "uri", "") or "").hostname or ""
    title = getattr(web, "title", "") or ""
    # Vertex AI returns a redirect URI; its title is the publisher's domain.
    return title if "." in title and " " not in title else host


def _sentence(text: str) -> str:
    text = text.strip()
    if text[-1:] in ".!?。！？":
        return text
    return text + ("。" if re.search(r"[\u3400-\u9fff]", text) else ".")


def findings_from_grounding(metadata: Any) -> list[MarketFinding]:
    """One finding per cited sentence, in the order Gemini wrote them."""
    if metadata is None:
        return []
    chunks = metadata.grounding_chunks or []
    order: list[str] = []
    cited: dict[str, list[int]] = defaultdict(list)
    for support in metadata.grounding_supports or []:
        text = ((support.segment.text if support.segment else "") or "").strip()
        if not text or not support.grounding_chunk_indices:
            continue
        if text not in cited:
            order.append(text)
        for i in support.grounding_chunk_indices:
            if i not in cited[text]:
                cited[text].append(i)
    out: list[MarketFinding] = []
    for text in order:
        sources = []
        for i in cited[text]:
            web = chunks[i].web if i < len(chunks) and chunks[i].web else None
            if web is None or not web.uri:
                continue
            sources.append(MarketSource(title=web.title or _domain(web), domain=_domain(web), url=web.uri))
        if sources:
            out.append(MarketFinding(text=_sentence(text), sources=sources))
        if len(out) == MAX_FINDINGS:
            break
    return out


def live_signals(ctx: EventContext, metadata: Any) -> MarketSignals | None:
    findings = findings_from_grounding(metadata)
    if len(findings) < MIN_FINDINGS:
        return None
    entry = metadata.search_entry_point.rendered_content if metadata.search_entry_point else None
    return MarketSignals(status="LIVE", topics=market_topics(ctx), findings=findings,
                         queries=list(metadata.web_search_queries or []), search_entry_point_html=entry)


@lru_cache
def _cache() -> dict:
    return json.loads(CACHE_FILE.read_text(encoding="utf-8"))


def cached_signals(ctx: EventContext, notice: str) -> MarketSignals:
    data = _cache()
    return MarketSignals(status="CACHED", topics=market_topics(ctx),
                         findings=[MarketFinding(text=_sentence(f["text"]), sources=f["sources"])
                                   for f in data["findings"]],
                         queries=data.get("queries", []), captured_at=data.get("captured_at"), notice=notice)


def finding_text(signals: MarketSignals) -> str:
    """The agent's finding: the cited sentences only."""
    return " ".join(f.text for f in signals.findings)
