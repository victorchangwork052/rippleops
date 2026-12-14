import { cookies } from "next/headers";

import { LANG_COOKIE, toLang } from "./core";
import { makeTranslate } from "./translator";

/** `useT` for server components. */
export const getLang = async () => toLang((await cookies()).get(LANG_COOKIE)?.value);
export const getT = async () => makeTranslate(await getLang());
