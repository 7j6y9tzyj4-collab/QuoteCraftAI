// QuoteMaister Geometry Engine v2 — Stage B: the old room format as the migration reads it (owner, 12 December 2026;
// plan: issue #32). Pure types and safe readers.
//
// The shapes below mirror lib/survey.ts (Room, Opening, Part, InnerWall) structurally, so lib/geo never imports the
// current app's modules (isolation rule, tests/unit/v2_i18n.test.mjs). Every field is treated as untrusted: saved
// projects can hold strings where numbers belong, NaN, Infinity, null, repeated IDs or huge lists. The readers here
// never throw and never change their input.
import { parseLength, MAX_LENGTH } from "../../geometry/units";

export type LegacyOpening = {
  id?: unknown; name?: unknown; w?: unknown; h?: unknown; count?: unknown; wall?: unknown; t?: unknown; sill?: unknown;
  swing?: unknown; hinge?: unknown; wallId?: unknown; at?: unknown; review?: unknown;
};
export type LegacyPart = { id?: unknown; name?: unknown; kind?: unknown; length?: unknown; depth?: unknown; wall?: unknown; pos?: unknown };
export type LegacyInnerWall = {
  id?: unknown; x1?: unknown; y1?: unknown; x2?: unknown; y2?: unknown; th?: unknown; h?: unknown; glassTop?: unknown; glass?: unknown;
  label?: unknown; access?: unknown; float?: unknown; niche?: unknown; door?: unknown;
};
export type LegacyRoom = {
  id?: unknown; name?: unknown; length?: unknown; width?: unknown; height?: unknown;
  outline?: unknown; locks?: unknown; floorPos?: unknown; openings?: unknown; walls?: unknown; parts?: unknown;
  fixtures?: unknown; ceiling?: unknown;
  geo?: unknown;
  [k: string]: unknown;
};
export type LegacySurvey = { rooms?: unknown; [k: string]: unknown };

/** Technical limits. A real room has a handful of walls, doors and niches; these bounds are far above any real room
 *  and keep a damaged or hostile record (count: 1e9, a 100 000-corner outline) from hanging the app. Above a limit the
 *  room is not migrated (count above its limit becomes a question, never an expansion). */
export const LIMITS = { count: 50, openings: 200, expanded: 300, outlinePoints: 500, parts: 50, partitions: 200 } as const;   // expanded: openings after counts

/** The legacy fields that are the room's geometry. Their values (plus the room's place on the floor) are the
 *  migration's source: when any of them changes, an earlier migration is stale. Nothing else is read. */
export const GEOMETRY_FIELDS = ["length", "width", "height", "outline", "locks", "openings", "walls", "parts", "floorPos"] as const;
/** Legacy fields that are geometry but not part of the Stage A model yet: kept untouched, reported. They decide the
 *  record's coverage, so they are part of the source fingerprint too (Codex, PR #33). */
export const UNSUPPORTED_FIELDS = ["fixtures", "ceiling"] as const;

export const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
export const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
export const validId = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** A length from a text field, exact (lib/geometry/units grammar), or null when it is not a usable length. */
/** Coordinates and stored distances the migration accepts: finite and within ±12 000" (the documented size limit,
 *  `MAX_LENGTH`), so nothing derived from them (lengths, sums, areas) can overflow (B7-3). */
export const inRange = (v: unknown): v is number => finite(v) && Math.abs(v) <= MAX_LENGTH;
/** The value the old views compute from a field they use with arithmetic / comparisons (`h > 0`, `Math.min`, `* k`):
 *  JavaScript's ToNumber for numbers and strings (" 40" → 40, "1e3" → 1000, "abc" → NaN, "" → 0). Any other type
 *  (boolean, list, object) is reported as not a number: the views would coerce it inconsistently (B7-4). */
export function coerced(v: unknown): number | "not-a-number" | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === "number") return v;
  if (typeof v === "string") return Number(v);
  return "not-a-number";
}
export function length(v: unknown): number | null {
  const s = str(v);
  if (!s) return null;
  const n = parseLength(s);
  return n !== null && Number.isFinite(n) && n > 0 && n <= MAX_LENGTH ? n : null;
}
/** The current app's parseInches: the same value rounded to 1/10 000" (used only where the current app uses it). */
export const inches = (v: unknown): number | null => { const n = length(v); return n === null ? null : Math.round(n * 10000) / 10000; };
