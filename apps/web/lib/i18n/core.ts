// English is the source text. Chinese is looked up by the English sentence, so text that has no
// translation yet shows in English instead of breaking. Sentences written by the API (and kept in
// saved runs) are matched against the same entries: "{0}" in an entry stands for any value.
import { API_ZH } from "./zh-api";
import { CLOUDS_ZH } from "./zh-clouds";
import { UI_ZH } from "./zh-ui";

export type Lang = "en" | "zh";
export const LANG_COOKIE = "rippleops_lang";
export const LANG_HEADER = "x-rippleops-lang";
export const toLang = (value: string | null | undefined): Lang => (value === "zh" ? "zh" : "en");

export type Arg = string | number | boolean | null | undefined;

const ZH: Record<string, string> = { ...CLOUDS_ZH, ...API_ZH, ...UI_ZH };
const UNKNOWN = /(?:\b[a-z]{2,}\b[^a-z]*){4}/; // four or more English words: not just a name
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DATE = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* (\d{1,2})(?:, (\d{4}))?(?!\d|[,.]\d)/g;

/** "Jan 30, 2027" -> "2027 年 1 月 30 日"; "Jan 30" -> "1 月 30 日". */
export const zhDates = (text: string) =>
  text.replace(DATE, (_, m: string, d: string, y?: string) =>
    `${y ? `${y} 年 ` : ""}${MONTHS.indexOf(m) + 1} 月 ${Number(d)} 日`);

/** No space between two Chinese characters or marks, which a filled slot can leave behind. */
const tidy = (text: string) => text.replace(/([\u3400-\u9fff」）。，、；：]) +(?=[\u3400-\u9fff「（])/g, "$1");

export const fill = (template: string, args: readonly Arg[]) =>
  template.replace(/\{(\d+)\}/g, (_, i: string) => {
    const v = args[Number(i)];
    return v === null || v === undefined || typeof v === "boolean" ? "" : String(v);
  });

interface Pattern { re: RegExp; zh: string; order: number[]; literal: string; openEnd: boolean }

// Longest fixed text first, so the most specific sentence wins.
let patterns: Pattern[] | null = null;
function allPatterns(): Pattern[] {
  // Screen text is always looked up by its key, so only run-time sentences need patterns.
  patterns ??= Object.entries(API_ZH)
    .filter(([en]) => /\{\d+\}/.test(en) && /[A-Za-z]{2}/.test(en.replace(/\{\d+\}/g, "")))
    .map(([en, zh]) => {
      const order: number[] = [];
      const source = en.split(/(\{\d+\})/).map((part) => {
        const slot = /^\{(\d+)\}$/.exec(part);
        if (!slot) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        order.push(Number(slot[1]));
        return "(.*?)";
      }).join("");
      const literal = en.split(/\{\d+\}/).sort((a, b) => b.length - a.length)[0];
      return { re: new RegExp(`^${source}$`, "s"), zh, order, literal, openEnd: en.endsWith("}") };
    })
    .sort((a, b) => b.re.source.length - b.order.length * 5 - (a.re.source.length - a.order.length * 5));
  return patterns;
}

const balanced = (v: string) => {
  let open = 0;
  for (const c of v) {
    if (c === "(") open += 1;
    else if (c === ")" && --open < 0) return false;
  }
  return open === 0;
};

const CJK = /[㐀-鿿]/;
const cache = new Map<string, string | null>();

/** One sentence or phrase, with or without its full stop. Null when there is no translation. */
function lookup(text: string, depth: number): string | null {
  const exact = match(text, depth);
  if (exact !== null) return exact;
  if (!text.endsWith(".")) return match(`${text}.`, depth)?.replace(/。$/, "") ?? null;
  const bare = match(text.slice(0, -1), depth);
  return bare === null ? null : `${bare}。`;
}

