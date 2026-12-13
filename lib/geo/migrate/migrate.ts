// QuoteMaister Geometry Engine v2 — Stage B: migrating a room of a survey (owner, 12 December 2026; plans: issues #32,
// #34 v3; rules: docs/QM2-GEO-MIGRATION.md). Pure: the caller passes the time; nothing is saved here.
//
//   migrateRoom(survey, roomId, { decisions, confirm, now })
//     incomplete      — the room cannot be migrated (reasons); nothing is produced
//     needs-decision  — questions with explicit options; nothing is produced
//     ready           — { record, preview, token }: the reviewed payload and its fingerprint
//     ok              — only when `confirm` carries that exact token AND the payload the owner reviewed, equal to what
//                       the engine computes now: the survey with `geo` added, and the confirmed record and preview
//     unchanged       — the room's record is current: the same survey object comes back (no duplicate, no new IDs)
//     invalid         — refused (stale-confirmation, edited-after-migration, …); nothing changes
//   rollbackRoom(survey, roomId) — removes `geo`; refused when the canonical room was edited after migration.
//
// The token is a fingerprint of the whole reviewed payload: survey and room identity and position, the prior record,
// the source fingerprint (old data + floor place), the migrator version, the decisions, the record (without its time)
// and the preview. A changed preview, other answers, changed old data or a moved room all give another token.
// Future server side (documented, not implemented): the preview is held by the server and bound to the signed-in user,
// the token is single use, and the save is a conditional write on the same source fingerprint and room revision.
import type { RoomGeo } from "../types";
import { GEO_VERSION } from "../types";
import { footprints, type Footprint } from "../check";
import { at } from "../walls";
import { readRoom, type Old, type Question } from "./read";
import { MIGRATOR, floorLayout, hash, recordStatus, sourceOf, stable, type FloorStatus, type GeoRecord, type RecordStatus } from "./record";
import { SEVERITY, refKey, type Disposition, type Provenance, type Reason, type SourceRef, type TargetRef } from "./sources";
import { isObj, list, validId, type LegacyRoom, type LegacySurvey } from "./legacy";

export type NewView = { target: TargetRef; footprint: Footprint | null; from?: number; to?: number; a?: { x: number; y: number }; b?: { x: number; y: number } };
export type PreviewItem = { ref: SourceRef; savedId: string | null; disposition: Disposition; reasons: Reason[]; range?: [number, number]; old: Old | null; new: NewView[] };
export type Preview = { shape: "rectangle" | "outline"; geo: RoomGeo; floor: { x: number; y: number }; floorStatus: FloorStatus; walls: Provenance[]; items: PreviewItem[]; complete: boolean };
export type Payload = { record: GeoRecord; preview: Preview };
export type MigrateResult =
  | { status: "incomplete"; reasons: string[] }
  | { status: "needs-decision"; questions: Question[]; decisions: Record<string, string> }
  | { status: "ready"; record: GeoRecord; preview: Preview; token: string; replaces: RecordStatus }
  | { status: "ok"; survey: LegacySurvey; record: GeoRecord; preview: Preview }
  | { status: "unchanged"; survey: LegacySurvey }
  | { status: "invalid"; error: string };

type Found = { room: LegacyRoom; index: number; floor: { x: number; y: number }; floorStatus: FloorStatus; surveyId: unknown } | { error: string };
function find(survey: unknown, roomId: string): Found {
  if (!isObj(survey)) return { error: "not-a-survey" };
  const rooms = list((survey as LegacySurvey).rooms);
  const hits = rooms.map((r, i) => (isObj(r) && r.id === roomId ? i : -1)).filter(i => i >= 0);
  if (!validId(roomId) || !hits.length) return { error: "no-such-room" };
  if (hits.length > 1) return { error: "ambiguous-room" };                // repeated room IDs: never guess which one
  const lay = floorLayout(rooms), i = hits[0]!;
  return { room: rooms[i] as LegacyRoom, index: i, floor: lay.pos[i]!, floorStatus: lay.status[i]!, surveyId: (survey as LegacySurvey).id ?? null };
}
const withRoom = (survey: LegacySurvey, index: number, room: LegacyRoom): LegacySurvey =>
  ({ ...survey, rooms: list(survey.rooms).map((r, i) => (i === index ? room : r)) });
