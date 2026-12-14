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
