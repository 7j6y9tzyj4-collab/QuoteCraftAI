// QuoteMaister Geometry Engine v2 — the canonical room model (Stage A, owner, 12 December 2026; spec:
// docs/QM2-GEO-V2.md). Pure types.
//
// Two coordinate frames, never mixed:
//   room frame  — every corner, opening and partition of a room, in inches, y down. It is never shifted or
//                 renormalized: an edit changes only what it changes, so nothing has to be "moved back".
//   floor frame — where the room sits on the floor plan (the survey's room.floorPos). Not part of RoomGeo; a point
//                 on the floor is roomPoint + floorPos (toFloor in walls.ts).
//
// Walls are stored, not derived: a closed loop, walls[i].b === walls[i + 1].a, each wall with a stable ID that never
// depends on its place in the array. Niches and cut corners that change the floor are part of the loop (real walls).
// Openings have an explicit kind and a place on one wall by ID; their physical position is what the engine protects.

export const GEO_VERSION = 2 as const;

export type P = { x: number; y: number };
export type Lock = "H" | "V";
export type Wall = { id: string; a: P; b: P; lock?: Lock };

export type OpeningKind = "door" | "window" | "passage";
export const OPENING_KINDS: readonly OpeningKind[] = ["door", "window", "passage"];
export type Opening = {
  id: string;
  kind: OpeningKind;            // never derived from the label or any translated name
  wallId: string;
  offset: number;               // from the wall's start a, along a→b, to the opening's near edge
  width: number;
  height: number;
  sill: number;                 // bottom above the floor; 0 for doors and passages
  swing?: "in" | "out";
  hinge?: "left" | "right";
  label?: string;               // free text, shown as typed; has no geometric meaning
};

export type PartitionFeature = { offset: number; width: number; height: number };
export type Partition = {
  id: string;
  a: P; b: P;
  thickness: number;
  height?: number;              // a low wall; full height when absent
  door?: PartitionFeature;      // a doorway in the partition, measured from a
  niche?: PartitionFeature & { sill: number; side: 1 | -1 };   // a recess in the partition (does not change the floor)
  glass?: "panel" | "door";
  float?: number;
  label?: string;
};

export type RoomGeo = { version: typeof GEO_VERSION; height: number; walls: Wall[]; openings: Opening[]; partitions: Partition[] };
