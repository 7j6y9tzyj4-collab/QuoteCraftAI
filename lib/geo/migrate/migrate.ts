// QuoteMaister Geometry Engine v2 — Stage B: migrating a room of a survey (owner, 12 December 2026; plan: issue #32,
// rules: docs/QM2-GEO-MIGRATION.md). Pure: the caller passes the time; nothing is saved here.
//
//   migrateRoom(survey, roomId, { decisions, confirm, now })
//     incomplete      — the room cannot be migrated (reasons); nothing is produced
//     needs-decision  — questions with explicit options; nothing is produced
//     ready           — the preview (old vs new for every element), the record that would be written, and a token
//     ok              — only with the token of exactly that preview: the survey with `geo` added to the room
//     unchanged       — the room's record is current: the same survey object comes back (no duplicate, no new IDs)
//     invalid         — refused, with the reason (stale-confirmation, edited-after-migration, …); nothing changes
//   rollbackRoom(survey, roomId) — removes `geo`; refused when the canonical room was edited after migration.
//
// The token is a fingerprint of the record to be written (except its time) and of the record it replaces: a token
// from another preview — other decisions, other old data, another place on the floor plan — is refused.
import type { RoomGeo } from "../types";
import { footprints, type Footprint } from "../check";
import { readRoom, type Coverage, type Drawn, type Question } from "./read";
import { GEO_VERSION } from "../types";
import { MIGRATOR, floorLayout, hash, recordStatus, sourceOf, type GeoRecord, type RecordStatus } from "./record";
import { isObj, list, validId, type LegacyRoom, type LegacySurvey } from "./legacy";

export type PreviewItem = { id: string; legacyId: string; what: string; old: Drawn | null; new: Footprint | null; notes: string[] };
export type Preview = { shape: "rectangle" | "outline"; geo: RoomGeo; floor: { x: number; y: number }; items: PreviewItem[]; coverage: Coverage; decisions: Record<string, string> };
export type MigrateResult =
  | { status: "incomplete"; reasons: string[] }
  | { status: "needs-decision"; questions: Question[]; decisions: Record<string, string> }
  | { status: "ready"; preview: Preview; record: GeoRecord; token: string; replaces: RecordStatus }
  | { status: "ok"; survey: LegacySurvey; record: GeoRecord }
  | { status: "unchanged"; survey: LegacySurvey }
  | { status: "invalid"; error: string };

type Found = { room: LegacyRoom; index: number; floor: { x: number; y: number }; floorDamaged: boolean } | { error: string };
function find(survey: unknown, roomId: string): Found {
  if (!isObj(survey)) return { error: "not-a-survey" };
  const rooms = list((survey as LegacySurvey).rooms);
  const hits = rooms.map((r, i) => (isObj(r) && r.id === roomId ? i : -1)).filter(i => i >= 0);
  if (!validId(roomId) || !hits.length) return { error: "no-such-room" };
  if (hits.length > 1) return { error: "ambiguous-room" };                // repeated room IDs: never guess which one
  const lay = floorLayout(rooms);
  return { room: rooms[hits[0]!] as LegacyRoom, index: hits[0]!, floor: lay.pos[hits[0]!]!, floorDamaged: lay.damaged[hits[0]!]! };
}
const withRoom = (survey: LegacySurvey, index: number, room: LegacyRoom): LegacySurvey =>
  ({ ...survey, rooms: list(survey.rooms).map((r, i) => (i === index ? room : r)) });
const tokenOf = (rec: GeoRecord, previous: unknown) => { const { migratedAt: _t, ...rest } = rec; return hash({ record: rest, previous: previous ?? null }); };

