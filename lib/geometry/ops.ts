// QuoteMaister Geometry Engine — the one way to change a room (owner, 12 December 2026).
// Every tool (site survey, room plan, 3D, scan, material calculator, AI estimate) changes geometry only through apply():
//   1. the operation is checked (a real length, an existing wall / element, a usable outline) — a bad one is refused;
//   2. it is applied to a copy of the room — the input is never changed;
//   3. the room's parts are fitted to the new shape (fit.ts) and every adjustment is listed;
//   4. removing an element, or any adjustment that removes or resizes one, waits for the owner's confirmation:
//      without { confirm: true } the result is a preview and the room stays as it was.
// So an operation either succeeds as a whole or leaves the previous state untouched (atomic), and applyAll() does the
// same for several operations together (the words editor's "set wall A to 12 ft; add a door"). Exact: no rounding.
import type { InnerWall, Opening, Part, Room, Survey } from "../survey";
import { setEdgeLen, moveVertex, type Lock as FloorLock } from "../floorGeo";
import { fitRoom, isDestructive, MIN_PARTITION, type Change } from "./fit";
import { ensureIds, repeatedIds, repeatedRoomIds } from "./model";
import { autoLock, clipSegment, isRect, normalize, openingTrouble, openingWall, partWall, rectParts, removeKeepingWalls, shapeOf, validOutline, type Lock, type P, type Shape } from "./shape";
import { MAX_LENGTH, parseLength, same, storeLength, validLength, type Inches } from "./units";

export type Op =
  | { type: "setSize"; dim: "length" | "width" | "height"; value: Inches }
  | { type: "setWall"; wall: string; value: Inches }
  | { type: "moveCorner"; index: number; to: P }
  | { type: "setOutline"; pts: P[]; locks?: Lock[] }
  | { type: "clearOutline" }
  | { type: "addOpening"; opening: Opening }
  | { type: "updateOpening"; id: string; patch: Partial<Omit<Opening, "id">> }
  | { type: "removeOpening"; id: string }
  | { type: "addPartition"; partition: InnerWall }
  | { type: "updatePartition"; id: string; patch: Partial<Omit<InnerWall, "id">> }
  | { type: "removePartition"; id: string }
  | { type: "addPart"; part: Part }
  | { type: "updatePart"; id: string; patch: Partial<Omit<Part, "id">> }
  | { type: "removePart"; id: string };

export type ApplyOptions = { confirm?: boolean };
export type Result =
  | { ok: true; room: Room; changes: Change[] }
  | { ok: false; reason: "needs-confirm"; preview: Room; changes: Change[] }
  | { ok: false; reason: "invalid"; error: string };

/** The operations that change the room's size or shape (and so make a room's work plan out of date). */
export const GEOMETRY_OPS: Op["type"][] = ["setSize", "setWall", "moveCorner", "setOutline", "clearOutline", "addOpening", "updateOpening", "removeOpening", "addPartition", "updatePartition", "removePartition", "addPart", "updatePart", "removePart"];

const SIDES = ["A", "B", "C", "D"];
const CORNERS = ["AB", "BC", "CD", "DA"];
const bad = (error: string): Result => ({ ok: false, reason: "invalid", error });
const finiteP = (p: unknown): p is P => Array.isArray(p) && p.length === 2 && p.every(v => typeof v === "number" && Number.isFinite(v));

/** The room with a new outline (normalized to start at 0,0; the room's place on the floor moves by the same shift). */
/** The room with an edited outline, normalized to start at 0,0. Everything placed by coordinates moves with the
 *  shift — partitions and the tray ceiling keep their place in the room, and the room keeps its place on the floor —
 *  so changing the origin never moves or removes anything (Codex, PR #29). */
