// QuoteMaister Geometry Engine v2 — Stage B: reading an old room into a canonical room (owner, 12 December 2026;
// plan: issue #32, rules: docs/QM2-GEO-MIGRATION.md). Pure: no storage, network, randomness or clock.
//
// readRoom(room, floor, decisions) places every old element exactly where the current app draws it, or asks:
//   • the shape — the length × width rectangle with its niches / cut corners (the room sketch and 3D view,
//     components/RoomSketch.tsx, lib/roomGeom.ts), or the drawn outline (the floor plan and roomAreas, when it
//     matches length × width). Where these disagree, or the outline is not usable, the owner chooses;
//   • niches / cut corners — as the sketch draws them (first cut per corner, sizes clamped to the wall); a part that
//     is drawn differently from how it is stored, not drawn at all, or whose wall the app reads two ways, is a question;
//   • doors / windows — the sketch's wall (letter or list place) and place (t, or an even spread, with copies for
//     `count`), the 3D height band (doors from the floor, windows at the sill or 12" under the ceiling). The physical
//     segment the sketch draws must lie on exactly one wall of the chosen shape; otherwise it is a question. Its kind
//     is inferred only from a known name (kinds.ts);
//   • partitions — their coordinates as stored; one that Stage A would refuse (outside the floor, longer door…) is a
//     question, with a fitted proposal when there is one.
// Nothing is ever placed by guessing: every question offers explicit options and the reader never picks one.
import type { Lock, Opening, OpeningKind, P, Partition, RoomGeo, Wall } from "../types";
import { GEO_VERSION } from "../types";
import { TOL, add, lockOf, loopErrors, mul, samePoint } from "../walls";
import { placeOnWall, overlapping, openingErrors } from "../openings";
import { fitPartition, partitionErrors } from "../partitions";
import { ROOM_ID, validate } from "../check";
import { readKind, drawnFromFloor } from "./kinds";
import { LIMITS, finite, isObj, length, list, str, validId, type LegacyInnerWall, type LegacyOpening, type LegacyPart, type LegacyRoom } from "./legacy";

export type Question = { id: string; element: string; topic: string; reason: string; options: string[] };
export type Note = { id: string; what: string; note: string };
export type Coverage = { complete: boolean; notMigrated: Note[]; inferred: Note[] };
/** Where an element is drawn today (room frame), for the preview and the tests. */
export type Drawn = { id: string; legacyId: string; what: "opening" | "partition" | "part"; a: P; b: P; z0?: number; z1?: number; pts?: P[] };   // id "" when not migrated
export type Reading =
  | { status: "incomplete"; reasons: string[] }
  | { status: "questions"; questions: Question[]; used: Record<string, string> }
  | { status: "built"; geo: RoomGeo; idMap: Record<string, string[]>; coverage: Coverage; used: Record<string, string>; drawn: Drawn[]; shape: "rectangle" | "outline" };

const SIDES = ["A", "B", "C", "D"] as const, CORNERS = ["AB", "BC", "CD", "DA"] as const;
const DEFAULT_HEIGHT = 96, DEFAULT_THICKNESS = 4.5;

/** The owner's answers. An answer is used only when its question is asked and the option is offered; open questions
 *  are collected by ID (asking the same question twice keeps one). */
/** Saved IDs are arbitrary text ("__proto__", "constructor" …): dictionaries keyed by them are written as own
 *  properties and read only as own properties, so no key can change or come from Object.prototype (Codex, PR #33). */
export function setOwn<T>(o: Record<string, T>, k: string, v: T): void { Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true }); }
export const getOwn = <T,>(o: Record<string, T>, k: string): T | undefined => (Object.hasOwn(o, k) ? o[k] : undefined);

class Answers {
  used: Record<string, string> = {};
  open = new Map<string, Question>();
  constructor(private given: Record<string, string>) {}
  ask(q: Question): string | null {
    const a = isObj(this.given) ? getOwn(this.given, q.id) : undefined;
    if (typeof a === "string" && q.options.includes(a)) { setOwn(this.used, q.id, a); this.open.delete(q.id); return a; }
    this.open.set(q.id, q);
    return null;
  }
  drop(topic: string) { for (const [id, q] of this.open) if (q.topic === topic) this.open.delete(id); }
  get asked(): Question[] { return [...this.open.values()]; }
}

// ---------------------------------------------------------------------------------------------------------------
// The rectangle with its niches and cut corners, exactly as the room sketch builds it.
type PartIn = { id: string; index: number; kind: "add" | "cut" | "unknown"; key: string; a: number; d: number; pos: string; rawA: number | null; rawD: number | null };
type Tagged = { p: P; tag: string };

