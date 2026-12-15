"""The language AI text is written in, taken from the page the request came from.

Only Gemini's own wording changes. Tools, calculated sentences and errors stay in
English; the web app translates those when it shows them.
"""

from __future__ import annotations

from contextvars import ContextVar

LANG_HEADER = "x-rippleops-lang"
_lang: ContextVar[str] = ContextVar("lang", default="en")

TRADITIONAL_CHINESE = """
Language: write every sentence in Traditional Chinese as used in Taiwan. This replaces any
instruction to write in English and applies to titles, reasons and rationale arguments too.
- Keep part numbers, plan IDs, product names and company names exactly as given.
- Write every number in Arabic digits and in the same format as the source: $4.20M, 2,500, 21.8%.
  Never write amounts with 萬 or 億, and never spell a number out in Chinese characters.
- Write "pts" as 個百分點. Write dates as 2027 年 1 月 30 日.
- Count a word limit as about two Chinese characters per word.
- Never show internal codes or English labels from tool outputs: write MCU-X200 from NovaChip Technologies,
  not MCU-X200@SUP-NOVA, and use the Chinese names below instead of MARGIN, SERVICE, STABILITY,
  CONSERVATIVE, BASE or PROTECTIVE. Write ranges as $8,285 至 $9,710, never with "to".
- Use exactly these terms, the same ones the screens show:
  affected fill rate = 需求滿足率; late unit-weeks = 延遲量（台·週）; units moved = 移動數量;
  gross margin in dollars = 毛利; gross margin as a percent = 毛利率; revenue exposure = 受影響營收;
  inventory coverage = 庫存可用天數; current schedule = 現行排程; work orders = 工單;
  bridge buy = 過渡採購; last-time buy = 最後採購; broker = 現貨商; broker stock = 現貨庫存;
  alternative part = 替代料; approved vendor list = 合格供應商名單; distributor catalog = 經銷商型錄;
  second source = 第二來源; lead time = 交期; on-time delivery = 準時交貨率; defect rate = 不良率;
  score = 評分; qualification = 認證; validation = 驗證; end of life = 停產; write-off = 呆滯;
  lost margin = 毛利損失; demand plan = 需求計畫; statistical forecast = 統計預測;
  awaiting approval = 等待核准; submit for approval = 送出審核.
- Strategies: MARGIN = 保護毛利, SERVICE = 保護交期, STABILITY = 變動最小.
  Last-time-buy options: CONSERVATIVE = 保守, BASE = 基準, PROTECTIVE = 保護.
- Units: chips and parts in 顆; units built, shipped, moved or unmet in 台; but a count of products or
  product models in 個 (12 個產品, 4 個產品沒有核准的替代料, never 12 台產品).
"""


def set_language(value: str | None):
    return _lang.set("zh" if (value or "").strip().lower() == "zh" else "en")


def reset_language(token) -> None:
    _lang.reset(token)


def language_rule() -> str:
    """Text to append to a system instruction ("" for English, the prompts' own language)."""
    return TRADITIONAL_CHINESE if _lang.get() == "zh" else ""


def versioned(prompt_version: str) -> str:
    return f"{prompt_version}+zh" if _lang.get() == "zh" else prompt_version
