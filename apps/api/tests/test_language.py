"""Chinese AI text: same number rules as English, and the language rule follows the request."""

import pytest
from fastapi.testclient import TestClient

from app.agents import fallback
from app.ai.grounding import collect_sources, count_figures, number_references, unverified_numbers
from app.ai.language import language_rule, reset_language, set_language, versioned
from app.main import app
from app.services import actions
from app.services.market import _sentence

POOL = {4_200_147.0, 58.0, 2500.0, 0.218, 6.0, 1.89}


@pytest.mark.parametrize("text", [
    "受影響營收 $4.20M，庫存可用 58 天，最後採購 2,500 顆。",
    "毛利率21.8%，下降1.89pts的影響在6個月內。",
    "最後採購日為 2027 年 1 月 30 日，11月28日用完。",
    "約 420 萬的營收受影響。",
])
def test_chinese_text_with_real_figures_passes(text):
    assert unverified_numbers(text, POOL) == []


@pytest.mark.parametrize(("text", "bad"), [
    ("庫存可用 75 天。", ["75"]),
    ("營收約 990 萬受影響。", ["990 萬"]),
    ("營收約 5 億。", ["5 億"]),
    ("未來 9 個月都有風險。", ["9"]),
    ("延遲45日。", ["45"]),
])
def test_chinese_text_with_wrong_figures_is_caught(text, bad):
    assert unverified_numbers(text, POOL) == bad


def test_chinese_figures_are_counted_and_referenced():
    text = "影響 12 個產品，營收 $4.20M，2027 年 1 月 30 日前下單。"
    assert count_figures(text) == 2
    refs = number_references(text, [collect_sources({"products": 12, "exposure": 4_200_147.0}, "x")])
    assert [(r.raw, r.status) for r in refs] == [("12", "VERIFIED"), ("$4.20M", "VERIFIED")]


def test_unformatted_values_are_found_next_to_chinese():
    assert actions.unformatted_numbers("營收4200147元，目標0.2的毛利") == ["4200147", "0.2"]


def test_language_rule_follows_the_setting():
    assert language_rule() == "" and versioned("a/v1") == "a/v1"
    token = set_language("zh")
    assert "Traditional Chinese" in language_rule() and versioned("a/v1") == "a/v1+zh"
    reset_language(token)
    token = set_language("fr")
    assert language_rule() == ""
    reset_language(token)


def test_chinese_rule_uses_the_screen_terms():
    token = set_language("zh")
    rule = language_rule()
    reset_language(token)
    for term in ("需求滿足率", "延遲量（台·週）", "移動數量", "過渡採購", "保護毛利", "變動最小", "基準", "現貨商",
                 "12 個產品"):
        assert term in rule


def test_header_sets_the_language_for_one_request(monkeypatch):
    seen = []
    monkeypatch.setattr(fallback, "answer", lambda *a: seen.append(language_rule()) or "ok")
    client = TestClient(app)
    client.post("/api/demo/load")
    eid = client.get("/api/events").json()[0]["event_id"]
    body = {"event_id": eid, "question": "x", "session_id": "s"}
    client.post("/api/assistant/ask", json=body, headers={"x-rippleops-lang": "zh"})
    client.post("/api/assistant/ask", json=body)
    assert seen[0] and seen[1] == ""


def test_chinese_questions_work_without_gemini():
    client = TestClient(app)
    client.post("/api/demo/load")
    eid = next(e["event_id"] for e in client.get("/api/events").json() if e["latest_analysis_id"])

    def ask(q: str) -> str:
        body = {"event_id": eid, "question": q, "session_id": "s"}
        return client.post("/api/assistant/ask", json=body).json()["answer"]

    assert ask("為什麼P300的風險很高？") == ask("Why is P300 high risk?")
    assert ask("如果銅價上漲 10% 會怎樣？") == ask("What happens if copper rises 10%?")
    assert ask("應該優先處理哪些行動？") == ask("Which actions should we prioritize?")


def test_market_sentence_keeps_chinese_punctuation():
    assert _sentence("銅價下跌。") == _sentence("銅價下跌") == "銅價下跌。"
    assert _sentence("Copper fell") == "Copper fell."
