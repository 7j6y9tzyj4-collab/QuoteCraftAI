// QuoteMaister Geometry Engine v2 — Stage B: typed source references, dispositions and reason codes (owner,
// 12 December 2026; plan: issue #34 v3). Pure types and tables.
//
// Every element of an old room is a source, named by its kind and its place in the old list (`occurrence`) — never by
// its saved ID alone, which may be missing, repeated or any text. A door drawn three times is three sources (copies);
// a partition's doorway and niche, a niche's three walls, a tray ceiling's tiers are subfeatures (`sub`). Copies above
// the technical limit are one summarized source with a disjoint range. Each source has exactly one disposition,
// derived from its reason codes (the most severe wins); the room is complete only when every disposition is
// migrated or adjusted.

export type SourceKind = "shape" | "height" | "opening" | "partition" | "part" | "fixture" | "ceiling" | "collection";
export type SourceRef = { kind: SourceKind; occurrence: number; copy?: number; sub?: string };
export type Disposition = "migrated" | "adjusted" | "partial" | "summarized" | "unsupported" | "skipped" | "damaged";
export type Reason = { code: string; text: string };
export type TargetRef = { kind: "wall" | "opening" | "partition"; id: string };
/** One source's contribution to one canonical wall: inches from the wall's start (`from` < `to`). */
export type Span = { ref: SourceRef; from: number; to: number };
export type SourceEntry = {
  ref: SourceRef;
  savedId: string | null;          // the saved ID as stored (metadata, shown; never a key by itself)
  disposition: Disposition;
  reasons: Reason[];
  targets: TargetRef[];            // canonical objects made from this source (walls via provenance spans)
  range?: [number, number];        // summarized copies: first and last copy number, inclusive
};
export type Provenance = { wallId: string; spans: Span[] };

/** Severity order: a source takes the most severe disposition among its reasons (none → migrated). */
export const SEVERITY: Disposition[] = ["migrated", "adjusted", "partial", "summarized", "unsupported", "skipped", "damaged"];

/** Every reason code and the disposition it implies. Adjusted is only for documented changes without lost geometry. */
export const CODES = {
  // shape and height
  "outline-used": "migrated", "outline-chosen": "migrated", "outline-dropped": "partial", "outline-unused": "partial", "outline-out-of-range": "damaged", "ambiguous-wall": "skipped", "wall-chosen": "adjusted",
  "height-missing": "damaged",
  // niches / cut corners
  "part-survey-wall": "adjusted", "part-position-default": "adjusted", "part-clamped": "partial", "part-skipped": "skipped",
  "part-second-cut": "skipped", "part-no-wall": "skipped", "part-no-size": "damaged", "part-unknown-kind": "unsupported",
  "part-outline-chosen": "skipped", "part-damaged": "damaged",
  // doors and windows
  "kind-from-name": "adjusted", "kind-chosen": "adjusted", "kind-to-floor": "partial", "sill-default": "adjusted",
  "moved-to-A": "adjusted", "count-drawn": "adjusted", "height-as-drawn": "partial", "sill-as-drawn": "partial",
  "opening-skipped": "skipped", "copy-dropped": "skipped", "copies-summarized": "summarized", "not-on-wall": "skipped",
  "no-such-wall": "skipped", "overlap": "skipped", "place-unreadable": "damaged", "no-width": "damaged",
  "no-height-band": "damaged", "opening-damaged": "damaged", "count-damaged": "damaged", "id-renamed": "migrated",
  // partitions
  "thickness-default": "adjusted", "niche-side-default": "adjusted", "height-capped": "partial", "door-clamped": "partial",
  "door-height-capped": "partial", "door-dropped": "skipped", "niche-dropped": "skipped", "door-kept-float": "adjusted",
  "niche-kept-glass": "adjusted", "float-capped": "partial", "float-dropped": "partial", "glass-as-panel": "adjusted",
  "clipped": "partial", "feature-trimmed": "partial", "feature-omitted": "skipped", "partition-invalid": "skipped", "too-short": "skipped", "partition-skipped": "skipped", "partition-damaged": "damaged",
  "attribute-unsupported": "unsupported",
  // not in the model yet / unreadable
  "unsupported": "unsupported", "damaged-collection": "damaged",
} as const satisfies Record<string, Disposition>;
export type Code = keyof typeof CODES;

export const dispositionOf = (reasons: Reason[]): Disposition =>
  reasons.reduce<Disposition>((d, r) => { const x = CODES[r.code as Code] ?? "damaged"; return SEVERITY.indexOf(x) > SEVERITY.indexOf(d) ? x : d; }, "migrated");

/** A stable internal key for a source reference (never built from saved IDs). */
export const refKey = (r: SourceRef) => `${r.kind}/${r.occurrence}/${r.copy ?? ""}/${r.sub ?? ""}`;
/** The storage key of an old element in `idMap` (format 1): kind and occurrence. */
export const mapKey = (kind: SourceKind, occurrence: number) => `${kind}:${occurrence}`;
