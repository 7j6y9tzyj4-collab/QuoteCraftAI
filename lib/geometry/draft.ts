// QuoteMaister Geometry Engine — typing a size is not a change (owner, 12 December 2026).
// While the owner types "1", "12", "120" into a size field, nothing in the room changes: the text is a draft. The
// geometry is changed once, when the entry is committed (Enter, leaving the field, the Done button) — so partitions,
// doors and niches are never cut or removed because of a half-typed number (Codex, PR #28: "defer destructive fitting
// until the measurement is committed"). A draft that is not a length is refused at commit and the room stays as it was.
// Pure: no storage, no network.
import type { Survey } from "../survey";
import { applyToSurvey, type ApplyOptions, type Op } from "./ops";
import { parseLength } from "./units";

export type DraftTarget = { dim: "length" | "width" | "height" } | { wall: string };
export type Draft = { roomId: string; target: DraftTarget; text: string };

export const begin = (roomId: string, target: DraftTarget, text = ""): Draft => ({ roomId, target, text });
/** Typing only changes the draft text. */
export const edit = (d: Draft, text: string): Draft => ({ ...d, text });

/** The operation the draft would commit, or why it cannot. */
export function toOp(d: Draft): { op: Op } | { error: string } {
  const v = parseLength(d.text);
  if (v === null) return { error: "not-a-length" };
  return "dim" in d.target ? { op: { type: "setSize", dim: d.target.dim, value: v } } : { op: { type: "setWall", wall: d.target.wall, value: v } };
}

/** Commit the draft to the survey through the engine (validated, fitted, confirmed). */
export function commitDraft(s: Survey, d: Draft, opts: ApplyOptions & { now?: string } = {}) {
  const o = toOp(d);
  if ("error" in o) return { ok: false as const, reason: "invalid" as const, error: o.error };
  return applyToSurvey(s, d.roomId, o.op, opts);
}