function withOutline(r: Room, pts: P[], locks: Lock[], ids: string[]): Room {
  const n = normalize(pts);
  const xs = n.pts.map(p => p[0]), ys = n.pts.map(p => p[1]);
  const out: Room = { ...r, outline: { pts: n.pts, ids }, locks, length: storeLength(Math.max(...xs)), width: storeLength(Math.max(...ys)) };
  if (n.dx || n.dy) {
    if (r.floorPos) out.floorPos = { x: r.floorPos.x + n.dx, y: r.floorPos.y + n.dy };
    if (r.walls) out.walls = r.walls.map(w => ({ ...w, x1: w.x1 - n.dx, y1: w.y1 - n.dy, x2: w.x2 - n.dx, y2: w.y2 - n.dy }));
    if (r.ceiling) out.ceiling = { ...r.ceiling, cx: r.ceiling.cx - n.dx, cy: r.ceiling.cy - n.dy };
  }
  return out;
}
/** Is this ID used by any element of the room (doors / windows, partitions, niches / cuts, fixtures)? IDs are unique
 *  across all of them, so a new element can never take over an existing one's ID (Codex, PR #29). */
const idTaken = (r: Room, id: string) => [...(r.openings ?? []), ...(r.walls ?? []), ...(r.parts ?? []), ...(r.fixtures ?? [])].some(x => x.id === id);
const outlineIds = (r: Room, n: number): string[] => (r.outline?.ids && r.outline.ids.length === n ? [...r.outline.ids] : Array.from({ length: n }, (_, i) => `w${i}`));
const locksOk = (pts: P[], locks: Lock[]) => locks.every((l, i) => { const a = pts[i]!, b = pts[(i + 1) % pts.length]!; return !l || (l === "H" ? same(a[1], b[1]) : same(a[0], b[0])); });

