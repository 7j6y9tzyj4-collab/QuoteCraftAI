// QuoteMaister Geometry Engine v2 — Stage B: the migration record kept beside the old fields (owner, 12 December
// 2026; plan: issue #32). Pure.
//
// A migrated room keeps every old field exactly as it was and gains `geo`: the canonical room plus what it was made
// from. Removing `geo` gives back the original room (rollback). The record says which model and which migration rules
// made it, a fingerprint of the old geometry it was made from (`source`, including the room's place on the floor plan,
// which depends on the rooms before it), and a fingerprint of the canonical room as produced (`produced`): once the
// canonical room is edited (a later stage), the two differ and the record is never replaced or removed silently.
import type { P, RoomGeo } from "../types";
import { GEO_VERSION } from "../types";
import type { Disposition, Provenance, SourceEntry } from "./sources";
import { GEOMETRY_FIELDS, UNSUPPORTED_FIELDS, finite, inches, isObj, list, type LegacyRoom } from "./legacy";

/** Version of the migration rules. A rule change gets a new number; older records are reported, never rewritten. */
export const MIGRATOR = 1 as const;

export type GeoRecord = {
  geoVersion: typeof GEO_VERSION;
  migrator: number;
  source: string;                       // fingerprint of the old geometry fields + floor place at migration time
  produced: string;                     // fingerprint of `geo` as the migration produced it
  shape: "rectangle" | "outline";
  geo: RoomGeo;
  floor: P;                             // the room's place on the floor plan (saved floorPos or the app's row layout)
  floorStatus: FloorStatus;             // separate from the room's geometry: a damaged place never blocks `complete`
  decisions: Record<string, string>;    // the owner's answers that were used
  keyFormat: 1;                         // idMap keys: "<kind>:<occurrence>" (never saved IDs)
  idMap: Record<string, string[]>;      // old element -> canonical IDs (openings by copy, partitions, part walls)
  sources: SourceEntry[];               // every old element, copy and subfeature with its disposition and reasons
  provenance: Provenance[];             // every canonical wall: the directed spans of the sources that made it
  coverage: { complete: boolean; counts: Record<Disposition, number> };   // complete ⇔ only migrated / adjusted
  migratedAt: string;                   // given by the caller
};
export type FloorStatus = "saved" | "row" | "damaged";
export type RecordStatus = "none" | "current" | "stale" | "outdated" | "edited" | "damaged";

/** A stable text of any value (object keys sorted; undefined keys dropped, as in saved JSON). */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${stable(o[k])}`).join(",")}}`;
  }
  if (typeof v === "number" && !Number.isFinite(v)) return `"${String(v)}"`;   // NaN / Infinity stay distinguishable
  return JSON.stringify(v ?? null);
}
/** FNV-1a, twice with different seeds: a deterministic fingerprint (not a security measure). */
export function hash(v: unknown): string {
  const s = stable(v);
  let h1 = 0x811c9dc5, h2 = 0x9747b28c;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 0x01000193); h2 = Math.imul(h2 ^ c, 0x01000193) ^ (h2 >>> 13); }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

/** Where every room is on the floor plan, exactly as the current floor plan places it (components/FloorDraft.tsx):
 *  a saved floorPos, or the next place in a row, 36" after the widest point of the rooms before it. A room's default
 *  place therefore depends on the rooms before it — it is part of the room's migration source. */
export function floorLayout(rooms: unknown[]): { pos: P[]; status: FloorStatus[] } {
  let x = 0, broken = false;
  const pos: P[] = [], status: FloorStatus[] = [];
  for (const raw of rooms) {
    const r = (isObj(raw) ? raw : {}) as LegacyRoom;
    const L = inches(r.length) || 120, W = inches(r.width) || 96;
    let maxX = L;
    const o = isObj(r.outline) ? list((r.outline as { pts?: unknown }).pts) : [];
    // the floor plan's rule, with loops (no argument spreading): a huge saved outline can neither throw nor hang here
    if (o.length >= 3 && o.every(q => Array.isArray(q) && finite(q[0]) && finite(q[1]))) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const q of o as number[][]) { x0 = Math.min(x0, q[0]!); x1 = Math.max(x1, q[0]!); y0 = Math.min(y0, q[1]!); y1 = Math.max(y1, q[1]!); }
      if (Math.abs(x1 - x0 - L) < 0.2 && Math.abs(y1 - y0 - W) < 0.2) maxX = x1;
    }
    const fp = r.floorPos as { x?: unknown; y?: unknown } | undefined;
    const saved = isObj(fp) && finite(fp.x) && finite(fp.y) ? { x: fp.x, y: fp.y } : null;
    // sanitized (owner's decision D3): a damaged saved place — and every row place after it, which the current plan
    // draws at NaN — or a room the plan cannot read, is placed in the row and marked damaged
    const bad = (!!r.floorPos && !saved) || !isObj(raw);
    status.push(saved ? "saved" : bad || broken ? "damaged" : "row");
    if (bad) broken = true;
    pos.push(saved ?? { x, y: 0 });
    x = saved ? Math.max(x, saved.x + maxX + 36) : x + maxX + 36;
  }
  return { pos, status };
}

/** The fingerprint of everything the migration reads: the old geometry, the items it reports as not in the model yet
 *  (they decide `coverage`), and the room's place on the floor plan. */
export function sourceOf(room: LegacyRoom, floor: P, floorStatus: FloorStatus): string {
  const g: Record<string, unknown> = {};
  for (const k of [...GEOMETRY_FIELDS, ...UNSUPPORTED_FIELDS]) g[k] = room[k];
  return hash({ geometry: g, floor, floorStatus });
}

export function recordStatus(room: LegacyRoom, floor: P, floorStatus: FloorStatus): RecordStatus {
  if (room.geo === undefined) return "none";
  const r = room.geo as Partial<GeoRecord>;
  if (!isObj(r) || !isObj(r.geo) || typeof r.produced !== "string" || typeof r.source !== "string" || typeof r.migrator !== "number") return "damaged";
  if (hash(r.geo) !== r.produced) return "edited";
  if (r.geoVersion !== GEO_VERSION || r.migrator !== MIGRATOR) return "outdated";
  if (r.source !== sourceOf(room, floor, floorStatus)) return "stale";
  return "current";
}
