"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";

import type { Lang } from "./core";
import { makeTranslate, type Translate } from "./translator";

export type { Translate };

const LangContext = createContext<Lang>("en");

/** The language comes from a cookie read in the root layout, so server and browser render the same text. */
export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}

export const useLang = () => useContext(LangContext);

export function useT(): Translate {
  const lang = useLang();
  return useMemo(() => makeTranslate(lang), [lang]);
}
