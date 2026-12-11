// A number field keeps the text the user is typing ("1.", "1,5", ".5") and reports a number only when the text is one.
// Parsing on every keystroke and writing the number back would turn "1." into "1" and make "1.5" impossible to type.
/** The non-negative number a draft stands for, or null while it is empty or not a number yet. */
export function parseDraft(text: string): number | null {
  const s = text.trim().replace(",", ".");
  if (s === "" || s === "." || !/^\d*\.?\d*$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
/** True when the draft already shows this value, so the field must not be rewritten under the cursor. */
export const draftShows = (text: string, value: number) => parseDraft(text) === value;