/** Step 1 + 2: the operation on a copy of the room, or the reason it is refused. */
function step(r: Room, s: Shape | null, op: Op): { room: Room; explicit?: Change } | { error: string } {
  switch (op.type) {
    case "setSize": {
      if (!validLength(op.value)) return { error: "not-a-length" };
      // committing the value the room already has changes nothing (a drawing is never lost to an unchanged entry —
      // Codex, PR #29)
      if (parseLength(r[op.dim]) === op.value) return { room: r };
      if (op.dim === "height") return { room: { ...r, height: storeLength(op.value) } };
      const next = { ...r, [op.dim]: storeLength(op.value) } as Room;
      // a drawn shape no longer matches a new length / width: it becomes a rectangle, and the owner is asked first
      // (a drawn plain rectangle loses nothing: it simply becomes length × width)
      if (s?.drawn && !isRect(s)) return { room: { ...next, outline: undefined, locks: undefined }, explicit: { kind: "outline", id: "outline", action: "removed", before: r.outline } };
      if (s?.drawn) return { room: { ...next, outline: undefined, locks: undefined } };
      return { room: next };
    }
    case "setWall": {
      if (!s) return { error: "no-size" };
      if (!validLength(op.value)) return { error: "not-a-length" };
      const w = s.walls.find(x => x.id === op.wall);
      if (!w) return { error: "no-such-wall" };
      if (same(w.length, op.value, 1e-12)) return { room: r };          // the length it already has: nothing changes
      if (!s.drawn) return { room: { ...r, [w.side === "A" || w.side === "C" ? "length" : "width"]: storeLength(op.value) } as Room };
      const g = setEdgeLen({ pts: s.pts, locks: s.locks as FloorLock[], pos: [0, 0] }, w.index, op.value);
      if (!locksOk(g.pts, s.locks)) return { error: "shape-cannot-close" };
      const e = validOutline(g.pts); if (e) return { error: e };
      return { room: withOutline(r, g.pts, s.locks, outlineIds(r, g.pts.length)) };
    }
    case "moveCorner": {
      if (!s) return { error: "no-size" };
      if (!s.drawn) return { error: "draw-the-room-first" };
      if (!Number.isInteger(op.index) || op.index < 0 || op.index >= s.pts.length || !finiteP(op.to)) return { error: "no-such-corner" };
      if (same(s.pts[op.index]![0], op.to[0], 1e-12) && same(s.pts[op.index]![1], op.to[1], 1e-12)) return { room: r };   // where it already is
      const g = moveVertex({ pts: s.pts, locks: s.locks as FloorLock[], pos: [0, 0] }, op.index, op.to);
      if (!locksOk(g.pts, s.locks)) return { error: "shape-cannot-close" };
      const e = validOutline(g.pts); if (e) return { error: e };
      return { room: withOutline(r, g.pts, s.locks, outlineIds(r, g.pts.length)) };
    }
    case "setOutline": {
      if (!Array.isArray(op.pts) || !op.pts.every(finiteP)) return { error: "not-a-number" };
      const e = validOutline(op.pts); if (e) return { error: e };
      const n = normalize(op.pts), xs = n.pts.map(p => p[0]), ys = n.pts.map(p => p[1]);
      // the outline the room already has (same corners, same order): nothing changes
      if (s?.drawn && s.pts.length === n.pts.length && s.pts.every((p, i) => same(p[0], n.pts[i]![0], 1e-12) && same(p[1], n.pts[i]![1], 1e-12)) && (!op.locks || op.locks.every((l, i) => l === s.locks[i]))) return { room: r };
      if (Math.max(...xs) > MAX_LENGTH || Math.max(...ys) > MAX_LENGTH) return { error: "not-a-length" };
      const locks = op.locks && op.locks.length === op.pts.length ? op.locks : op.pts.map((p, i) => autoLock(p, op.pts[(i + 1) % op.pts.length]!));
      if (!locksOk(op.pts, locks)) return { error: "shape-cannot-close" };
      // a new drawing replaces the shape in the room's own coordinates: its offset on the drawing canvas is not a move,
      // so the room's place on the floor and its partitions stay as they are
      return { room: { ...r, outline: { pts: n.pts, ids: op.pts.map((_, i) => `w${i}`) }, locks, length: storeLength(Math.max(...xs)), width: storeLength(Math.max(...ys)) } };
    }
    case "clearOutline":
      if (!r.outline) return { error: "nothing-to-clear" };
      return { room: { ...r, outline: undefined, locks: undefined }, explicit: { kind: "outline", id: "outline", action: "removed", before: r.outline } };
    case "addOpening": {
      const o = op.opening;
      if (!o || typeof o.id !== "string" || !o.id) return { error: "no-id" };
      if (idTaken(r, o.id)) return { error: "id-taken" };
      const room = { ...r, openings: [...(r.openings ?? []), { ...o }] };
      const e = first(checkOpening(o, room, s)); if (e) return { error: e };
      return { room };
    }
    case "updateOpening": {
      const i = (r.openings ?? []).findIndex(x => x.id === op.id); if (i < 0) return { error: "no-such-element" };
      const o = { ...r.openings[i]!, ...op.patch, id: op.id };
      const room = { ...r, openings: r.openings.map((x, k) => (k === i ? o : x)) };
      const e = added(checkOpening(o, room, s), checkOpening(r.openings[i]!, r, s)); if (e) return { error: e };
      return { room };
    }
    case "removeOpening": {
      const i = (r.openings ?? []).findIndex(x => x.id === op.id); if (i < 0) return { error: "no-such-element" };
      return { room: { ...r, openings: removeKeepingWalls(r.openings, i, openingWall) }, explicit: { kind: "opening", id: op.id, action: "removed", before: r.openings[i] } };
    }
    case "addPartition": {
      const w = op.partition;
      if (!w || typeof w.id !== "string" || !w.id) return { error: "no-id" };
      if (idTaken(r, w.id)) return { error: "id-taken" };
      const e = first(checkPartition(w, s)); if (e) return { error: e };
      return { room: { ...r, walls: [...(r.walls ?? []), { ...w }] } };
    }
    case "updatePartition": {
      const list = r.walls ?? [], i = list.findIndex(x => x.id === op.id); if (i < 0) return { error: "no-such-element" };
      const w = { ...list[i]!, ...op.patch, id: op.id };
      const e = added(checkPartition(w, s), checkPartition(list[i]!, s)); if (e) return { error: e };
      return { room: { ...r, walls: list.map((x, k) => (k === i ? w : x)) } };
    }
    case "removePartition": {
      const w = (r.walls ?? []).find(x => x.id === op.id); if (!w) return { error: "no-such-element" };
      return { room: { ...r, walls: (r.walls ?? []).filter(x => x.id !== op.id) }, explicit: { kind: "partition", id: op.id, action: "removed", before: w } };
    }
    case "addPart": {
      const p = op.part;
      if (!p || typeof p.id !== "string" || !p.id) return { error: "no-id" };
      if (idTaken(r, p.id)) return { error: "id-taken" };
      const room = { ...r, parts: [...(r.parts ?? []), { ...p }] };
      const e = first(checkPart(p, room, s)); if (e) return { error: e };
      return { room };
    }
    case "updatePart": {
      const list = r.parts ?? [], i = list.findIndex(x => x.id === op.id); if (i < 0) return { error: "no-such-element" };
      const p = { ...list[i]!, ...op.patch, id: op.id };
      const room = { ...r, parts: list.map((x, k) => (k === i ? p : x)) };
      const e = added(checkPart(p, room, s), checkPart(list[i]!, r, s)); if (e) return { error: e };
      return { room };
    }
    case "removePart": {
      const list = r.parts ?? [], i = list.findIndex(x => x.id === op.id); if (i < 0) return { error: "no-such-element" };
      const p = list[i]!;
      return { room: { ...r, parts: removeKeepingWalls(list, i, partWall) }, explicit: { kind: p.kind === "cut" ? "cut" : "niche", id: op.id, action: "removed", before: p } };
    }
    default:
      return { error: "unknown-operation" };
  }
}