function rectLoop(L: number, W: number, parts: PartIn[]): { pts: Tagged[]; drawn: Map<string, { a: number; d: number }> } {
  const corner: P[] = [{ x: 0, y: 0 }, { x: L, y: 0 }, { x: L, y: W }, { x: 0, y: W }];
  const dir: P[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
  const nrm: P[] = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];
  const len = [L, W, L, W];
  const drawn = new Map<string, { a: number; d: number }>();
  const cut: ({ a: number; d: number; id: string } | undefined)[] = [undefined, undefined, undefined, undefined];
  for (const p of parts) {
    if (p.kind !== "cut") continue;
    const k = (CORNERS as readonly string[]).indexOf(p.key);
    if (k < 0 || cut[k]) continue;                                 // the sketch draws only the first cut per corner
    cut[k] = { a: Math.min(p.a, len[k]! - 1), d: Math.min(p.d, len[(k + 1) % 4]! - 1), id: p.id };
    drawn.set(p.id, { a: cut[k]!.a, d: cut[k]!.d });
  }
  const pts: Tagged[] = [];
  for (let k = 0; k < 4; k++) {
    const startOff = cut[(k + 3) % 4]?.d ?? 0, endOff = cut[k]?.a ?? 0, free = len[k]! - startOff - endOff;
    pts.push({ p: add(corner[k]!, mul(dir[k]!, startOff)), tag: SIDES[k]! });
    const bays = parts.filter(p => p.kind === "add" && p.key === SIDES[k]).map(p => {
      const a = Math.min(p.a, free), t = p.pos === "start" ? startOff : p.pos === "middle" ? startOff + (free - a) / 2 : len[k]! - endOff - a;
      drawn.set(p.id, { a, d: p.d });
      return { t, a, d: p.d, id: p.id };
    }).sort((x, y) => x.t - y.t);
    for (const b of bays) {
      const p1 = add(corner[k]!, mul(dir[k]!, b.t)), p2 = add(p1, mul(nrm[k]!, b.d)), p3 = add(p2, mul(dir[k]!, b.a)), p4 = add(p1, mul(dir[k]!, b.a));
      pts.push({ p: p1, tag: `${b.id}:l` }, { p: p2, tag: `${b.id}:b` }, { p: p3, tag: `${b.id}:r` }, { p: p4, tag: SIDES[k]! });
    }
    const endPt = add(corner[k]!, mul(dir[k]!, len[k]! - endOff));
    const c = cut[k];
    if (c) { const q = add(endPt, mul(dir[(k + 1) % 4]!, c.d)); pts.push({ p: endPt, tag: `${c.id}:1` }, { p: q, tag: `${c.id}:2` }, { p: add(q, mul(dir[k]!, c.a)), tag: SIDES[(k + 1) % 4]! }); }
    else pts.push({ p: endPt, tag: SIDES[(k + 1) % 4]! });
  }
  return { pts, drawn };
}
/** Corners → walls: repeated corners dropped, straight-through corners merged (the merged wall keeps the first tag),
 *  tags made unique in order (A, A~2 …). Deterministic: the same parts give the same wall IDs every time. */
function taggedWalls(tagged: Tagged[]): Wall[] {
  let t = tagged.filter((x, i) => !samePoint(x.p, tagged[(i + 1) % tagged.length]!.p, 1e-9));
  for (let changed = true; changed && t.length > 3;) {
    changed = false;
    for (let i = 0; i < t.length; i++) {
      const a = t[(i - 1 + t.length) % t.length]!.p, b = t[i]!.p, c = t[(i + 1) % t.length]!.p;
      const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x), dt = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
      if (Math.abs(cr) < 1e-9 && dt > 0) { t = t.filter((_, k) => k !== i); changed = true; break; }   // wall i-1 absorbs wall i
    }
  }
  const seen = new Map<string, number>();
  return t.map((x, i) => {
    const n = (seen.get(x.tag) ?? 0) + 1; seen.set(x.tag, n);
    const a = x.p, b = t[(i + 1) % t.length]!.p, lock = lockOf(a, b);
    const w: Wall = { id: n === 1 ? x.tag : `${x.tag}~${n}`, a: { ...a }, b: { ...b } };
    return lock ? { ...w, lock } : w;
  });
}

// ---------------------------------------------------------------------------------------------------------------
export function readRoom(roomIn: unknown, decisions: Record<string, string> = {}): Reading {
  try { return read(roomIn, decisions); }
  catch { return { status: "incomplete", reasons: ["damaged-data"] }; }   // never throw on a saved project
}

