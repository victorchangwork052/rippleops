"""Number-level source references for AI text."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

SourceKind = Literal["CALCULATED", "NOTICE", "WEB", "FIXTURE"]


class SourceRef(BaseModel):
    tool: str  # tool name, or the artifact the value came from
    path: str  # JSON path inside that output, e.g. products[3].inventory_coverage_days
    label: str  # human label of the tool, e.g. "BigQuery Graph trace"
    kind: SourceKind


class NumberReference(BaseModel):
    raw: str  # the number exactly as written in the text
    value: float  # the matched source value
    status: Literal["VERIFIED", "UNVERIFIED"]
    source: SourceRef | None = None
