// Stage C1: what a measurement may rest on (issue #36 §3). Decides, before anything is measured:
//   1. the canonical model is valid (Stage A validate) — otherwise every quantity is unavailable, nothing is repaired;
//   2. the record's state — current, edited (canonical geometry changed after migration: the record cannot show the
//      change was confirmed, so provisional), stale (legacy fields changed since migration), outdated, damaged; several
//      at once are all reported, and legacy + canonical changes together are reported as a conflict;
//   3. what the record did not migrate affects only the quantities that depend on it: the loop (shape / parts), the
//      height, the ceiling (tray ceilings are not in the model: ceiling area and room volume unavailable).
import { validate } from "../check";
import { GEO_VERSION, type RoomGeo } from "../types";
import { floorLayout, hash, MIGRATOR, sourceOf, type GeoRecord } from "../migrate/record";
import type { LegacyRoom } from "../migrate/legacy";
import type { Provenance, SourceEntry } from "../migrate/sources";
import type { MeasureReason, Status } from "./quantity";

export type Dep = { status: Status; reasons: MeasureReason[] };
export type MeasureInput = { geo: RoomGeo } | { survey: { rooms?: unknown[] }; roomId: string };
export type Gate = { geo: RoomGeo | null; base: Dep; shape: Dep; height: Dep; ceiling: Dep; provenance: Provenance[] };

const EXACT: Dep = { status: "exact", reasons: [] };
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const off = (code: MeasureReason["code"], text: string): Gate => {
  const d: Dep = { status: "unavailable", reasons: [{ code, text }] };
  return { geo: null, base: d, shape: EXACT, height: EXACT, ceiling: EXACT, provenance: [] };
};

export function gate(input: MeasureInput): Gate {
  let geo: RoomGeo, rec: GeoRecord | null = null;
  const reasons: MeasureReason[] = [];
  let status: Status = "exact";
  if ("geo" in input) geo = input.geo;
  else {
    const rooms = Array.isArray(input.survey?.rooms) ? input.survey.rooms : [];
    const hits = rooms.flatMap((r, i) => (isObj(r) && r.id === input.roomId ? [i] : []));
    if (hits.length !== 1) return off("no-room", hits.length ? `room ID "${input.roomId}" is repeated` : `no room "${input.roomId}"`);
    const idx = hits[0]!, room = rooms[idx] as LegacyRoom & { geo?: unknown };
    if (room.geo === undefined) return off("no-record", "the room has not been migrated");
    const r = room.geo as Partial<GeoRecord>;
    if (!isObj(r) || !isObj(r.geo) || typeof r.produced !== "string" || typeof r.source !== "string" || typeof r.migrator !== "number") return off("record-damaged", "the migration record cannot be read");
    rec = r as GeoRecord; geo = rec.geo;
    const edited = hash(rec.geo) !== rec.produced;
    const outdated = rec.geoVersion !== GEO_VERSION || rec.migrator !== MIGRATOR;
    const fl = floorLayout(rooms);
    const stale = rec.source !== sourceOf(room, fl.pos[idx]!, fl.status[idx]!);
    if (edited) reasons.push({ code: "record-edited", text: "the canonical geometry was changed after migration; nothing in the record shows the change was confirmed" });
    if (stale) reasons.push({ code: "record-stale", text: "the old fields changed after migration: re-migrate or confirm before using these numbers" });
    if (edited && stale) reasons.push({ code: "record-conflict", text: "both the old fields and the canonical geometry changed after migration" });
    if (outdated) reasons.push({ code: "record-outdated", text: "migrated by an older version of the migration" });
    if (edited || stale || outdated) status = "provisional";
  }
  const errs = validate(geo);
  if (errs.length) return off("invalid-geometry", `the canonical room is not valid: ${errs.slice(0, 8).join(", ")}${errs.length > 8 ? ` (+${errs.length - 8})` : ""}`);
  const cov = coverage(rec?.sources ?? []);
  return { geo, base: { status, reasons }, ...cov, provenance: rec?.provenance ?? [] };
}

const MIGRATED = new Set(["migrated", "adjusted"]);
function coverage(sources: SourceEntry[]): { shape: Dep; height: Dep; ceiling: Dep } {
  const shape: string[] = [], height: string[] = [], ceiling: string[] = [];
  for (const e of sources) {
    const { kind, occurrence, sub } = e.ref, lost = !MIGRATED.has(e.disposition);
    if ((kind === "shape" || kind === "part") && lost) shape.push(kind === "shape" ? "the room's shape" : `part ${occurrence + 1}`);
    if (kind === "collection" && sub === "parts") shape.push("the list of parts");
    if (kind === "height" && lost) height.push("height");
    if (kind === "ceiling" && !sub) ceiling.push("tray ceiling");
    if (kind === "collection" && sub === "ceiling") ceiling.push("an unreadable ceiling");
  }
  return {
    shape: shape.length ? { status: "provisional", reasons: [{ code: "shape-incomplete", text: `not migrated as drawn: ${shape.join(", ")}` }] } : EXACT,
    height: height.length ? { status: "provisional", reasons: [{ code: "height-default", text: "no usable height was stored: the default height is used" }] } : EXACT,
    ceiling: ceiling.length ? { status: "unavailable", reasons: [{ code: "tray-ceiling", text: `${ceiling.join(", ")}: not in the model (Stage C keeps tray ceilings out)` }] } : EXACT,
  };
}
