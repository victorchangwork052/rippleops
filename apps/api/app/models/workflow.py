from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel

from app.models.grounding import NumberReference

StepType = Literal["run_started", "agent_started", "tool_call", "tool_result", "agent_finished", "run_finished",
                   "guardrail", "error"]


class GuardrailEvent(BaseModel):
    """The grounding guardrail replaced a text because it quoted figures no tool returned."""
    agent: str
    at_ms: int
    original_text: str
    unverified_values: list[str]
    replacement_text: str


class AgentNode(BaseModel):
    name: str
    label: str
    kind: Literal["sequential", "parallel", "llm"]
    description: str
    tools: list[str] = []
    thinking_level: Literal["low", "high"] | None = None  # LLM agents only
    children: list[AgentNode] = []


class AgentStep(BaseModel):
    seq: int
    type: StepType
    agent: str | None = None
    tool: str | None = None
    args: dict[str, Any] | None = None
    summary: str | None = None
    text: str | None = None
    guardrail: GuardrailEvent | None = None  # set on "guardrail" steps
    at_ms: int


class AgentFinding(BaseModel):
    agent: str
    label: str
    text: str
    method: Literal["adk_gemini", "deterministic"]
    grounded: bool
    unverified_values: list[str]
    references: list[NumberReference] = []  # where each figure in `text` came from


class MarketSource(BaseModel):
    title: str
    domain: str
    url: str


class MarketFinding(BaseModel):
    text: str
    sources: list[MarketSource]  # at least one: only cited sentences become findings


class MarketSignals(BaseModel):
    """Real-world context from Google Search grounding (LIVE) or the cached fixture (CACHED)."""
    status: Literal["LIVE", "CACHED"]
    topics: list[str]
    findings: list[MarketFinding]
    queries: list[str] = []
    search_entry_point_html: str | None = None  # Google Search suggestion chip, shown as returned
    captured_at: str | None = None
    notice: str | None = None


class AgentUsage(BaseModel):
    """Gemini token use of one agent in a run, from each response's usage metadata."""
    model_calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    thinking_tokens: int = 0


class WorkflowRun(BaseModel):
    run_id: str
    event_id: str
    mode: Literal["adk_gemini", "deterministic"]
    model: str | None
    status: Literal["RUNNING", "COMPLETED", "FAILED"]
    started_at: str
    finished_at: str | None = None
    duration_ms: int | None = None
    tree: AgentNode
    steps: list[AgentStep]
    findings: list[AgentFinding]
    analysis_id: str | None = None
    proposed_plan_id: str | None = None
    notice: str | None = None
    error: str | None = None
    market: MarketSignals | None = None
    guardrail_events: list[GuardrailEvent] = []
    figures_checked: int = 0  # figures the guardrail traced in agent text during this run
    model_location: str | None = None  # Vertex AI endpoint location, e.g. "global"
    usage: dict[str, AgentUsage] = {}  # by agent name; empty in deterministic mode


class WorkflowRequest(BaseModel):
    event_id: str
