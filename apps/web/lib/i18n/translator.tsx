import { Fragment, type ReactNode } from "react";

import { translate, type Arg, type Lang } from "./core";

export type Translate = {
  <T extends string | null | undefined>(text: T, ...args: Arg[]): T extends string ? string : T;
  /** Same, for sentences with elements inside (a link, a bold word). */
  rich: (text: string, ...args: ReactNode[]) => ReactNode;
  lang: Lang;
};

function richText(lang: Lang, text: string, args: ReactNode[]): ReactNode {
  return translate(lang, text, []).split(/(\{\d+\})/).map((part, i) => {
    const slot = /^\{(\d+)\}$/.exec(part);
    if (!slot) return part;
    const arg = args[Number(slot[1])];
    return <Fragment key={i}>{typeof arg === "string" ? translate(lang, arg, []) : arg}</Fragment>;
  });
}

/** Works in both server and client components; use `useT` or `getT` to get one for the current language. */
export function makeTranslate(lang: Lang): Translate {
  const tr = ((text: string | null | undefined, ...args: Arg[]) =>
    typeof text === "string" ? translate(lang, text, args) : text) as Translate;
  tr.rich = (text, ...args) => richText(lang, text, args);
  tr.lang = lang;
  return tr;
}