const tokenOf = (f: { surveyId: unknown; index: number; room: LegacyRoom }, payload: Payload, previous: unknown) => {
  const { migratedAt: _t, ...rec } = payload.record;
  return hash({ survey: f.surveyId, room: f.room.id, index: f.index, previous: previous ?? null, source: rec.source, migrator: rec.migrator, decisions: rec.decisions, record: rec, preview: payload.preview });
};

/** Never throws on a saved survey: anything unexpected is a refusal that changes nothing. */
export function migrateRoom(survey: unknown, roomId: string, opts: { decisions?: Record<string, string>; confirm?: { token: string; payload: Payload }; now?: string } = {}): MigrateResult {
  try { return migrate(survey, roomId, opts); } catch { return { status: "invalid", error: "damaged-data" }; }
}
function migrate(survey: unknown, roomId: string, opts: { decisions?: Record<string, string>; confirm?: { token: string; payload: Payload }; now?: string }): MigrateResult {
  const f = find(survey, roomId);
  if ("error" in f) return { status: "invalid", error: f.error };
  const { room, index, floor, floorStatus } = f;
  const st = recordStatus(room, floor, floorStatus);
  if (st === "edited") return { status: "invalid", error: "edited-after-migration" };   // never overwrite later edits
  if (st === "damaged") return { status: "invalid", error: "damaged-record" };
  const prev = st === "none" ? undefined : (room.geo as GeoRecord);
  const given = opts.decisions;
  if (st === "current" && opts.confirm === undefined && (given === undefined || hash(given) === hash(prev!.decisions)))
    return { status: "unchanged", survey: survey as LegacySurvey };
  const decisions = given ?? prev?.decisions ?? {};
  const r = readRoom(room, decisions);
  const stale = { status: "invalid" as const, error: "stale-confirmation" };
  if (r.status === "incomplete") return opts.confirm !== undefined ? stale : r;
  if (r.status === "questions") return opts.confirm !== undefined ? stale : { status: "needs-decision", questions: r.questions, decisions: r.used };
  const counts = Object.fromEntries(SEVERITY.map(d => [d, r.sources.filter(e => e.disposition === d).length])) as Record<Disposition, number>;
  const record: GeoRecord = {
    geoVersion: GEO_VERSION, migrator: MIGRATOR, source: sourceOf(room, floor, floorStatus), produced: hash(r.geo), shape: r.shape, geo: r.geo,
    floor: { x: floor.x, y: floor.y }, floorStatus, decisions: r.used, keyFormat: 1, idMap: r.idMap, sources: r.sources, provenance: r.provenance,
    coverage: { complete: r.complete, counts }, migratedAt: "",
  };
  const preview = previewOf(record, r.old);
  const payload: Payload = { record, preview };
  // B7-3 safety net: a payload holding a value JSON cannot carry unchanged (NaN, ±Infinity, a hole) or a number beyond
  // the safe integers is never offered — the room is reported, not repaired
  if (numericIssue(payload)) return opts.confirm !== undefined ? stale : { status: "incomplete", reasons: ["numeric-overflow"] };
  const token = tokenOf(f, payload, prev);
  if (opts.confirm === undefined) return { status: "ready", record, preview, token, replaces: st };
  // the confirmation must carry the reviewed payload: its fingerprint must be the token, and it must equal what is
  // computed now (a changed preview with the old token, other answers, changed data or a moved room are refused)
  const c = opts.confirm;
  if (!c || typeof c.token !== "string" || !isObj(c.payload) || c.token !== token || tokenOf(f, c.payload as Payload, prev) !== token || stable(c.payload) !== stable(payload)) return stale;
  if (typeof opts.now !== "string" || !opts.now) return { status: "invalid", error: "no-time" };
  const saved = { ...record, migratedAt: opts.now };
  return { status: "ok", survey: withRoom(survey as LegacySurvey, index, { ...room, geo: saved }), record: saved, preview };
}

