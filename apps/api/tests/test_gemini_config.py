"""Gemini 3.x configuration: model, location, thinking level, no temperature."""

import os

from app.config import get_settings


def test_defaults_are_gemini_38_flash_on_global(monkeypatch):
    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    monkeypatch.delenv("GEMINI_LOCATION", raising=False)
    get_settings.cache_clear()
    try:
        s = get_settings()
        assert s.gemini_model == "gemini-3.8-flash"
        assert s.gemini_location == "global"
        monkeypatch.setenv("GEMINI_MODEL", "gemini-3.6-flash")
        get_settings.cache_clear()
        assert get_settings().gemini_model == "gemini-3.6-flash"
    finally:
        get_settings.cache_clear()


def test_adk_env_points_gemini_at_its_own_location(monkeypatch):
    from app.agents.orchestrator import _configure_adk_env

    monkeypatch.setenv("GOOGLE_CLOUD_LOCATION", "us-central1")  # the Cloud Run region
    monkeypatch.setenv("GOOGLE_CLOUD_PROJECT", "demo-project")
    monkeypatch.setenv("GOOGLE_GENAI_USE_VERTEXAI", "true")
    monkeypatch.setenv("GEMINI_LOCATION", "global")
    get_settings.cache_clear()
    try:
        s = get_settings()
        _configure_adk_env()
        assert os.environ["GOOGLE_CLOUD_LOCATION"] == "global"
        assert s.google_cloud_location == "us-central1"  # BigQuery / region setting is unchanged
    finally:
        get_settings.cache_clear()


def test_genai_calls_send_thinking_level_without_temperature(monkeypatch):
    from pydantic import BaseModel

    from app.ai import gemini

    seen = []

    class Response:
        text = '{"value": "ok"}'
        parsed = None

    class Models:
        def generate_content(self, model, contents, config):
            seen.append(config)
            return Response()

    class Client:
        models = Models()

    class Out(BaseModel):
        value: str

    monkeypatch.setattr(gemini, "get_client", lambda: Client())
    gemini.generate_structured("Extract.", ["x"], Out, purpose="t", prompt_version="v")
    gemini.generate_text("Explain.", ["x"], purpose="t", prompt_version="v")
    assert len(seen) == 2
    for cfg in seen:
        assert cfg.temperature is None
        assert cfg.thinking_config.thinking_level.value == "LOW"
        assert cfg.thinking_config.thinking_budget is None
    assert gemini.STRICT_RULE.strip() in seen[0].system_instruction