function match(text: string, depth: number): string | null {
  if (Object.hasOwn(ZH, text)) return ZH[text];
  for (const p of allPatterns()) {
    if (!text.includes(p.literal) || (p.openEnd && text.endsWith("."))) continue;
    const m = p.re.exec(text);
    if (!m) continue;
    const args: string[] = [];
    // A slot never spans sentences or half a bracket; that would swallow text it should not.
    if (m.slice(1).some((v) => /[.!?] [A-Z0-9]/.test(v) || !balanced(v))) continue;
    p.order.forEach((slot, i) => { args[slot] = zhText(m[i + 1], depth + 1); });
    if (args.some((v) => !CJK.test(v) && UNKNOWN.test(v))) continue;
    return fill(p.zh, args);
  }
  return null;
}

const join = (parts: string[]) =>
  parts.reduce((out, s) => out + (out && !/[。；！？：]$/.test(out) ? " " : "") + s, "");

/** Best-effort Chinese for text produced at run time. Returns the input when nothing matches. */
export function zhText(text: string, depth = 0): string {
  if (!/[A-Za-z]{2}/.test(text) || CJK.test(text) || depth > 8) return text;
  const hit = cache.get(text);
  if (hit !== undefined) return hit ?? text;
  if (Object.hasOwn(ZH, text)) return ZH[text];
  const trimmed = text.trim();
  let out = lookup(trimmed, depth);
  if (out === null) {
    // Several known sentences in a row: take the longest known run from each position.
    const parts = trimmed.split(/(?<=[.!?]) (?=[A-Z0-9])/);
    if (parts.length > 1) {
      const done: string[] = [];
      let any = false;
      for (let i = 0; i < parts.length;) {
        let j = Math.min(parts.length, i + 5);
        let got: string | null = null;
        for (; j > i; j--) if ((got = lookup(parts.slice(i, j).join(" "), depth)) !== null) break;
        if (got === null) {
          const alone = zhText(parts[i], depth + 1);
          any ||= alone !== parts[i];
          done.push(alone);
          i += 1;
        } else { done.push(got); any = true; i = j; }
      }
      if (any) out = join(done);
    }
  }
  if (out === null) {
    const dated = zhDates(trimmed);
    if (dated !== trimmed && !/[a-z]{3}/.test(dated)) out = dated;
  }
  if (out === null) {
    // Lists and labels: "A; B; C", "Finance: review", "P100 (45 days), P200 (60 days)".
    const colon = trimmed.indexOf(": ");
    const stop = trimmed.endsWith(".") ? "。" : "";
    const body = stop ? trimmed.slice(0, -1) : trimmed;
    for (const [sep, zhSep] of [["; ", "；"], [": ", "："], [" · ", " · "], [" / ", " / "], [", ", "、"]] as const) {
      if (!body.includes(sep)) continue;
      const items = sep === ": " ? [body.slice(0, colon), body.slice(colon + 2)]
        : sep === ", " ? body.split(/, (?![^(]*\))/) : body.split(sep);
      const zh = items.map((s) => zhText(s, depth + 1));
      if (zh.some((s, i) => s !== items[i]) && !zh.some((s) => !CJK.test(s) && UNKNOWN.test(s))) {
        out = zh.join(zhSep) + stop;
        break;
      }
    }
  }
  if (out !== null) out = text.replace(trimmed, () => tidy(zhDates(out as string)));
  if (cache.size > 5000) cache.clear();
  cache.set(text, out);
  return out ?? text;
}

/** Text in the chosen language. Arguments that are themselves known phrases are translated too. */
export function translate(lang: Lang, key: string, args: readonly Arg[]): string {
  // "Gross margin@@usd" tells apart two meanings that share the same English.
  if (lang === "en") {
    const text = key.replace(/@@\w+$/, "");
    return args.length ? fill(text, args) : text;
  }
  if (!args.length) return zhText(key);
  const zh = Object.hasOwn(ZH, key) ? ZH[key] : key;
  return tidy(fill(zh, args.map((a) => (typeof a === "string" ? zhText(a) : a))));
}

/** True when AI text was written before the language was switched, so it is still in the other language. */
export const isForeign = (lang: Lang, shown: string) =>
  lang === "zh" ? !CJK.test(shown) && (shown.match(/[A-Za-z]{2,}/g)?.length ?? 0) > 6 : CJK.test(shown);