// Each check lists every problem it finds (not only the first), so an update can tell a problem the edit causes from
// one the element already had.
function checkOpening(o: Opening, room: Room, s: Shape | null): string[] {
  const errs: string[] = [];
  const w = parseLength(o.w), h = parseLength(o.h), H = parseLength(room.height);
  if (!validLength(w) || !validLength(h)) return ["not-a-length"];
  // how many identical doors / windows: a whole number from 1 (a negative or endless count would add wall area)
  const countOk = o.count === undefined || (Number.isInteger(o.count) && o.count >= 1 && o.count <= 99);
  if (!countOk) errs.push("not-a-count");
  // the wall: the saved one, else the one the sketch gives it by its place in the list
  const index = (room.openings ?? []).findIndex(x => x.id === o.id), side = openingWall(o, Math.max(0, index));
  const sideOk = SIDES.includes(side);
  if (!sideOk) errs.push("no-such-wall");
  if (o.t !== undefined && (typeof o.t !== "number" || !Number.isFinite(o.t) || o.t < 0 || o.t > 1)) errs.push("not-a-position");
  // all doors and windows of that wall together, where the sketch puts them: they must fit and must not overlap
  if (s && sideOk) {                       // (an invalid count is read as 1, as the layout reads it)
    const t = openingTrouble(s, room);
    if (t.tooLong.has(side)) errs.push("wider-than-wall");
    else if (t.overlap.has(side)) errs.push("openings-overlap");
  }
  if (H !== null && h > H + 1e-9) errs.push("taller-than-room");
  return errs;
}
function checkPartition(w: InnerWall, s: Shape | null): string[] {
  if (![w.x1, w.y1, w.x2, w.y2].every(v => typeof v === "number" && Number.isFinite(v))) return ["not-a-number"];
  const errs: string[] = [];
  const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
  if (len < MIN_PARTITION) errs.push("too-short");
  if (w.th !== undefined && !(typeof w.th === "number" && w.th > 0 && w.th < 48)) errs.push("not-a-thickness");
  if (w.h !== undefined && !(typeof w.h === "number" && w.h > 0 && w.h <= MAX_LENGTH)) errs.push("not-a-height");
  for (const [key, e] of [["door", w.door], ["niche", w.niche]] as const) {
    if (!e) continue;
    if (![e.at, e.w, e.h].every(v => typeof v === "number" && Number.isFinite(v)) || e.w <= 0 || e.h <= 0) errs.push(`${key}-not-a-length`);
    else if (e.at < 0 || e.at + e.w > len + 1e-9) errs.push(`${key}-longer-than-wall`);
  }
  if (!s) { errs.push("no-size"); return errs; }
  // against the room's real floor: not in a cut corner, may reach into a niche bay (Codex, PR #29)
  const c = clipSegment(s.boundary, [w.x1, w.y1], [w.x2, w.y2]);
  if (!c || !same(c[0][0], w.x1, 1e-6) || !same(c[0][1], w.y1, 1e-6) || !same(c[1][0], w.x2, 1e-6) || !same(c[1][1], w.y2, 1e-6)) errs.push("outside-the-room");
  return errs;
}
function checkPart(p: Part, room: Room, s: Shape | null): string[] {
  const a = parseLength(p.length), d = parseLength(p.depth);
  if (!validLength(a) || !validLength(d)) return ["not-a-length"];
  if (p.kind !== "add" && p.kind !== "cut") return ["unknown-kind"];
  if (!s) return ["no-size"];
  if (s.drawn) return ["draw-in-outline"];      // on a drawn shape a niche or cut belongs in the outline itself
  const errs: string[] = [];
  const L = s.box.x1 - s.box.x0, W = s.box.y1 - s.box.y0;
  if (p.kind === "add") {
    const side = partWall(p, Math.max(0, (room.parts ?? []).findIndex(x => x.id === p.id)));
    if (!SIDES.includes(side)) return ["no-such-wall"];
    if (p.pos !== undefined && !["start", "middle", "end"].includes(p.pos)) errs.push("not-a-position");
    // the free part of the wall, between its cut corners — what the sketch can draw
    if (a > rectParts(room, L, W).free(SIDES.indexOf(side)).free + 1e-9) errs.push("longer-than-wall");
    return errs;
  }
  const list = room.parts ?? [], corner = partWall(p, Math.max(0, list.findIndex(x => x.id === p.id)));
  const k = CORNERS.indexOf(corner); if (k < 0) return ["no-such-corner"];
  // one cut per corner: the sketch draws only the first, so a second would be counted but never drawn
  if (list.some((x, i) => x.kind === "cut" && partWall(x, i) === corner && x.id !== p.id)) errs.push("corner-taken");
  const la = k % 2 === 0 ? L : W, ld = k % 2 === 0 ? W : L;
  if (a > la - 1 || d > ld - 1) errs.push("larger-than-room");
  return errs;
}
/** The first problem of a new element, or null. */
const first = (errs: string[]) => errs[0] ?? null;
/** For an update: the first problem the edit causes that the element did not already have, or null. */
const added = (now: string[], before: string[]) => now.find(e => !before.includes(e)) ?? null;

