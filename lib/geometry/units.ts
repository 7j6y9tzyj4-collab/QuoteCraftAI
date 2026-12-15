// QuoteMaister Geometry Engine — units (owner, 12 December 2026).
// One internal unit for every length: inches, held as an unrounded JavaScript number. Fractions of an inch that a tape
// measure gives (halves down to 1/64) are binary fractions, so they are held exactly and adding or scaling them does
// not drift. Nothing in the engine rounds; rounding happens only when a value is shown (fmtLength) — never after a
// geometric operation. Areas are square inches inside the engine and square feet only at the edge (sqft()).
// Pure: no imports, no storage, no network.

export type Inches = number;

/** The grammar the app has always accepted, in any of the four languages: "70", "7 3/4", "7-3/4", "70.5", "70,5",
 *  "5' 3 1/2\"", "5 ft 3 in", "10 ft", "120 in", "120\"". A decimal comma counts as a decimal point. Returns the exact
 *  value in inches (no rounding), or null when the text is not a positive length. lib/survey's parseInches is this
 *  value rounded to 1/10 000", exactly as before. */
export function parseLength(s: string): Inches | null {
  let t = String(s ?? "").trim().toLowerCase().replace(/[”″"]/g, '"').replace(/[’′]/g, "'").replace(/,/g, ".");
  if (!t) return null;
  let total = 0, any = false;
  const ft = t.match(/^(\d+(?:\.\d+)?)\s*(?:'|ft|фут\w*)\s*/);
  if (ft) { total += Number(ft[1]) * 12; t = t.slice(ft[0].length); any = true; }
  t = t.replace(/(in|inch|inches|дюйм\w*|інч\w*|")\s*$/, "").trim();
  if (t) {
    const m = t.match(/^(\d+)?(?:[\s-]+)?(?:(\d+)\s*\/\s*(\d+))?$/);
    if (m && (m[1] || m[2])) {
      if (m[1]) total += Number(m[1]);
      if (m[2] && m[3] && Number(m[3]) > 0) total += Number(m[2]) / Number(m[3]);
      any = true;
    } else {
      const d = Number(t); if (!Number.isFinite(d)) return null; total += d; any = true;
    }
  }
  return any && total > 0 ? total : null;
}

/** How a length is stored in a room's text fields: the exact number, in full. "120", "120.0625", "7.333333333333333". */
export const storeLength = (n: Inches): string => String(n);

/** For display only: the nearest 1/16" as feet and inches (5' 3 1/2"). */
export function fmtLength(i: Inches | null): string {
  if (i === null || !Number.isFinite(i)) return "";
  const r = Math.round(i * 16) / 16, ft = Math.floor(r / 12), rest = r - ft * 12;
  const whole = Math.floor(rest);
  let a = Math.round((rest - whole) * 16), b = 16;
  while (a && a % 2 === 0) { a /= 2; b /= 2; }
  const fr = a ? ` ${a}/${b}` : "";
  return ft ? `${ft}' ${whole}${fr}"` : `${whole}${fr}"`;
}
/** square inches → square feet (exact division, no rounding) */
export const sqft = (in2: number) => in2 / 144;
/** cubic inches → cubic feet (exact division, no rounding) */
export const cuft = (in3: number) => in3 / 1728;
/** For display only: one decimal, as the app shows areas. */
export const round1 = (n: number) => Math.round(n * 10) / 10;

/** The largest length the engine accepts for one wall or size: 1 000 ft. Anything larger is a typing mistake. */
export const MAX_LENGTH: Inches = 12000;
/** Lengths closer than this are the same point (a 1/1000" tolerance for comparisons, never for values). */
export const EPS = 1e-3;
export const same = (a: number, b: number, eps = EPS) => Math.abs(a - b) <= eps;
/** Is this a usable length (finite, positive, not absurd)? */
export const validLength = (n: unknown): n is Inches => typeof n === "number" && Number.isFinite(n) && n > 0 && n <= MAX_LENGTH;
