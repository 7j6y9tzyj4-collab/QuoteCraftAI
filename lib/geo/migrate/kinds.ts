// QuoteMaister Geometry Engine v2 — Stage B: the kind of an old opening (H-1). Pure.
//
// Old openings have no kind, only a free-text name. The current app's 3D view and sketch draw an opening from the
// floor when its name matches /двер|door|проріз|opening|арк/i and as a window otherwise. The migration does not turn
// that guess into data silently: a kind is inferred only when the name is one of the app's own default names (or a
// plain word for it) in one of the four interface languages, and nothing contradicts it. Anything else — an unknown
// name, a name that matches two kinds, a "door" with a sill — is a question for the owner.
import type { OpeningKind } from "../types";

const WORDS: Record<OpeningKind, RegExp> = {
  door: /двер|door|drzwi|puerta/i,
  window: /вікн|window|okn[oa]|ventana/i,
  passage: /проріз|арк|opening|arch|przej[sś]ci|otw[oó]r|paso|pasaje|arco|abertura/i,
};
/** How the current app draws it: from the floor (door-like) or as a window. Its own rule, kept as it is. */
export const drawnFromFloor = (name: string) => /двер|door|проріз|opening|арк/i.test(name);

export type KindReading = { kind: OpeningKind; status: "inferred" } | { status: "question"; reason: "unknown-name" | "two-kinds" | "sill-on-door"; drawnAs: "floor" | "window" };

export function readKind(name: string, sill: unknown): KindReading {
  const hits = (Object.keys(WORDS) as OpeningKind[]).filter(k => WORDS[k].test(name));
  // "Двері-арка" style names hit both door and passage: both stand on the floor, but which one is still a choice
  const drawnAs = drawnFromFloor(name) ? "floor" : "window";
  if (hits.length === 0) return { status: "question", reason: "unknown-name", drawnAs };
  if (hits.length > 1) return { status: "question", reason: "two-kinds", drawnAs };
  const kind = hits[0]!;
  // the drawing must agree with the word: a name the 3D view draws as a window cannot become a door silently
  if ((kind === "window") !== (drawnAs === "window")) return { status: "question", reason: "two-kinds", drawnAs };
  if (kind !== "window" && typeof sill === "number" && Number.isFinite(sill) && sill > 0) return { status: "question", reason: "sill-on-door", drawnAs };
  return { kind, status: "inferred" };
}