/** Never throws on a saved survey: anything unexpected is a refusal that changes nothing. */
export function migrateRoom(survey: unknown, roomId: string, opts: { decisions?: Record<string, string>; confirm?: string; now?: string } = {}): MigrateResult {
  try { return migrate(survey, roomId, opts); } catch { return { status: "invalid", error: "damaged-data" }; }
}
function migrate(survey: unknown, roomId: string, opts: { decisions?: Record<string, string>; confirm?: string; now?: string }): MigrateResult {
  const f = find(survey, roomId);
  if ("error" in f) return { status: "invalid", error: f.error };
  const { room, index, floor } = f;
  const st = recordStatus(room, floor);
  if (st === "edited") return { status: "invalid", error: "edited-after-migration" };   // never overwrite later edits
  if (st === "damaged") return { status: "invalid", error: "damaged-record" };
  const prev = st === "none" ? undefined : (room.geo as GeoRecord);
  const given = opts.decisions;
  if (st === "current" && opts.confirm === undefined && (given === undefined || hash(given) === hash(prev!.decisions)))
    return { status: "unchanged", survey: survey as LegacySurvey };
  // a stale or outdated record is migrated again; its earlier answers are offered again only where the same question
  // is still asked (the reader uses an answer only for a question it asks, with an option it offers)
  const decisions = given ?? prev?.decisions ?? {};
  const r = readRoom(room, decisions);
  if (r.status === "incomplete") return opts.confirm !== undefined ? { status: "invalid", error: "stale-confirmation" } : r;
  if (r.status === "questions") return opts.confirm !== undefined ? { status: "invalid", error: "stale-confirmation" } : { status: "needs-decision", questions: r.questions, decisions: r.used };
  const coverage = f.floorDamaged ? { ...r.coverage, inferred: [...r.coverage.inferred, { id: "floor", what: "floor", note: "damaged floor position: the room is placed in the row, as the floor plan would" }] } : r.coverage;
  const record: GeoRecord = {
    geoVersion: GEO_VERSION, migrator: MIGRATOR, source: sourceOf(room, floor), produced: hash(r.geo), shape: r.shape, geo: r.geo,
    floor: { x: floor.x, y: floor.y }, decisions: r.used, idMap: r.idMap, coverage, migratedAt: opts.now ?? "",
  };
  const token = tokenOf(record, prev);
  if (opts.confirm === undefined) return { status: "ready", preview: previewOf(record, r.drawn), record, token, replaces: st };
  if (opts.confirm !== token) return { status: "invalid", error: "stale-confirmation" };
  if (typeof opts.now !== "string" || !opts.now) return { status: "invalid", error: "no-time" };
  return { status: "ok", survey: withRoom(survey as LegacySurvey, index, { ...room, geo: record }), record };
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
  const st = recordStatus(f.room, f.floor);
  if (st === "none") return { status: "unchanged", survey: survey as LegacySurvey };
  if (st === "edited") return { status: "invalid", error: "edited-after-migration" };
  if (st === "damaged") return { status: "invalid", error: "damaged-record" };
  const { geo: _g, ...original } = f.room;
  return { status: "ok", survey: withRoom(survey as LegacySurvey, f.index, original) };
}

/** Every room's record status (for a later screen and for the tests). */
export function surveyStatus(survey: unknown): { id: unknown; status: RecordStatus }[] {
  if (!isObj(survey)) return [];
  const rooms = list((survey as LegacySurvey).rooms), lay = floorLayout(rooms);
  return rooms.map((r, i) => ({ id: isObj(r) ? r.id : undefined, status: isObj(r) ? recordStatus(r as LegacyRoom, lay.pos[i]!) : "none" }));
}

/** Old (as drawn today) and new (canonical) for every element, with the notes that apply to it. */
function previewOf(rec: GeoRecord, drawn: Drawn[]): Preview {
  const fp = footprints(rec.geo), items: PreviewItem[] = [];
  const notes = (id: string, legacyId: string) => [...rec.coverage.inferred, ...rec.coverage.notMigrated].filter(n => n.id === id || n.id === legacyId).map(n => n.note);
  for (const w of rec.geo.walls) items.push({ id: w.id, legacyId: w.id, what: "wall", old: null, new: fp.get(w.id) ?? null, notes: notes(w.id, w.id) });
  // everything the app draws today, migrated or left out: the old place is always shown next to the new one (or none)
  for (const d of drawn) items.push({ id: d.id, legacyId: d.legacyId, what: d.what, old: d, new: d.id ? fp.get(d.id) ?? null : null, notes: notes(d.id, d.legacyId) });
  // what is left out without a drawn place (not drawn by the app, unsupported): one item each, with every reason
  for (const n of rec.coverage.notMigrated) {
    const it = items.find(x => x.legacyId === n.id && (x.what === n.what || n.what === "attribute"));
    if (!it) items.push({ id: "", legacyId: n.id, what: n.what, old: null, new: null, notes: [n.note] });
    else if (!it.notes.includes(n.note)) it.notes.push(n.note);
  }
  return { shape: rec.shape, geo: rec.geo, floor: rec.floor, items, coverage: rec.coverage, decisions: rec.decisions };
}
