import { cookies } from "next/headers";
import { getDict, type Locale } from "./i18n";

export async function getLocale(): Promise<Locale> {
  const c = (await cookies()).get("cip_locale")?.value;
  return c === "en" ? "en" : "pl";
}

export async function serverDict() {
  const locale = await getLocale();
  return { locale, t: getDict(locale) };
}