// On an update, a problem the element already had before (an old project's door taller than the room, say) is not a
// reason to refuse the owner's edit: the edit is checked for what it changes, and fitting then corrects the old problem
// with confirmation. A new problem the edit itself would cause is refused.

/** Apply one operation. The input room is never changed; on refusal or pending confirmation it stays the state. */
export function apply(room: Room, op: Op, opts: ApplyOptions = {}): Result {
  // damaged data: an element ID (or outline wall ID) that occurs more than once names no single element, so an edit
  // by it is refused rather than applied to one of them at random (Codex, PR #29)
  const target = op && "id" in op ? op.id : op?.type === "setWall" ? op.wall : null;
  if (target !== null && (op.type === "setWall" ? (room.outline?.ids ?? []).filter(x => x === target).length > 1 : repeatedIds(room).has(target))) return bad("ambiguous-id");
  const r = ensureIds(room);
  const s = shapeOf(r);
  let st: ReturnType<typeof step>;
  try { st = step(r, s, op); } catch { return bad("unknown-operation"); }
  if ("error" in st) return bad(st.error);
  const s2 = shapeOf(st.room);
  if (s2) { const e = validOutline(s2.pts); if (e) return bad(e); }
  if (s2 && (s2.box.x1 - s2.box.x0 > MAX_LENGTH || s2.box.y1 - s2.box.y0 > MAX_LENGTH)) return bad("not-a-length");
  const fitted = s2 ? fitRoom(st.room, s2) : { room: st.room, changes: [] as Change[] };
  // the real floor after fitting (cut corners and niche bays) must be a usable outline too: no overlapping bays, no
  // cuts that meet, no pinched corners — otherwise the operation is refused
  const s3 = s2 ? shapeOf(fitted.room) : null;
  if (s3) { const e = validOutline(s3.boundary); if (e) return bad(e === "walls-cross" ? "parts-overlap" : e); }
  const changes = st.explicit ? [st.explicit, ...fitted.changes] : fitted.changes;
  if (changes.some(isDestructive) && !opts.confirm) return { ok: false, reason: "needs-confirm", preview: fitted.room, changes };
  // nothing really changed (the same value again, an edit to what it already was): the room given is returned as it is
  // — the same object, without the IDs ensureIds would add to an old project — so callers keep their state, the work
  // plan stays and no Undo step is recorded (Codex, PR #29)
  if (!changes.length && JSON.stringify(fitted.room) === JSON.stringify(r)) return { ok: true, room, changes };
  return { ok: true, room: fitted.room, changes };
}

