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
import type { Provenance, SourceEntry, SourceRef } from "../migrate/sources";
import { MAX_LENGTH } from "../../geometry/units";
import type { MeasureReason, Status } from "./quantity";

export type Dep = { status: Status; reasons: MeasureReason[] };
export type MeasureInput = { geo: RoomGeo } | { survey: { rooms?: unknown[] }; roomId: string };
/** Stage C2: what the record says about openings — any old opening (or copy) not in the model, canonical openings that
 *  came partial or with a sill computed from the room height, and the sources of each canonical opening. */
export type OpeningCoverage = { missing: Dep; partial: Map<string, Dep>; sillDefault: Set<string>; sources: Map<string, SourceRef[]> };
/** Stage C3a: what the record says about partitions — any old partition not in the model (room-level), canonical
 *  partitions migrated with a loss (main entry partial, or a part of it — doorway, niche, glass top, access, shelves —
 *  not in the model), glass whose thickness is the default, and the sources of each canonical partition. A missing
 *  list (field absent) means the app has no partitions (issue #36 Q3): none, 0 exact. */
export type PartitionCoverage = { missing: Dep; per: Map<string, Dep>; sources: Map<string, SourceRef[]>; thicknessDefault: Set<string> };
export type Gate = { geo: RoomGeo | null; base: Dep; shape: Dep; height: Dep; ceiling: Dep; wallHeight: Dep; openings: OpeningCoverage; partitions: PartitionCoverage; provenance: Provenance[] };
const NO_OPENINGS = (): OpeningCoverage => ({ missing: { status: "exact", reasons: [] }, partial: new Map(), sillDefault: new Set(), sources: new Map() });
const NO_PARTITIONS = (): PartitionCoverage => ({ missing: { status: "exact", reasons: [] }, per: new Map(), sources: new Map(), thicknessDefault: new Set() });

const EXACT: Dep = { status: "exact", reasons: [] };
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** Every element, holes included (Array#every skips the holes a deleted element leaves). */
const each = (a: unknown, f: (x: unknown) => boolean): boolean => { if (!Array.isArray(a)) return false; for (let i = 0; i < a.length; i++) if (!f(a[i])) return false; return true; };
const off = (code: MeasureReason["code"], text: string): Gate => {
  const d: Dep = { status: "unavailable", reasons: [{ code, text }] };
  return { geo: null, base: d, shape: EXACT, height: EXACT, ceiling: EXACT, wallHeight: EXACT, openings: NO_OPENINGS(), partitions: NO_PARTITIONS(), provenance: [] };
};

export function gate(input: MeasureInput): Gate {
  let geo: RoomGeo, rec: GeoRecord | null = null;
  const reasons: MeasureReason[] = [];
  let status: Status = "exact", legacyCeiling = false, noOpeningsList = false;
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
    // no openings list stored at all (undefined / null): absence is not confirmed, so openings are not 0 exact
    noOpeningsList = (room as { openings?: unknown }).openings === undefined || (room as { openings?: unknown }).openings === null;
  }
  // Stage A assumes typed input; the entry points accept unknown data (Codex C1-3): read the structure first, and
  // treat anything Stage A cannot even inspect as not measurable — never a crash
  const shapeErr = geoShapeError(geo);
  if (shapeErr) return rec ? off("record-damaged", `the migration record cannot be trusted: ${shapeErr}`) : off("invalid-geometry", `the canonical room cannot be read: ${shapeErr}`);
  let errs: string[];
  try { errs = validate(geo); } catch { errs = ["unreadable"]; }
  if (errs.length) return off("invalid-geometry", `the canonical room is not valid: ${errs.slice(0, 8).join(", ")}${errs.length > 8 ? ` (+${errs.length - 8})` : ""}`);
  // supported range (Codex C1-2): Stage A accepts any positive finite height; measurements are defined within ±12 000"
  const far = !(geo.height <= MAX_LENGTH) || geo.walls.some(w => [w.a.x, w.a.y, w.b.x, w.b.y].some(v => !(Math.abs(v) <= MAX_LENGTH)));
  if (far) return off("out-of-range", `a height or corner lies beyond ${MAX_LENGTH}" (the supported range)`);
  const cov = coverage(rec?.sources ?? [], legacyCeiling, noOpeningsList);
  return { geo, base: { status, reasons }, ...cov, partitions: partitionCoverage(rec?.sources ?? [], geo), provenance: rec?.provenance ?? [] };
}

