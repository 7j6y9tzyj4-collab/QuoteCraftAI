// QuoteMaister 2.0 — centralized i18n for the three portals (owner / worker / client).
// English is the source text and the key: t("New Estimate"). Other languages live in lib/v2/dict.ts.
// Not translated on purpose: names, addresses, company names, saved user data. Money stays USD (en-US format)
// and US units stay as they are, whatever the interface language.
import { DICT } from "./dict";

export type Lang = "en" | "uk" | "pl" | "es";
export const LANGS: { code: Lang; label: string; locale: string }[] = [
  { code: "en", label: "English", locale: "en-US" },
  { code: "uk", label: "Українська", locale: "uk" },
  { code: "pl", label: "Polski", locale: "pl" },
  { code: "es", label: "Español", locale: "es-US" },
];
const IDX: Record<Exclude<Lang, "en">, number> = { uk: 0, pl: 1, es: 2 };

// Marker for translatable labels that live in data (statuses, categories): same text, found by the i18n test.
export const L = (s: string) => s;

export function translate(lang: Lang, s: string, vars?: Record<string, string | number>): string {
  let out = lang === "en" ? s : DICT[s]?.[IDX[lang]] || s;
  if (vars) for (const k of Object.keys(vars)) out = out.split(`{${k}}`).join(String(vars[k]));
  return out;
}
