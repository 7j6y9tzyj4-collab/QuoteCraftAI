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
import { MAX_LENGTH } from "../../geometry/units";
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
  let status: Status = "exact", legacyCeiling = false;
  if ("geo" in input) geo = input.geo;
  else {
    const rooms = Array.isArray(input.survey?.rooms) ? input.survey.rooms : [];
    const hits = rooms.flatMap((r, i) => (isObj(r) && r.id === input.roomId ? [i] : []));
    if (hits.length !== 1) return off("no-room", hits.length ? `room ID "${input.roomId}" is repeated` : `no room "${input.roomId}"`);
    const idx = hits[0]!, room = rooms[idx] as LegacyRoom & { geo?: unknown };
    if (room.geo === undefined) return off("no-record", "the room has not been migrated");
    const r = room.geo as Partial<GeoRecord>;
    if (!isObj(r) || !isObj(r.geo) || typeof r.produced !== "string" || typeof r.source !== "string" || typeof r.migrator !== "number") return off("record-damaged", "the migration record cannot be read");
    // the record's coverage and provenance are what the dependencies rest on: they must be readable and consistent,
    // otherwise missing coverage would pass for complete (Codex C1-1)
    const bad = recordShapeError(r);
    if (bad) return off("record-damaged", `the migration record cannot be trusted: ${bad}`);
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
    // a ceiling in the old fields: listed by a current record; and never measured as flat, whatever the record says
    const hasCeiling = (room as { ceiling?: unknown }).ceiling !== undefined && (room as { ceiling?: unknown }).ceiling !== null;
    const listed = rec.sources.some(e => e.ref.kind === "ceiling" || (e.ref.kind === "collection" && e.ref.sub === "ceiling"));
    if (hasCeiling && !listed && !stale) return off("record-damaged", "the migration record cannot be trusted: the ceiling is not listed");
    legacyCeiling = hasCeiling;
  }
  const errs = validate(geo);
  if (errs.length) return off("invalid-geometry", `the canonical room is not valid: ${errs.slice(0, 8).join(", ")}${errs.length > 8 ? ` (+${errs.length - 8})` : ""}`);
  // supported range (Codex C1-2): Stage A accepts any positive finite height; measurements are defined within ±12 000"
  const far = !(geo.height <= MAX_LENGTH) || geo.walls.some(w => [w.a.x, w.a.y, w.b.x, w.b.y].some(v => !(Math.abs(v) <= MAX_LENGTH)));
  if (far) return off("out-of-range", `a height or corner lies beyond ${MAX_LENGTH}" (the supported range)`);
  const cov = coverage(rec?.sources ?? [], legacyCeiling);
  return { geo, base: { status, reasons }, ...cov, provenance: rec?.provenance ?? [] };
}

const MIGRATED = new Set(["migrated", "adjusted"]);
function coverage(sources: SourceEntry[], legacyCeiling: boolean): { shape: Dep; height: Dep; ceiling: Dep } {
  const shape: string[] = [], height: string[] = [], ceiling: string[] = legacyCeiling ? ["a ceiling in the old fields"] : [];
  for (const e of sources) {
    const { kind, occurrence, sub } = e.ref, lost = !MIGRATED.has(e.disposition);
    if ((kind === "shape" || kind === "part") && lost) shape.push(kind === "shape" ? "the room's shape" : `part ${occurrence + 1}`);
    if (kind === "collection" && sub === "parts") shape.push("the list of parts");
    if (kind === "height" && lost) height.push("height");
    if (kind === "ceiling" && !sub && !legacyCeiling) ceiling.push("tray ceiling");
    if (kind === "collection" && sub === "ceiling" && !legacyCeiling) ceiling.push("an unreadable ceiling");
  }
  return {
    shape: shape.length ? { status: "provisional", reasons: [{ code: "shape-incomplete", text: `not migrated as drawn: ${shape.join(", ")}` }] } : EXACT,
    height: height.length ? { status: "provisional", reasons: [{ code: "height-default", text: "no usable height was stored: the default height is used" }] } : EXACT,
    ceiling: ceiling.length ? { status: "unavailable", reasons: [{ code: "tray-ceiling", text: `${ceiling.join(", ")}: not in the model (Stage C keeps tray ceilings out)` }] } : EXACT,
  };
}

const DISPOSITIONS = new Set(["migrated", "adjusted", "partial", "summarized", "unsupported", "skipped", "damaged"]);
/** Why a record's coverage / provenance cannot be relied on, or null. */
function recordShapeError(r: Partial<GeoRecord>): string | null {
  const refOk = (x: unknown) => isObj(x) && typeof x.kind === "string" && Number.isInteger(x.occurrence);
  if (!Array.isArray(r.sources) || !r.sources.every(e => isObj(e) && refOk(e.ref) && DISPOSITIONS.has(e.disposition as string))) return "sources unreadable";
  if (!Array.isArray(r.provenance) || !r.provenance.every(p => isObj(p) && typeof p.wallId === "string" && Array.isArray(p.spans) && p.spans.every(sp => isObj(sp) && refOk(sp.ref) && Number.isFinite(sp.from) && Number.isFinite(sp.to)))) return "provenance unreadable";
  if (!isObj(r.coverage) || typeof r.coverage.complete !== "boolean") return "coverage unreadable";
  const src = r.sources as SourceEntry[];
  // every record lists the shape and the height; complete must agree with the sources it summarizes
  if (!src.some(e => e.ref.kind === "shape" && e.ref.occurrence === 0) || !src.some(e => e.ref.kind === "height")) return "the shape or height entry is missing";
  if (r.coverage.complete !== src.every(e => e.disposition === "migrated" || e.disposition === "adjusted")) return "coverage does not match the sources";
  return null;
}