const MIGRATED = new Set(["migrated", "adjusted"]);
function coverage(sources: SourceEntry[], legacyCeiling: boolean, noOpeningsList = false): { shape: Dep; height: Dep; ceiling: Dep; wallHeight: Dep; openings: OpeningCoverage } {
  const openings = NO_OPENINGS(), missing: string[] = noOpeningsList ? ["the list of openings (none stored)"] : [];
  for (const e of sources) {
    // an openings list Stage B could not read: none of its openings is known (Codex C2-1)
    if (e.ref.kind === "collection" && e.ref.sub === "openings") { missing.push("the list of openings (unreadable)"); continue; }
    if (e.ref.kind !== "opening") continue;
    const ids = (e.targets ?? []).filter(t => t.kind === "opening").map(t => t.id);
    for (const id of ids) openings.sources.set(id, [...(openings.sources.get(id) ?? []), e.ref]);
    if (e.disposition === "partial") for (const id of ids) openings.partial.set(id, { status: "provisional", reasons: [{ code: "opening-partial", text: `opening ${e.ref.occurrence + 1} was migrated with a loss: ${e.reasons.map(r => r.text).join("; ")}` }] });
    if (e.reasons.some(r => r.code === "sill-default")) for (const id of ids) openings.sillDefault.add(id);
    if (!MIGRATED.has(e.disposition) && e.disposition !== "partial") missing.push(`opening ${e.ref.occurrence + 1}${e.ref.copy !== undefined ? ` copy ${e.ref.copy + 1}` : ""}`);
  }
  if (missing.length) openings.missing = { status: "provisional", reasons: [{ code: "opening-missing", text: `not in the model, so its area is not deducted: ${missing.slice(0, 6).join(", ")}${missing.length > 6 ? ` (+${missing.length - 6})` : ""}` }] };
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
    wallHeight: ceiling.length ? { status: "provisional", reasons: [{ code: "tray-wall-height", text: "a tray ceiling: the wall height is taken as the room height, which the ceiling's shape may change" }] } : EXACT,
    openings,
  };
}

function partitionCoverage(sources: SourceEntry[], geo: RoomGeo): PartitionCoverage {
  const out = NO_PARTITIONS(), missing: string[] = [], idOf = new Map<number, string>();
  const glass = new Set(geo.partitions.filter(p => p.glass !== undefined).map(p => p.id));
  for (const e of sources) if (e.ref.kind === "partition" && e.ref.sub === undefined) for (const t of e.targets ?? []) if (t.kind === "partition") idOf.set(e.ref.occurrence, t.id);
  const add = (id: string, d: Dep) => { const was = out.per.get(id); out.per.set(id, was ? { status: worstOf(was.status, d.status), reasons: [...was.reasons, ...d.reasons] } : d); };
  for (const e of sources) {
    if (e.ref.kind === "collection" && e.ref.sub === "walls") { missing.push("the list of partitions (unreadable)"); continue; }
    if (e.ref.kind !== "partition") continue;
    const id = idOf.get(e.ref.occurrence), n = e.ref.occurrence + 1, lost = !MIGRATED.has(e.disposition);
    if (id) out.sources.set(id, [...(out.sources.get(id) ?? []), e.ref]);
    if (e.ref.sub === undefined) {
      if (!id) { missing.push(`partition ${n}`); continue; }
      if (e.disposition === "partial") add(id, { status: "provisional", reasons: [{ code: "partition-partial", text: `partition ${n} was migrated with a loss: ${e.reasons.map(r => r.text).join("; ")}` }] });
      if (e.reasons.some(r => r.code === "thickness-default")) out.thicknessDefault.add(id);   // C3a.2: never decides an X
      if (glass.has(id) && e.reasons.some(r => r.code === "thickness-default")) add(id, { status: "provisional", reasons: [{ code: "glass-thickness-default", text: `glass partition ${n}: its thickness is the default, not a measured one` }] });
    } else if (lost && id) add(id, { status: "provisional", reasons: [{ code: "partition-feature", text: `partition ${n}: its ${e.ref.sub} is not in the model (${e.reasons.map(r => r.text).join("; ")})` }] });
    else if (lost) missing.push(`partition ${n} (${e.ref.sub})`);
  }
  if (missing.length) out.missing = { status: "provisional", reasons: [{ code: "partition-missing", text: `not in the model: ${missing.slice(0, 6).join(", ")}${missing.length > 6 ? ` (+${missing.length - 6})` : ""}` }] };
  return out;
}
const RANK: Record<Status, number> = { exact: 0, provisional: 1, unavailable: 2 };
const worstOf = (a: Status, b: Status): Status => (RANK[a] >= RANK[b] ? a : b);