function read(roomIn: unknown, decisions: Record<string, string>): Reading {
  if (!isObj(roomIn)) return { status: "incomplete", reasons: ["not-a-room"] };
  const room = roomIn as LegacyRoom;
  const reasons: string[] = [];
  if (!validId(room.id)) reasons.push("no-room-id");
  const L = length(room.length), W = length(room.width);
  if (L === null) reasons.push("no-length");
  if (W === null) reasons.push("no-width");
  const openingsIn = list(room.openings), partsIn = list(room.parts), wallsIn = list(room.walls);
  if (openingsIn.length > LIMITS.openings) reasons.push("too-many-openings");
  if (partsIn.length > LIMITS.parts) reasons.push("too-many-parts");
  if (wallsIn.length > LIMITS.partitions) reasons.push("too-many-partitions");
  const outlinePts = isObj(room.outline) ? (room.outline as { pts?: unknown }).pts : undefined;
  if (Array.isArray(outlinePts) && outlinePts.length > LIMITS.outlinePoints) reasons.push("too-many-corners");
  if (reasons.length || L === null || W === null) return { status: "incomplete", reasons };

  const ans = new Answers(decisions);
  const notMigrated: Note[] = [], inferred: Note[] = [];
  const Hread = length(room.height), H = Hread ?? DEFAULT_HEIGHT;
  if (Hread === null) inferred.push({ id: ROOM_ID, what: "height", note: `no usable height; ${DEFAULT_HEIGHT}" as the app shows it` });

  // ---- parts (niches / cut corners) as the sketch reads them, after the owner's answers
  const all: PartIn[] = [], partKeys: string[] = [];
  const partIds = new Set<string>();
  partsIn.forEach((x, i) => {
    const p = (isObj(x) ? x : {}) as LegacyPart;
    let id = validId(p.id) && !partIds.has(p.id) && p.id !== ROOM_ID ? p.id : `part-${i}`;
    while (partIds.has(id)) id = `${id}'`;
    partIds.add(id); partKeys.push(id);
    // the app draws only parts marked exactly "add" or "cut"; any other kind is never turned into a niche or a cut
    const kind = p.kind === "cut" ? "cut" : p.kind === "add" ? "add" : "unknown";
    const listKey = kind === "cut" ? CORNERS[i % 4]! : SIDES[i % 4]!, dropKey = kind === "cut" ? "AB" : "A";
    const wall = str(p.wall), rawA = length(p.length), rawD = length(p.depth), pos = str(p.pos) || "end";
    const part: PartIn = { id, index: i, kind, key: wall || listKey, a: rawA ?? 0, d: rawD ?? 0, pos, rawA, rawD };
    if (!wall && listKey !== dropKey && kind !== "unknown") {
      // contradiction 2: the sketch reads a part without a wall by its list place, the survey dropdown as A / AB
      const a = ans.ask({ id: `part:${id}:wall`, element: id, topic: "part-wall", reason: `no saved wall: the sketch draws it on ${listKey}, the survey list shows ${dropKey}`, options: ["sketch", "survey", "skip"] });
      if (a === "survey") part.key = dropKey;
      if (a === "skip") { notMigrated.push({ id, what: "part", note: "left out by the owner" }); return; }
    }
    if (pos !== "start" && pos !== "middle" && pos !== "end") inferred.push({ id, what: "part", note: `unknown position "${pos}": drawn at the end of its wall, as the sketch does` });
    all.push(part);
  });
  // every part where the sketch draws it today (its own reading, before any answer): the preview's "old" geometry
  const sketchParts: PartIn[] = [];
  partsIn.forEach((x, i) => {
    const p = (isObj(x) ? x : {}) as LegacyPart;
    if (p.kind !== "add" && p.kind !== "cut") return;
    const a = length(p.length) ?? 0, d = length(p.depth) ?? 0;
    if (a > 0 && d > 0) sketchParts.push({ id: partKeys[i]!, index: i, kind: p.kind, key: str(p.wall) || (p.kind === "cut" ? CORNERS[i % 4]! : SIDES[i % 4]!), a, d, pos: str(p.pos) || "end", rawA: a, rawD: d });
  });
  const partDrawn: Drawn[] = [];
  {
    const { pts } = rectLoop(L, W, sketchParts);
    for (const sp of sketchParts) {
      const idx = pts.map((t, k) => (t.tag.startsWith(`${sp.id}:`) ? k : -1)).filter(k => k >= 0);
      if (!idx.length) continue;                                      // not drawn (second cut, no such wall)
      const poly = [...idx.map(k => pts[k]!.p), pts[(idx[idx.length - 1]! + 1) % pts.length]!.p];
      partDrawn.push({ id: "", legacyId: sp.id, what: "part", a: poly[0]!, b: poly[poly.length - 1]!, pts: poly });
    }
  }
  // a part the sketch does not draw: no size, no valid wall / corner, or a second cut on one corner (contradiction 5)
  const drawnCut = new Set<string>();
  const parts: PartIn[] = [];
  for (const p of all) {
    const okKey = p.kind === "cut" ? (CORNERS as readonly string[]).includes(p.key) : (SIDES as readonly string[]).includes(p.key);
    const second = p.kind === "cut" && okKey && drawnCut.has(p.key);
    if (p.kind === "unknown" || !(p.a > 0 && p.d > 0) || !okKey || second) {
      const kindText = str((partsIn[p.index] as LegacyPart | undefined)?.kind) || "none";
      const why = p.kind === "unknown" ? `unknown kind "${kindText}" (kept in the old fields)` : second ? "a second cut on this corner" : !okKey ? "no such wall / corner" : "no usable size";
      const a = ans.ask({ id: `part:${p.id}:undrawn`, element: p.id, topic: "part-undrawn", reason: `${why}: the sketch does not draw it, the areas may count it`, options: ["skip"] });
      if (a === "skip") notMigrated.push({ id: p.id, what: "part", note: `not drawn by the app (${why}); left out by the owner` });
      continue;
    }
    if (p.kind === "cut") drawnCut.add(p.key);
    parts.push(p);
  }

  // ---- the shape: rectangle (sketch) or drawn outline (floor plan, areas)
  const ptsOk = Array.isArray(outlinePts) && outlinePts.length >= 3
    && outlinePts.every(q => Array.isArray(q) && q.length >= 2 && finite(q[0]) && finite(q[1]));
  const opts = ptsOk ? (outlinePts as [number, number][]).map(q => ({ x: q[0], y: q[1] })) : [];
  const outlineNotes: Note[] = [];
  const outlineWalls = ptsOk ? outlineToWalls(room, opts, outlineNotes) : null;
  const outlineValid = !!outlineWalls && loopErrors(outlineWalls).length === 0;
  let counts = false;
  if (outlineValid && opts.length >= 4) {
    const xs = opts.map(p => p.x), ys = opts.map(p => p.y);
    counts = Math.abs(Math.max(...xs) - Math.min(...xs) - L) < 0.2 && Math.abs(Math.max(...ys) - Math.min(...ys) - W) < 0.2;
  }
  // the PR #29 engine's own walls, for openings already saved in its model (wallId + at): its outline whenever it
  // counted there (4+ corners, box = length × width), otherwise the full rectangle A–D — whatever shape is chosen here
  let pr29: Wall[] | null = null;
  if (ptsOk && opts.length >= 4) {
    const xs = opts.map(p => p.x), ys = opts.map(p => p.y);
    if (Math.abs(Math.max(...xs) - Math.min(...xs) - L) < 0.2 && Math.abs(Math.max(...ys) - Math.min(...ys) - W) < 0.2) pr29 = outlineToWalls(room, opts, []);
  }
  let shape: "rectangle" | "outline" = "rectangle";
  if (room.outline !== undefined && room.outline !== null) {
    if (counts && partsIn.length === 0) shape = "outline";
    else {
      const reason = counts ? "the floor plan and the areas use the drawn outline; the room sketch draws the rectangle with its niches / cut corners"
        : outlineValid ? "the drawn outline does not match length × width: the app draws and measures the rectangle (H-4)"
        : "the saved outline is not a usable shape";
      const a = ans.ask({ id: "room:shape", element: ROOM_ID, topic: "shape", reason, options: outlineValid ? ["rectangle", "outline"] : ["rectangle"] });
      if (a === null) return { status: "questions", questions: ans.asked, used: ans.used };
      shape = a === "outline" ? "outline" : "rectangle";
    }
  }
  let walls: Wall[];
  if (shape === "outline") {
    walls = outlineWalls!;
    inferred.push(...outlineNotes);
    ans.drop("part-wall"); ans.drop("part-undrawn");   // the parts are not used with the outline
    // every old part — drawn or not — is left out of the outline and listed, so the room is never complete by omission
    for (const p of partKeys) notMigrated.push({ id: p, what: "part", note: "the drawn outline was chosen: this niche / cut corner is not added to it (the floor plan and areas leave it out too)" });
  } else {
    // contradiction 6: a part drawn clamped is measured in full. Clamping depends on the other parts, so the parts
    // are drawn again after every part the owner leaves out.
    let use = parts;
    for (;;) {
      ans.drop("part-size");
      const { drawn } = rectLoop(L, W, use);
      const out = use.find(p => {
        const d = drawn.get(p.id)!;
        if (Math.abs(d.a - p.a) <= TOL && Math.abs(d.d - p.d) <= TOL) return false;
        return ans.ask({ id: `part:${p.id}:size`, element: p.id, topic: "part-size", reason: `drawn ${d.a}" × ${d.d}", stored ${p.a}" × ${p.d}"`, options: ["as-drawn", "skip"] }) === "skip";
      });
      if (!out) break;
      notMigrated.push({ id: out.id, what: "part", note: "drawn smaller than stored; left out by the owner" });
      use = use.filter(p => p !== out);
    }
    walls = taggedWalls(rectLoop(L, W, use).pts);
  }
  // open questions on the shape come first: an answer may well make the loop valid (Codex, PR #33)
  if (ans.asked.length) return { status: "questions", questions: ans.asked, used: ans.used };
  const loopErr = loopErrors(walls);
  if (loopErr.length) return { status: "incomplete", reasons: [`${shape}-${loopErr[0]}`] };
  return place(room, walls, shape, pr29, partDrawn, L, W, H, ans, notMigrated, inferred, Hread === null);
}