export type RollbackResult = { status: "ok"; survey: LegacySurvey } | { status: "unchanged"; survey: LegacySurvey } | { status: "invalid"; error: string };
/** Removes the migration record: the room is again exactly the original. Refused when the canonical room was edited
 *  after migration (that work would be lost) or the record is damaged. */
export function rollbackRoom(survey: unknown, roomId: string): RollbackResult {
  try { return rollback(survey, roomId); } catch { return { status: "invalid", error: "damaged-data" }; }
}
function rollback(survey: unknown, roomId: string): RollbackResult {
  const f = find(survey, roomId);
  if ("error" in f) return { status: "invalid", error: f.error };
  const st = recordStatus(f.room, f.floor, f.floorStatus);
  if (st === "none") return { status: "unchanged", survey: survey as LegacySurvey };
  if (st === "edited") return { status: "invalid", error: "edited-after-migration" };
  if (st === "damaged") return { status: "invalid", error: "damaged-record" };
  const { geo: _g, ...original } = f.room;
  return { status: "ok", survey: withRoom(survey as LegacySurvey, f.index, original) };
}

/** Every room's record status and floor place status; the plan as a whole is correct only when no place is damaged. */
export function surveyStatus(survey: unknown): { rooms: { id: unknown; status: RecordStatus; floor: FloorStatus }[]; floorOk: boolean } {
  if (!isObj(survey)) return { rooms: [], floorOk: false };
  const rooms = list((survey as LegacySurvey).rooms), lay = floorLayout(rooms);
  const out = rooms.map((r, i) => ({ id: isObj(r) ? r.id : undefined, status: isObj(r) ? recordStatus(r as LegacyRoom, lay.pos[i]!, lay.status[i]!) : ("none" as RecordStatus), floor: lay.status[i]! }));
  return { rooms: out, floorOk: out.every(r => r.floor !== "damaged") };
}

/** One item per source: its old geometry (as the app draws it today) and the canonical objects it became. */
function previewOf(rec: GeoRecord, old: Map<string, Old>): Preview {
  const fp = footprints(rec.geo), wallById = new Map(rec.geo.walls.map(w => [w.id, w]));
  const items: PreviewItem[] = rec.sources.map(e => {
    const views: NewView[] = [];
    if (e.ref.kind === "shape" || e.ref.kind === "part") {
      // a source owns spans of walls, not whole walls: each span is shown with its exact place on its wall
      for (const pr of rec.provenance) for (const s of pr.spans) {
        const mine = e.ref.kind === "shape" ? s.ref.kind === "shape" : s.ref.kind === "part" && s.ref.occurrence === e.ref.occurrence;
        if (!mine) continue;
        const w = wallById.get(pr.wallId)!;
        views.push({ target: { kind: "wall", id: pr.wallId }, footprint: fp.get(pr.wallId) ?? null, from: s.from, to: s.to, a: at(w, s.from), b: at(w, s.to) });
      }
    } else for (const t of e.targets) views.push({ target: t, footprint: (t.kind === "wall" ? null : fp.get(t.id)) ?? null });
    const item: PreviewItem = { ref: e.ref, savedId: e.savedId, disposition: e.disposition, reasons: e.reasons, old: old.get(refKey(e.ref)) ?? null, new: views };
    if (e.range) item.range = e.range;
    return item;
  });
  return { shape: rec.shape, geo: rec.geo, floor: rec.floor, floorStatus: rec.floorStatus, walls: rec.provenance, items, complete: rec.coverage.complete };
}

/** True when the value holds a number JSON would change (non-finite) or beyond ±2⁵³−1, or an array hole / undefined. */
export function numericIssue(x: unknown): boolean {
  if (typeof x === "number") return !Number.isFinite(x) || Math.abs(x) > Number.MAX_SAFE_INTEGER;
  if (Array.isArray(x)) { for (let i = 0; i < x.length; i++) if (!(i in x) || x[i] === undefined || numericIssue(x[i])) return true; return false; }
  if (x && typeof x === "object") { for (const v of Object.values(x)) if (v !== undefined && numericIssue(v)) return true; return false; }
  return false;
}