/** Several operations as one: all succeed (each fitted in turn) or none is kept. Confirmation covers them together. */
export function applyAll(room: Room, ops: Op[], opts: ApplyOptions = {}): Result {
  let cur = room; const all: Change[] = [];
  for (const op of ops) {
    const res = apply(cur, op, { confirm: true });
    if (!res.ok) return res;
    cur = res.room; all.push(...res.changes);
  }
  if (all.some(isDestructive) && !opts.confirm) return { ok: false, reason: "needs-confirm", preview: cur, changes: all };
  return { ok: true, room: cur, changes: all };
}

/** Apply to one room of a survey. A geometry change makes that room's work plan out of date (it is cleared, so no
 *  plan computed for the old sizes reaches the estimate); other rooms are untouched (same objects). */
export function applyToSurvey(survey: Survey, roomId: string, op: Op | Op[], opts: ApplyOptions & { now?: string } = {}):
  { ok: true; survey: Survey; changes: Change[] } | Exclude<Result, { ok: true }> {
  if (repeatedRoomIds(survey).has(roomId)) return { ok: false, reason: "invalid", error: "ambiguous-room" };
  const i = survey.rooms.findIndex(r => r.id === roomId);
  if (i < 0) return { ok: false, reason: "invalid", error: "no-such-room" };
  const res = Array.isArray(op) ? applyAll(survey.rooms[i]!, op, opts) : apply(survey.rooms[i]!, op, opts);
  if (!res.ok) return res;
  // an operation that changed nothing (the same value committed again) leaves the survey — and the work plan — as is:
  // apply() then returns the very room it was given, so there is no new state and no extra Undo step
  if (res.room === survey.rooms[i]) return { ok: true, changes: res.changes, survey };
  const room: Room = { ...res.room, plan: undefined };
  return { ok: true, changes: res.changes, survey: { ...survey, ...(opts.now ? { updatedAt: opts.now } : {}), rooms: survey.rooms.map((r, k) => (k === i ? room : r)) } };
}

/** True when the room is in a state the engine can produce: parts fitted, outline usable. */
export function consistent(room: Room): boolean {
  const s = shapeOf(room);
  if (!s) return true;
  if (validOutline(s.pts) || validOutline(s.boundary)) return false;
  return fitRoom(room, s).changes.length === 0;
}
export { isRect };