const DISPOSITIONS = new Set(["migrated", "adjusted", "partial", "summarized", "unsupported", "skipped", "damaged"]);
/** Why a record's coverage / provenance cannot be relied on, or null. */
function recordShapeError(r: Partial<GeoRecord>): string | null {
  const refOk = (x: unknown) => isObj(x) && typeof x.kind === "string" && Number.isInteger(x.occurrence) && (x.copy === undefined || Number.isInteger(x.copy)) && (x.sub === undefined || typeof x.sub === "string");
  if (!each(r.sources, e => isObj(e) && refOk(e.ref) && DISPOSITIONS.has(e.disposition as string) && each(e.reasons, x => isObj(x) && typeof x.code === "string" && typeof x.text === "string") && (e.targets === undefined || each(e.targets, t => isObj(t) && typeof t.kind === "string" && typeof t.id === "string")))) return "sources unreadable";
  if (!each(r.provenance, p => isObj(p) && typeof p.wallId === "string" && each(p.spans, sp => isObj(sp) && refOk(sp.ref) && Number.isFinite(sp.from) && Number.isFinite(sp.to)))) return "provenance unreadable";
  if (!isObj(r.coverage) || typeof r.coverage.complete !== "boolean") return "coverage unreadable";
  const src = r.sources as SourceEntry[];
  // every record lists the shape and the height; complete must agree with the sources it summarizes
  if (!src.some(e => e.ref.kind === "shape" && e.ref.occurrence === 0) || !src.some(e => e.ref.kind === "height")) return "the shape or height entry is missing";
  if (r.coverage.complete !== src.every(e => e.disposition === "migrated" || e.disposition === "adjusted")) return "coverage does not match the sources";
  return null;
}

const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const pt = (v: unknown) => isObj(v) && num(v.x) && num(v.y);
const feature = (f: unknown, niche: boolean) => f === undefined || (isObj(f) && num(f.offset) && num(f.width) && num(f.height) && (!niche || (num(f.sill) && (f.side === 1 || f.side === -1))));
/** Why `geo` is not a readable canonical room (structure only; Stage A judges the geometry), or null. */
function geoShapeError(geo: unknown): string | null {
  if (!isObj(geo)) return "no geometry";
  if (!num(geo.height)) return "no height";
  if (!each(geo.walls, w => isObj(w) && typeof w.id === "string" && pt(w.a) && pt(w.b))) return "walls unreadable";
  if (!each(geo.openings, o => isObj(o) && typeof o.id === "string" && typeof o.wallId === "string" && typeof o.kind === "string" && ["offset", "width", "height", "sill"].every(k => num(o[k])))) return "openings unreadable";
  if (!each(geo.partitions, p => isObj(p) && typeof p.id === "string" && pt(p.a) && pt(p.b) && num(p.thickness) && (p.height === undefined || num(p.height)) && (p.float === undefined || num(p.float)) && (p.glass === undefined || p.glass === "panel" || p.glass === "door") && feature(p.door, false) && feature(p.niche, true))) return "partitions unreadable";
  return null;
}