/** The drawn outline's walls: saved IDs when valid and unique, otherwise w0, w1 …; locks kept only where they hold. */
function outlineToWalls(room: LegacyRoom, pts: P[], inferred: Note[]): Wall[] {
  const n = pts.length, o = room.outline as { ids?: unknown };
  const saved = Array.isArray(o.ids) && o.ids.length === n ? o.ids : null;
  const count = new Map<string, number>();
  for (const id of saved ?? []) if (validId(id)) count.set(id, (count.get(id) ?? 0) + 1);
  const taken = new Set([...count.keys(), ROOM_ID]);
  const locksIn = Array.isArray(room.locks) && room.locks.length === n ? room.locks : null;
  return pts.map((a, i) => {
    const b = pts[(i + 1) % n]!, sid = saved?.[i];
    let id: string;
    if (validId(sid) && count.get(sid) === 1 && sid !== ROOM_ID) id = sid;
    else { let k = i; id = `w${k}`; while (taken.has(id)) id = `w${++k}`; taken.add(id); if (saved) inferred.push({ id, what: "wall", note: "missing or repeated wall ID in the saved outline: a new one was given" }); }
    const want = locksIn ? (locksIn[i] === "H" || locksIn[i] === "V" ? (locksIn[i] as Lock) : undefined) : lockOf(a, b);
    const holds = want === undefined || (want === "H" ? Math.abs(a.y - b.y) <= TOL : Math.abs(a.x - b.x) <= TOL);
    if (!holds) inferred.push({ id, what: "lock", note: `saved lock ${want} is not kept by the outline (the floor plan's 0.5" tolerance, contradiction 10): left free` });
    const w: Wall = { id, a: { ...a }, b: { ...b } };
    return holds && want ? { ...w, lock: want } : w;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Doors, windows and partitions on the chosen walls.
type OpenIn = { o: LegacyOpening; i: number; key: string; side: string; drawnSide: string; drawnCopies: number; ow: number | null; oh: number | null; copies: number; nNum: number; name: string };

function place(room: LegacyRoom, walls: Wall[], shape: "rectangle" | "outline", pr29Outline: Wall[] | null, partDrawn: Drawn[], L: number, W: number, H: number, ans: Answers,
  notMigrated: Note[], inferred: Note[], heightInferred: boolean): Reading {
  const taken = new Set<string>([ROOM_ID, ...walls.map(w => w.id)]);
  const idMap: Record<string, string[]> = {};
  const give = (want: string, fallback: string): string => {
    let id = validId(want) && !taken.has(want) ? want : fallback, k = 1;
    while (taken.has(id)) id = `${fallback}-${k++}`;
    taken.add(id);
    return id;
  };
  const corner: P[] = [{ x: 0, y: 0 }, { x: L, y: 0 }, { x: L, y: W }, { x: 0, y: W }];
  const dir: P[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
  const len = [L, W, L, W];
  const drawnList: Drawn[] = [];

  // ---- read every opening: wall, copies, sizes (questions on the wall and the count first)
  const keys = new Set<string>();
  const items: OpenIn[] = [];
  const skip = new Set<string>();
  list(room.openings).forEach((x, i) => {
    const o = (isObj(x) ? x : {}) as LegacyOpening;
    let key = validId(o.id) ? o.id : `opening-${i}`;
    if (keys.has(key)) { key = `${key}@${i}`; while (keys.has(key)) key = `${key}'`; }   // never a key already in use
    keys.add(key);
    const name = str(o.name), raw = o.count;
    const rc = (raw as unknown) || 1, nNum = Number(rc);                  // the sketch's own `o.count || 1`
    const copies = nNum > 0 ? Math.ceil(nNum) : 0;
    let side = str(o.wall);
    let drawnSide = side;
    const placed = typeof o.wallId === "string" && finite(o.at);
    if (!placed && !side) {
      side = drawnSide = SIDES[i % 4]!;
      if (side !== "A") {
        // contradiction 1: no saved wall — the sketch / 3D draw it by list place, the survey list and areas assume A
        const a = ans.ask({ id: `opening:${key}:wall`, element: key, topic: "opening-wall", reason: `no saved wall: the sketch draws it on ${side}, the survey list and areas put it on A`, options: ["sketch", "wall-A", "skip"] });
        if (a === "wall-A") side = "A";
        if (a === "skip") skip.add(key);
      }
    }
    const countOk = raw === undefined || raw === null || (Number.isInteger(raw) && (raw as number) >= 1 && (raw as number) <= LIMITS.count);
    let use = copies;
    if (!countOk) {
      // contradiction 8 and the technical limit: a count the app draws one way and measures another, or absurdly large
      const options = copies >= 1 ? (copies > 1 && copies <= LIMITS.count ? ["drawn", "one", "skip"] : ["one", "skip"]) : ["skip"];
      const a = ans.ask({ id: `opening:${key}:count`, element: key, topic: "opening-count", reason: `count ${String(raw)}: drawn ${Math.min(copies, LIMITS.count + 1) > LIMITS.count ? `more than ${LIMITS.count}` : copies} time(s)`, options });
      if (a === "one") use = 1; else if (a === "skip") skip.add(key); else if (a === null) use = Math.min(copies, 1);
    } else if (copies > 1) inferred.push({ id: key, what: "opening", note: `count ${copies}: ${copies} separate openings where the sketch draws them` });
    items.push({ o, i, key, side: placed ? "" : side, drawnSide: placed ? "" : drawnSide, drawnCopies: copies, ow: length(o.w), oh: length(o.h), copies: use, nNum, name });
  });

  // the technical limit on the expanded openings (counts × entries): keeps every later check bounded (Codex, PR #33)
  if (items.reduce((s, it) => s + (skip.has(it.key) ? 0 : it.copies), 0) > LIMITS.expanded) return { status: "incomplete", reasons: ["too-many-openings"] };
  // ---- where the sketch draws each copy (on the length × width rectangle), and its height band (the 3D rule)
  type Copy = { item: OpenIn; c: number; a: P; b: P; z0: number; z1: number };
  const copies: Copy[] = [];
  const band = (it: OpenIn, door: boolean) => {
    const oh0 = it.oh ?? 0, sill = it.o.sill;
    const z0 = door ? 0 : typeof sill === "number" ? Math.max(0, Math.min(H - oh0, sill)) : Math.max(0, Math.min(H - oh0, H - oh0 - 12));
    return { z0, z1: door ? Math.min(oh0 || 80, H) : Math.min(H, z0 + oh0) };
  };
  // The sketch's spread on each side, with every opening where the app has it (including ones the owner leaves
  // out: leaving one out never moves the others). An opening the owner puts on wall A instead (contradiction 1) is
  // placed where the sketch would draw it on A, the others on A keeping their drawn places.
  const spread = (sideOf: (it: OpenIn) => string, emit: (it: OpenIn) => boolean, out: Copy[] = copies, all = false) => {
    for (let k = 0; k < 4; k++) {
      const onSide = items.filter(it => sideOf(it) === SIDES[k]);
      if (!onSide.some(emit)) continue;
      const total = onSide.reduce((s, it) => s + (it.ow ?? 0) * it.nNum, 0);
      const gap = Math.max(0, (len[k]! - total) / (onSide.length + 1));
      let cur = gap, broken = false;
      for (const it of onSide) {
        const ow = it.ow ?? 0, n = it.nNum > 0 ? Math.min(Math.ceil(it.nNum), LIMITS.count + 1) : 0;
        for (let c = 0; c < n; c++) {
          const fromT = typeof it.o.t === "number" && c === 0;
          const start = fromT ? Math.max(0, Math.min(len[k]! - ow, (it.o.t as number) * (len[k]! - ow))) : cur;
          // after a count above the limit the app's spread is not followed further: later places are not computed
          if ((all || c < it.copies) && emit(it) && (fromT || !broken)) { const z = band(it, drawnFromFloor(it.name)); out.push({ item: it, c, a: add(corner[k]!, mul(dir[k]!, start)), b: add(corner[k]!, mul(dir[k]!, start + ow)), ...z }); }
          cur = start + ow + gap;
        }
        if (it.nNum > LIMITS.count) broken = true;
      }
    }
  };
  spread(it => it.drawnSide, it => it.side === it.drawnSide);
  // the preview's "old" place of every opening: where the app draws it today (all its copies), whatever is answered
  const oldCopies: Copy[] = [];
  spread(it => it.drawnSide, () => true, oldCopies, true);
  for (const it of items) if (it.side !== it.drawnSide && it.side !== "") spread(x => (x === it ? it.side : x.drawnSide), x => x === it);
  // openings already in the PR #29 model (wallId + at): on that engine's walls (rectangle A–D or the outline)
  for (const it of items) {
    if (it.side !== "" || skip.has(it.key)) continue;
    const pr29 = pr29Outline ?? ([0, 1, 2, 3].map(k => ({ id: SIDES[k]!, a: corner[k]!, b: corner[(k + 1) % 4]! })) as Wall[]);
    const w = pr29.find(x => x.id === it.o.wallId);
    const ow = it.ow ?? 0, at0 = it.o.at as number;
    if (!w) { const a = ans.ask({ id: `opening:${it.key}:place`, element: it.key, topic: "opening-place", reason: `saved on wall "${String(it.o.wallId)}", which this room does not have`, options: ["skip"] }); if (a) skip.add(it.key); continue; }
    const l = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), u = { x: (w.b.x - w.a.x) / l, y: (w.b.y - w.a.y) / l };
    const door = drawnFromFloor(it.name), oh0 = it.oh ?? 0, sill = it.o.sill;
    const z0 = door ? 0 : typeof sill === "number" ? sill : H - oh0 - 12;
    copies.push({ item: it, c: 0, a: add(w.a, mul(u, at0)), b: add(w.a, mul(u, at0 + ow)), z0, z1: z0 + oh0 });
  }

  // ---- each opening: sizes, height band, kind, wall of the chosen shape
  const openings: Opening[] = [];
  const keyOf = new Map<string, string>();                              // canonical id -> legacy key
  for (const it of items) {
    if (skip.has(it.key)) { notMigrated.push({ id: it.key, what: "opening", note: "left out by the owner" }); continue; }
    if (ans.open.has(`opening:${it.key}:wall`) || ans.open.has(`opening:${it.key}:count`)) continue;   // answer those first
    if (!(SIDES as readonly string[]).includes(it.side) && it.side !== "") {
      const a = ans.ask({ id: `opening:${it.key}:place`, element: it.key, topic: "opening-place", reason: `saved on wall "${it.side}", which the sketch does not have`, options: ["skip"] });
      if (a) notMigrated.push({ id: it.key, what: "opening", note: "on a wall the app does not draw; left out by the owner" });
      continue;
    }
    const mine = copies.filter(c => c.item === it);
    if (it.ow === null) {
      const a = ans.ask({ id: `opening:${it.key}:width`, element: it.key, topic: "opening-size", reason: "no usable width: the sketch draws it with no width", options: ["skip"] });
      if (a) notMigrated.push({ id: it.key, what: "opening", note: "no width; left out by the owner" });
      continue;
    }
    if (mine.length < it.copies || !mine.length) {
      const a = ans.ask({ id: `opening:${it.key}:place`, element: it.key, topic: "opening-place", reason: "its place cannot be read (after a count above the limit on its wall)", options: ["skip"] });
      if (a) notMigrated.push({ id: it.key, what: "opening", note: "place cannot be read; left out by the owner" });
      continue;
    }
    // the height band the app draws, against the stored sizes
    const z0 = mine[0]!.z0, z1 = mine[0]!.z1;
    if (!finite(z0) || !finite(z1) || !(z1 > z0)) {
      const a = ans.ask({ id: `opening:${it.key}:height`, element: it.key, topic: "opening-height", reason: "the stored height / sill give no usable height band", options: ["skip"] });
      if (a) notMigrated.push({ id: it.key, what: "opening", note: "no usable height; left out by the owner" });
      continue;
    }
    const door = drawnFromFloor(it.name), sill = it.o.sill;
    const mismatch = it.oh === null ? "no stored height" : Math.abs(z1 - z0 - it.oh) > TOL ? `stored height ${it.oh}", drawn ${z1 - z0}"`
      : !door && typeof sill === "number" && Math.abs(z0 - sill) > TOL ? `stored sill ${sill}", drawn at ${z0}"` : "";
    if (mismatch) {
      // contradiction 9 and its kin: the app draws something other than what is stored
      const a = ans.ask({ id: `opening:${it.key}:height`, element: it.key, topic: "opening-height", reason: mismatch, options: ["as-drawn", "skip"] });
      if (a === "skip") { notMigrated.push({ id: it.key, what: "opening", note: `${mismatch}; left out by the owner` }); continue; }
      if (a === null) continue;
    } else if (!door && typeof sill !== "number") inferred.push({ id: it.key, what: "opening", note: `no sill: ${z0}" (12" under the ceiling, as the 3D view draws it)` });
    // the kind (H-1)
    const kr = readKind(it.name, sill);
    let kind: OpeningKind;
    if (kr.status === "inferred") { kind = kr.kind; inferred.push({ id: it.key, what: "opening", note: `kind "${kind}" from the name "${it.name}"` }); }
    else {
      const a = ans.ask({ id: `opening:${it.key}:kind`, element: it.key, topic: "opening-kind", reason: `name "${it.name}" (${kr.reason}); drawn ${kr.drawnAs === "floor" ? "from the floor" : "as a window"}`, options: ["door", "window", "passage"] });
      if (a === null) continue;
      kind = a as OpeningKind;
    }
    // every copy must lie on exactly one wall of the chosen shape (contradiction 3: not in a cut corner or a niche mouth)
    const spots: { wall: Wall; offset: number; c: number; a: P; b: P }[] = [];
    let off = false;
    for (const cp of mine) {
      const on = walls.map(w => ({ w, t: placeOnWall([cp.a, cp.b], w) })).filter(x => x.t !== null);
      if (on.length !== 1) { off = true; break; }
      spots.push({ wall: on[0]!.w, offset: on[0]!.t!, c: cp.c, a: cp.a, b: cp.b });
    }
    if (off) {
      const a = ans.ask({ id: `opening:${it.key}:place`, element: it.key, topic: "opening-place", reason: "where the sketch draws it is not on one wall of this shape (a cut corner, a niche mouth, or off the drawn outline)", options: ["skip"] });
      if (a) notMigrated.push({ id: it.key, what: "opening", note: "not on a wall of the chosen shape; left out by the owner" });
      continue;
    }
    const swing = it.o.swing === "in" || it.o.swing === "out" ? it.o.swing : undefined, hinge = it.o.hinge === "left" || it.o.hinge === "right" ? it.o.hinge : undefined;
    const ids: string[] = [];
    for (const s of spots) {
      const id = give(s.c === 0 ? it.key : `${it.key}#${s.c}`, `op-${it.i}${s.c ? `-${s.c}` : ""}`);
      if (s.c === 0 && id !== it.key) inferred.push({ id, what: "opening", note: `the saved ID "${it.key}" is missing, repeated or taken: a new one was given` });
      const height = z1 - z0, sillNew = kind === "window" ? z0 : 0;
      if (kind !== "window" && z0 > TOL) inferred.push({ id, what: "opening", note: `chosen as ${kind}: stands on the floor (was drawn ${z0}" up)` });
      const op: Opening = { id, kind, wallId: s.wall.id, offset: s.offset, width: it.ow, height, sill: sillNew };
      if (swing) op.swing = swing;
      if (hinge) op.hinge = hinge;
      if (it.name) op.label = it.name;
      openings.push(op); ids.push(id); keyOf.set(id, it.key);
    }
    setOwn(idMap, it.key, ids);
  }
  // two openings may not overlap (contradiction 4): each one involved is a question; leaving one out may settle it
  let kept = openings;
  for (;;) {
    ans.drop("opening-overlap");
    const draft: RoomGeo = { version: GEO_VERSION, height: H, walls, openings: kept, partitions: [] };
    const bad = new Set<string>([...overlapping(kept), ...kept.filter(o => openingErrors(o, draft).length).map(o => o.id)]);
    const out = kept.find(o => bad.has(o.id) && ans.ask({ id: `opening:${keyOf.get(o.id)}:overlap`, element: keyOf.get(o.id)!, topic: "opening-overlap", reason: "overlaps another opening, or is not valid on its wall", options: ["skip"] }) === "skip");
    if (!out) break;
    const key = keyOf.get(out.id)!;
    notMigrated.push({ id: key, what: "opening", note: "overlapped another opening; left out by the owner" });
    const gone = new Set(getOwn(idMap, key) ?? []);
    const n0 = kept.length;
    kept = kept.filter(o => !gone.has(o.id));
    if (kept.length === n0) kept = kept.filter(o => o !== out);   // always progress, whatever the idMap holds
    delete idMap[key];
  }

  // every copy the app draws is migrated or listed: when the owner keeps one of several drawn copies, the others are
  // listed one by one (as one entry above the technical limit), so the room is never complete by omission (Codex)
  for (const it of items) {
    const kept = getOwn(idMap, it.key)?.length ?? 0;
    if (!kept || it.drawnCopies <= kept) continue;
    if (it.drawnCopies <= LIMITS.count) for (let c = kept; c < it.drawnCopies; c++) notMigrated.push({ id: `${it.key}#${c}`, what: "opening", note: `copy ${c + 1} of ${it.drawnCopies} drawn by the app: not migrated (the owner kept ${kept})` });
    else notMigrated.push({ id: `${it.key}#${kept}-${it.drawnCopies - 1}`, what: "opening", note: `copies ${kept + 1}–${it.drawnCopies} of ${it.drawnCopies} drawn by the app (above the limit of ${LIMITS.count}): not migrated` });
  }

  // ---- partitions
  const draftRoom: RoomGeo = { version: GEO_VERSION, height: H, walls, openings: [], partitions: [] };
  const partitions: Partition[] = [];
  const pKeys = new Set<string>(keys);   // one key space for openings and partitions: idMap never mixes them
  list(room.walls).forEach((x, i) => {
    const p = (isObj(x) ? x : {}) as LegacyInnerWall;
    let key = validId(p.id) ? p.id : `partition-${i}`;
    if (pKeys.has(key)) { key = `${key}@${i}`; while (pKeys.has(key)) key = `${key}'`; }
    pKeys.add(key);
    const q = (topic: string, reason: string, options: string[]) => ans.ask({ id: `partition:${key}:${topic}`, element: key, topic: `partition-${topic}`, reason, options });
    const left = (note: string) => notMigrated.push({ id: key, what: "partition", note });
    if (![p.x1, p.y1, p.x2, p.y2].every(finite)) { if (q("damaged", "no usable coordinates", ["skip"])) left("no usable coordinates; left out by the owner"); return; }
    // where the sketch draws it today, whether it is migrated or left out (the preview shows both)
    const old: Drawn = { id: "", legacyId: key, what: "partition", a: { x: p.x1 as number, y: p.y1 as number }, b: { x: p.x2 as number, y: p.y2 as number } };
    drawnList.push(old);
    let thickness = DEFAULT_THICKNESS;
    if (finite(p.th) && p.th > 0 && p.th < 48) thickness = p.th;
    else if (!p.th) inferred.push({ id: key, what: "partition", note: `no thickness: ${DEFAULT_THICKNESS}" as the sketch draws it` });
    else { if (q("thickness", `thickness ${String(p.th)} is not usable`, ["skip"])) left("unusable thickness; left out by the owner"); return; }
    const part: Partition = { id: "", a: { x: p.x1 as number, y: p.y1 as number }, b: { x: p.x2 as number, y: p.y2 as number }, thickness };
    if (p.h !== undefined && p.h !== null) {
      if (finite(p.h) && p.h > 0) part.height = p.h;
      else { if (q("height", `height ${String(p.h)} is not usable`, ["skip"])) left("unusable height; left out by the owner"); return; }
    }
    if (p.door !== undefined && p.door !== null) {
      const d = p.door as Record<string, unknown>;
      if (isObj(d) && [d.at, d.w, d.h].every(finite) && (d.w as number) > 0 && (d.h as number) > 0) part.door = { offset: d.at as number, width: d.w as number, height: d.h as number };
      else { const a = q("door", "the doorway has no usable sizes", ["without-door", "skip"]); if (a === "skip") { left("damaged doorway; left out by the owner"); return; } if (a === null) return;
        notMigrated.push({ id: key, what: "attribute", note: "damaged doorway: the partition is migrated without it (kept in the old fields)" }); }
    }
    if (p.niche !== undefined && p.niche !== null) {
      const n = p.niche as Record<string, unknown>;
      const side = n?.side === -1 ? -1 : n?.side === 1 || n?.side === undefined || n?.side === null ? 1 : 0;
      if (isObj(n) && [n.at, n.w, n.h, n.y].every(finite) && (n.w as number) > 0 && (n.h as number) > 0 && side !== 0) {
        part.niche = { offset: n.at as number, width: n.w as number, height: n.h as number, sill: n.y as number, side };
        if (n.side === undefined || n.side === null) inferred.push({ id: key, what: "partition", note: "niche without a side: side 1, as the sketch draws it" });
        if (n.shelves !== undefined) notMigrated.push({ id: key, what: "attribute", note: "niche shelves: kept in the old fields (not in the model yet)" });
      } else { const a = q("niche", "the niche has no usable sizes", ["without-niche", "skip"]); if (a === "skip") { left("damaged niche; left out by the owner"); return; } if (a === null) return;
        notMigrated.push({ id: key, what: "attribute", note: "damaged niche: the partition is migrated without it (kept in the old fields)" }); }
    }
    if (p.glass === "panel" || p.glass === "door") part.glass = p.glass;
    else if (p.glass) notMigrated.push({ id: key, what: "attribute", note: `glass "${String(p.glass)}": kept in the old fields` });
    if (p.glassTop) notMigrated.push({ id: key, what: "attribute", note: "glass above the partition: kept in the old fields (not in the model yet)" });
    if (p.access) notMigrated.push({ id: key, what: "attribute", note: "access hatch: kept in the old fields (not in the model yet)" });
    if (p.float !== undefined && p.float !== null && p.float !== 0) {
      if (finite(p.float) && p.float > 0) part.float = p.float;
      else { if (q("float", `float ${String(p.float)} is not usable`, ["skip"])) left("unusable float; left out by the owner"); return; }
    }
    if (str(p.label)) part.label = str(p.label);
    // contradiction 7: Stage A refuses a partition outside the floor, too short, with a door longer than itself …
    const errs = partitionErrors(part, draftRoom);
    let final = part;
    if (errs.length) {
      const fit = fitPartition(part, draftRoom);
      const fitOk = !!fit && partitionErrors(fit, draftRoom).length === 0;
      const a = q("fit", `not valid as stored (${errs.join(", ")})`, fitOk ? ["fit", "skip"] : ["skip"]);
      if (a === "skip") { left(`${errs[0]}; left out by the owner`); return; }
      if (a === null) return;
      final = fit!;
    }
    const id = give(key.includes("@") ? "" : key, `pt-${i}`);
    if (id !== key) inferred.push({ id, what: "partition", note: `the saved ID "${key}" is missing, repeated or taken: a new one was given` });
    partitions.push({ ...final, id });
    setOwn(idMap, key, [id]);
    old.id = id;
  });

  // ---- what the model does not hold yet
  const fixtures = list(room.fixtures);
  if (fixtures.length) notMigrated.push({ id: "fixtures", what: "fixtures", note: `${fixtures.length} fixture(s) kept in the old fields (not in the model yet, L-3)` });
  if (isObj(room.ceiling)) notMigrated.push({ id: "ceiling", what: "ceiling", note: "tray ceiling kept in the old fields (not in the model yet, L-2)" });

  if (ans.asked.length) return { status: "questions", questions: ans.asked, used: ans.used };
  const geo: RoomGeo = { version: GEO_VERSION, height: H, walls, openings: kept, partitions };
  const errs = validate(geo);
  if (errs.length) return { status: "incomplete", reasons: errs.map(e => `invalid:${e}`) };
  const dedupe = (xs: Note[]) => xs.filter((x, i) => xs.findIndex(y => y.id === x.id && y.what === x.what && y.note === x.note) === i);
  const nm = dedupe(notMigrated), inf = dedupe(inferred).filter(x => !nm.some(n => n.id === x.id && n.what === x.what));
  const keptIds = new Set(kept.map(o => o.id));
  return { status: "built", geo, idMap, coverage: { complete: nm.length === 0 && !heightInferred, notMigrated: nm, inferred: inf }, used: ans.used,
    drawn: [...partDrawn.map(d => ({ ...d, id: shape === "rectangle" && !nm.some(n => n.id === d.legacyId && n.what === "part") ? d.legacyId : "" })), ...drawnList,
      ...[...oldCopies, ...copies.filter(c => c.item.side === "")]                    // PR #29 openings: their saved place
        .map(c => { const id = getOwn(idMap, c.item.key)?.[c.c] ?? ""; return { id: keptIds.has(id) ? id : "", legacyId: c.c ? `${c.item.key}#${c.c}` : c.item.key, what: "opening" as const, a: c.a, b: c.b, z0: c.z0, z1: c.z1 }; })], shape };
}
