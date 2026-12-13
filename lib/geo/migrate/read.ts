// QuoteMaister Geometry Engine v2 — Stage B: reading an old room into a canonical room (owner, 12 December 2026;
// plans: issues #32, #34 v3; rules: docs/QM2-GEO-MIGRATION.md). Pure: no storage, network, randomness or clock.
//
// readRoom(room, decisions) places every old element exactly where the current app draws it, or asks. Every element
// is a typed source (sources.ts: kind + place in its old list, copy, subfeature) with reason codes and one disposition;
// every canonical wall carries the directed spans of the sources that made it (provenance). The order of the
// questions is fixed: the shape; niches / cut corners (rectangle only); doors and windows (wall and count first, then
// each opening); partitions; and a "skip" answer stops the questions that follow it for that element.
import type { Lock, Opening, OpeningKind, P, Partition, PartitionFeature, RoomGeo, Wall } from "../types";
import { GEO_VERSION } from "../types";
import { MAX_LENGTH } from "../../geometry/units";
import { TOL, add, boundaryCuts, inside, lockOf, loopErrors, mul, samePoint } from "../walls";
import { placeOnWall, overlapping, openingErrors } from "../openings";
import { partitionErrors } from "../partitions";
import { ROOM_ID, validate } from "../check";
import { readKind, drawnFromFloor } from "./kinds";
import { LIMITS, coerced, finite, inRange, isObj, length, list, str, validId, type LegacyInnerWall, type LegacyOpening, type LegacyPart, type LegacyRoom } from "./legacy";
import { dispositionOf, mapKey, refKey, type Code, type Provenance, type Reason, type SourceEntry, type SourceRef, type Span, type TargetRef } from "./sources";

export type Question = { id: string; element: string; topic: string; reason: string; options: string[] };
/** Old geometry of a source, as the current app draws it before any answer (per view where they differ). */
export type Old =
  | { shape: { sketch: P[]; floorPlan: P[] } }
  | { height: { value: number; stored: boolean } }
  | { opening: { a: P; b: P; z0: number | null; z1: number | null } }
  | { partition: { a: P; b: P; th2d: number | null; h3d: number | null; drawn3d: boolean } }
  | { part: { pts: P[] } }
  | { unavailable: string };
export type Reading =
  | { status: "incomplete"; reasons: string[] }
  | { status: "questions"; questions: Question[]; used: Record<string, string> }
  | { status: "built"; geo: RoomGeo; shape: "rectangle" | "outline"; sources: SourceEntry[]; provenance: Provenance[]; idMap: Record<string, string[]>;
      old: Map<string, Old>; used: Record<string, string>; complete: boolean };

const SIDES = ["A", "B", "C", "D"] as const, CORNERS = ["AB", "BC", "CD", "DA"] as const;
const DEFAULT_HEIGHT = 96, DEFAULT_THICKNESS = 4.5, MIN_PARTITION = 6;

/** Saved IDs are arbitrary text: dictionaries keyed by them are written and read as own properties only. */
export function setOwn<T>(o: Record<string, T>, k: string, v: T): void { Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true }); }
export const getOwn = <T,>(o: Record<string, T>, k: string): T | undefined => (Object.hasOwn(o, k) ? o[k] : undefined);

/** The owner's answers: used only for a question that is asked, with an option that is offered. */
class Answers {
  used: Record<string, string> = {};
  open = new Map<string, Question>();
  constructor(private given: Record<string, string>) {}
  ask(id: string, element: string, topic: string, reason: string, options: string[]): string | null {
    const a = isObj(this.given) ? getOwn(this.given, id) : undefined;
    if (typeof a === "string" && options.includes(a)) { setOwn(this.used, id, a); this.open.delete(id); return a; }
    this.open.set(id, { id, element, topic, reason, options });
    return null;
  }
  drop(pred: (q: Question) => boolean) { for (const [id, q] of this.open) if (pred(q)) this.open.delete(id); for (const id of Object.keys(this.used)) if (pred({ id } as Question)) delete this.used[id]; }
  get asked(): Question[] { return [...this.open.values()]; }
}

/** The book of sources: reasons, targets and old geometry by typed reference. */
class Book {
  shape: "rectangle" | "outline" = "rectangle";
  private m = new Map<string, { ref: SourceRef; savedId: string | null; reasons: Reason[]; targets: TargetRef[]; range?: [number, number] }>();
  old = new Map<string, Old>();
  get(ref: SourceRef, savedId?: unknown) {
    const k = refKey(ref);
    let e = this.m.get(k);
    if (!e) { e = { ref, savedId: typeof savedId === "string" && savedId ? savedId : null, reasons: [], targets: [] }; this.m.set(k, e); }
    return e;
  }
  why(ref: SourceRef, code: Code, text: string) { const e = this.get(ref); if (!e.reasons.some(r => r.code === code)) e.reasons.push({ code, text }); }
  target(ref: SourceRef, t: TargetRef) { const e = this.get(ref); if (!e.targets.some(x => x.kind === t.kind && x.id === t.id)) e.targets.push(t); }
  setOld(ref: SourceRef, o: Old) { this.old.set(refKey(ref), o); }
  has(ref: SourceRef) { return this.m.has(refKey(ref)); }
  entries(): SourceEntry[] { return [...this.m.values()].map(e => ({ ...e, disposition: dispositionOf(e.reasons) })); }
}

// ---------------------------------------------------------------------------------------------------------------
// The rectangle with its niches and cut corners, exactly as the room sketch builds it, with the source of every piece.
type PartIn = { occ: number; kind: "add" | "cut"; key: string; a: number; d: number; pos: string };
type Piece = { p: P; ref: SourceRef };

function rectPieces(L: number, W: number, parts: PartIn[]): { pts: Piece[]; size: Map<PartIn, { a: number; d: number }> } {
  const corner: P[] = [{ x: 0, y: 0 }, { x: L, y: 0 }, { x: L, y: W }, { x: 0, y: W }];
  const dir: P[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
  const nrm: P[] = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];
  const len = [L, W, L, W];
  const size = new Map<PartIn, { a: number; d: number }>();
  const cut: ({ a: number; d: number; p: PartIn } | undefined)[] = [undefined, undefined, undefined, undefined];
  for (const p of parts) {
    if (p.kind !== "cut") continue;
    const k = (CORNERS as readonly string[]).indexOf(p.key);
    if (k < 0 || cut[k]) continue;                                    // the sketch draws only the first cut per corner
    cut[k] = { a: Math.min(p.a, len[k]! - 1), d: Math.min(p.d, len[(k + 1) % 4]! - 1), p };
    size.set(p, { a: cut[k]!.a, d: cut[k]!.d });
  }
  const pts: Piece[] = [];
  for (let k = 0; k < 4; k++) {
    const s0 = cut[(k + 3) % 4]?.d ?? 0, e0 = cut[k]?.a ?? 0, free = len[k]! - s0 - e0;
    const side: SourceRef = { kind: "shape", occurrence: 0, sub: SIDES[k]! };
    pts.push({ p: add(corner[k]!, mul(dir[k]!, s0)), ref: side });
    const bays = parts.filter(p => p.kind === "add" && p.key === SIDES[k]).map(p => {
      const a = Math.min(p.a, free), t = p.pos === "start" ? s0 : p.pos === "middle" ? s0 + (free - a) / 2 : len[k]! - e0 - a;
      size.set(p, { a, d: p.d });
      return { p, a, t };
    }).sort((x, y) => x.t - y.t);
    for (const b of bays) {
      const p1 = add(corner[k]!, mul(dir[k]!, b.t)), p2 = add(p1, mul(nrm[k]!, b.p.d)), p3 = add(p2, mul(dir[k]!, b.a)), p4 = add(p1, mul(dir[k]!, b.a));
      const r = (sub: string): SourceRef => ({ kind: "part", occurrence: b.p.occ, sub });
      pts.push({ p: p1, ref: r("l") }, { p: p2, ref: r("b") }, { p: p3, ref: r("r") }, { p: p4, ref: side });
    }
    const endPt = add(corner[k]!, mul(dir[k]!, len[k]! - e0)), c = cut[k], next: SourceRef = { kind: "shape", occurrence: 0, sub: SIDES[(k + 1) % 4]! };
    if (c) {
      const q = add(endPt, mul(dir[(k + 1) % 4]!, c.d)), r = (sub: string): SourceRef => ({ kind: "part", occurrence: c.p.occ, sub });
      pts.push({ p: endPt, ref: r("1") }, { p: q, ref: r("2") }, { p: add(q, mul(dir[k]!, c.a)), ref: next });
    } else pts.push({ p: endPt, ref: next });
  }
  return { pts, size };
}
/** Pieces → walls: zero-length pieces dropped, straight-through corners merged (the merged wall keeps the spans of
 *  every piece it absorbed, in order). Wall IDs: rectangle sides A, B, C, D (pieces A~2 …), part walls p<n>.<sub>. */
function piecesToWalls(pieces: Piece[]): { walls: Wall[]; provenance: Provenance[] } {
  type Edge = { a: P; b: P; spans: { ref: SourceRef; len: number }[] };
  let e: Edge[] = pieces.map((x, i) => ({ a: x.p, b: pieces[(i + 1) % pieces.length]!.p, spans: [{ ref: x.ref, len: Math.hypot(pieces[(i + 1) % pieces.length]!.p.x - x.p.x, pieces[(i + 1) % pieces.length]!.p.y - x.p.y) }] }))
    .filter(x => !samePoint(x.a, x.b, 1e-9));
  for (let changed = true; changed && e.length > 3;) {
    changed = false;
    for (let i = 0; i < e.length; i++) {
      const p = e[(i - 1 + e.length) % e.length]!, c = e[i]!;
      const ux = p.b.x - p.a.x, uy = p.b.y - p.a.y, vx = c.b.x - c.a.x, vy = c.b.y - c.a.y;
      if (Math.abs(ux * vy - uy * vx) < 1e-9 && ux * vx + uy * vy > 0) {
        const j = (i - 1 + e.length) % e.length;
        e[j] = { a: p.a, b: c.b, spans: [...p.spans, ...c.spans] };
        e = e.filter((_, k) => k !== i); changed = true; break;
      }
    }
  }
  const seen = new Map<string, number>();
  const walls: Wall[] = [], provenance: Provenance[] = [];
  for (const x of e) {
    const r = x.spans[0]!.ref, base = r.kind === "part" ? `p${r.occurrence}.${r.sub}` : r.sub!;
    const n = (seen.get(base) ?? 0) + 1; seen.set(base, n);
    const id = n === 1 ? base : `${base}~${n}`, lock = lockOf(x.a, x.b);
    const w: Wall = { id, a: { ...x.a }, b: { ...x.b } };
    walls.push(lock ? { ...w, lock } : w);
    let at = 0;
    const spans: Span[] = x.spans.map(s => { const sp = { ref: s.ref, from: at, to: at + s.len }; at += s.len; return sp; });
    provenance.push({ wallId: id, spans });
  }
  return { walls, provenance };
}

// ---------------------------------------------------------------------------------------------------------------
export function readRoom(roomIn: unknown, decisions: Record<string, string> = {}): Reading {
  try { return read(roomIn, decisions); }
  catch { return { status: "incomplete", reasons: ["damaged-data"] }; }   // never throw on a saved project
}

const wallText = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "");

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

  const ans = new Answers(decisions), book = new Book();
  for (const name of ["openings", "walls", "parts", "fixtures"] as const) {
    const v = room[name];
    if (v !== undefined && v !== null && !Array.isArray(v)) book.why({ kind: "collection", occurrence: 0, sub: name }, "damaged-collection", `"${name}" is not a list: nothing in it can be read`);
  }
  const Hread = length(room.height), H = Hread ?? DEFAULT_HEIGHT;
  book.get({ kind: "height", occurrence: 0 });
  book.setOld({ kind: "height", occurrence: 0 }, { height: { value: H, stored: Hread !== null } });
  if (Hread === null) book.why({ kind: "height", occurrence: 0 }, "height-missing", `no usable height: ${DEFAULT_HEIGHT}" as the app shows it`);

  // ---- the shape (decided first: with the drawn outline the parts are not read at all)
  const ptsFinite = Array.isArray(outlinePts) && outlinePts.length >= 3 && outlinePts.every(q => Array.isArray(q) && q.length >= 2 && finite(q[0]) && finite(q[1]));
  const ptsOk = ptsFinite && (outlinePts as unknown[][]).every(q => inRange(q[0]) && inRange(q[1]));       // B7-3
  const opts = ptsOk ? (outlinePts as [number, number][]).map(q => ({ x: q[0], y: q[1] })) : [];
  let box = false;
  if (ptsOk) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of opts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    box = Math.abs(x1 - x0 - L) < 0.2 && Math.abs(y1 - y0 - W) < 0.2;
  }
  const outline = ptsOk ? outlineToWalls(room, opts) : null;
  const outlineValid = !!outline && loopErrors(outline.walls).length === 0;
  const counts = outlineValid && opts.length >= 4 && box;
  const shapeRef: SourceRef = { kind: "shape", occurrence: 0 };
  book.get(shapeRef);
  if (ptsFinite && !ptsOk) book.why(shapeRef, "outline-out-of-range", `a saved outline corner lies beyond ±${MAX_LENGTH}": the outline cannot be used`);
  let shape: "rectangle" | "outline" = "rectangle";
  if (room.outline !== undefined && room.outline !== null) {
    if (counts && partsIn.length === 0) { shape = "outline"; book.why(shapeRef, "outline-used", "the drawn outline, as the floor plan and the areas use it"); }
    else {
      const reason = counts ? "the floor plan and the areas use the drawn outline; the room sketch draws the rectangle with its niches / cut corners"
        : outlineValid ? "the drawn outline does not match length × width: the app draws and measures the rectangle (H-4)" : "the saved outline is not a usable shape";
      const a = ans.ask("room/shape", ROOM_ID, "shape", reason, outlineValid ? ["rectangle", "outline"] : ["rectangle"]);
      if (a === null) return { status: "questions", questions: ans.asked, used: ans.used };
      if (a === "outline") { shape = "outline"; book.why(shapeRef, "outline-chosen", "the drawn outline was chosen"); }
      else if (ptsOk && box) book.why(shapeRef, "outline-dropped", "the rectangle was chosen: the outline the floor plan draws is not kept");
      else book.why(shapeRef, "outline-unused", "the rectangle was chosen: the saved outline (not drawn by the app) is not kept");
    }
  }
  book.shape = shape;
  if (shape === "outline") partsIn.forEach((p0, i) => (book.get({ kind: "part", occurrence: i }, isObj(p0) ? (p0 as LegacyPart).id : undefined), book.why({ kind: "part", occurrence: i }, isObj(p0) ? "part-outline-chosen" : "part-damaged", isObj(p0) ? "the drawn outline was chosen: niches / cut corners are not added to it" : "not a readable niche / cut corner")));

  // ---- niches / cut corners as the sketch reads them, after the answers (rectangle only)
  const parts: PartIn[] = [];
  if (shape === "rectangle") partsIn.forEach((x, i) => {
    const ref: SourceRef = { kind: "part", occurrence: i };
    const p = (isObj(x) ? x : {}) as LegacyPart;
    book.get(ref, p.id);
    if (!isObj(x)) { book.why(ref, "part-damaged", "not a readable niche / cut corner"); return; }
    if (p.kind !== "add" && p.kind !== "cut") { book.why(ref, "part-unknown-kind", `unknown kind "${wallText(p.kind) || "none"}": the app draws nothing (kept in the old fields)`); return; }
    const listKey = p.kind === "cut" ? CORNERS[i % 4]! : SIDES[i % 4]!, dropKey = p.kind === "cut" ? "AB" : "A";
    const wall = wallText(p.wall);
    let key = wall || listKey;
    if (!wall && listKey !== dropKey) {
      // contradiction 2: the sketch reads a part without a wall by its list place, the survey dropdown as A / AB
      const a = ans.ask(`part/${i}/wall`, `part ${i}`, "part-wall", `no saved wall: the sketch draws it on ${listKey}, the survey list shows ${dropKey}`, ["sketch", "survey", "skip"]);
      if (a === "survey") { key = dropKey; book.why(ref, "part-survey-wall", `put on ${dropKey}, as the survey list shows it`); }
      if (a === "skip") { book.why(ref, "part-skipped", "left out by the owner"); return; }
    }
    const pos = str(p.pos) || "end";
    if (pos !== "start" && pos !== "middle" && pos !== "end") book.why(ref, "part-position-default", `unknown position "${pos}": drawn at the end of its wall, as the sketch does`);
    parts.push({ occ: i, kind: p.kind, key, a: length(p.length) ?? 0, d: length(p.depth) ?? 0, pos });
  });
  const drawable: PartIn[] = [], cutSeen = new Set<string>();
  for (const p of parts) {
    const ref: SourceRef = { kind: "part", occurrence: p.occ };
    const okKey = p.kind === "cut" ? (CORNERS as readonly string[]).includes(p.key) : (SIDES as readonly string[]).includes(p.key);
    if (!(p.a > 0 && p.d > 0)) { book.why(ref, "part-no-size", "no usable size: the app draws nothing"); continue; }
    if (!okKey) { if (ans.ask(`part/${p.occ}/undrawn`, `part ${p.occ}`, "part-undrawn", `no such wall / corner "${p.key}": the sketch does not draw it`, ["skip"])) book.why(ref, "part-no-wall", "on a wall / corner the app does not have; left out by the owner"); continue; }
    if (p.kind === "cut" && cutSeen.has(p.key)) { if (ans.ask(`part/${p.occ}/undrawn`, `part ${p.occ}`, "part-undrawn", "a second cut on this corner: the sketch does not draw it, the areas subtract it", ["skip"])) book.why(ref, "part-second-cut", "second cut on one corner; left out by the owner"); continue; }
    if (p.kind === "cut") cutSeen.add(p.key);
    drawable.push(p);
  }

  // ---- the walls and their provenance
  let walls: Wall[], provenance: Provenance[];
  if (shape === "outline") { walls = outline!.walls; provenance = outline!.provenance; }
  else {
    // contradiction 6: a part drawn clamped is measured in full; clamping depends on the other parts, so the parts are
    // drawn again after every part the owner leaves out
    let use = drawable;
    const left = new Set<string>();
    for (;;) {
      ans.drop(q => q.id.endsWith("/size") && q.id.startsWith("part/") && !left.has(q.id));
      for (const p of use) { const e = book.get({ kind: "part", occurrence: p.occ }); e.reasons = e.reasons.filter(r => r.code !== "part-clamped"); }
      const { size } = rectPieces(L, W, use);
      let out: PartIn | null = null;
      for (const p of use) {
        const d = size.get(p)!;
        if (Math.abs(d.a - p.a) <= TOL && Math.abs(d.d - p.d) <= TOL) continue;
        const a = ans.ask(`part/${p.occ}/size`, `part ${p.occ}`, "part-size", `drawn ${d.a}" × ${d.d}", stored ${p.a}" × ${p.d}"`, ["as-drawn", "skip"]);
        if (a === "skip") { out = p; break; }
        if (a === "as-drawn") book.why({ kind: "part", occurrence: p.occ }, "part-clamped", `drawn ${d.a}" × ${d.d}" (stored ${p.a}" × ${p.d}")`);
      }
      if (!out) break;
      book.why({ kind: "part", occurrence: out.occ }, "part-skipped", "drawn smaller than stored; left out by the owner");
      left.add(`part/${out.occ}/size`);
      use = use.filter(p => p !== out);
    }
    ({ walls, provenance } = piecesToWalls(rectPieces(L, W, use).pts));
  }
  // old geometry: the sketch's own drawing before any answer, and the floor plan's
  {
    const sk: PartIn[] = [];
    partsIn.forEach((x, i) => {
      const p = (isObj(x) ? x : {}) as LegacyPart;
      if (p.kind !== "add" && p.kind !== "cut") return;
      const a = length(p.length) ?? 0, d = length(p.depth) ?? 0;
      if (a > 0 && d > 0) sk.push({ occ: i, kind: p.kind, key: wallText(p.wall) || (p.kind === "cut" ? CORNERS[i % 4]! : SIDES[i % 4]!), a, d, pos: str(p.pos) || "end" });
    });
    const { pts } = rectPieces(L, W, sk);
    for (const p of sk) {
      const idx = pts.map((t, k) => (t.ref.kind === "part" && t.ref.occurrence === p.occ ? k : -1)).filter(k => k >= 0);
      if (idx.length) book.setOld({ kind: "part", occurrence: p.occ }, { part: { pts: [...idx.map(k => pts[k]!.p), pts[(idx[idx.length - 1]! + 1) % pts.length]!.p] } });
    }
    const Lf = length(room.length) ?? 120, Wf = length(room.width) ?? 96;
    let fp: P[] = [{ x: 0, y: 0 }, { x: Lf, y: 0 }, { x: Lf, y: Wf }, { x: 0, y: Wf }];
    if (ptsOk) { const xs = opts.map(p => p.x), ys = opts.map(p => p.y); if (Math.abs(Math.max(...xs) - Math.min(...xs) - Lf) < 0.2 && Math.abs(Math.max(...ys) - Math.min(...ys) - Wf) < 0.2) fp = opts; }
    book.setOld(shapeRef, { shape: { sketch: pts.map(t => t.p), floorPlan: fp } });
  }
  if (ans.asked.length) return { status: "questions", questions: ans.asked, used: ans.used };
  const loopErr = loopErrors(walls);
  if (loopErr.length) return { status: "incomplete", reasons: [`${shape}-${loopErr[0]}`] };
  for (const pr of provenance) for (const s of pr.spans) book.target(s.ref.kind === "part" ? { kind: "part", occurrence: s.ref.occurrence } : shapeRef, { kind: "wall", id: pr.wallId });
  return place(room, walls, provenance, ptsOk && opts.length >= 4 && box ? outline!.pr29 : null, L, W, H, ans, book);
}

/** The drawn outline's walls: saved IDs when valid and unique, otherwise w0, w1 …; locks kept only where they hold. */
function outlineToWalls(room: LegacyRoom, pts: P[]): { walls: Wall[]; provenance: Provenance[]; pr29: Pr29Wall[] } {
  const n = pts.length, o = room.outline as { ids?: unknown };
  const saved = Array.isArray(o.ids) && o.ids.length === n ? o.ids : null;
  const count = new Map<string, number>();
  for (const id of saved ?? []) if (validId(id)) count.set(id, (count.get(id) ?? 0) + 1);
  const taken = new Set([...count.keys(), ROOM_ID]);
  const locksIn = Array.isArray(room.locks) && room.locks.length === n ? room.locks : null;
  const walls = pts.map((a, i) => {
    const b = pts[(i + 1) % n]!, sid = saved?.[i];
    let id: string;
    if (validId(sid) && count.get(sid) === 1 && sid !== ROOM_ID) id = sid;
    else { let k = i; id = `w${k}`; while (taken.has(id)) id = `w${++k}`; taken.add(id); }
    const want = locksIn ? (locksIn[i] === "H" || locksIn[i] === "V" ? (locksIn[i] as Lock) : undefined) : lockOf(a, b);
    const holds = want === undefined || (want === "H" ? Math.abs(a.y - b.y) <= TOL : Math.abs(a.x - b.x) <= TOL);
    const w: Wall = { id, a: { ...a }, b: { ...b } };
    return holds && want ? { ...w, lock: want } : w;
  });
  const provenance = walls.map((w, i) => ({ wallId: w.id, spans: [{ ref: { kind: "shape" as const, occurrence: 0, sub: `edge-${i}` }, from: 0, to: Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) }] }));
  // the PR #29 engine's own IDs for the same edges (lib/geometry/model.ts wallIds: saved when non-empty and unique —
  // "room" included — else w<k>): openings saved by it point at these (B7-1). `saved` keeps the raw saved ID.
  const pTaken = new Set(count.keys());
  const pr29 = walls.map((w, i) => {
    const sid = saved?.[i];
    let id: string;
    if (validId(sid) && count.get(sid) === 1) id = sid;
    else { let k = i; id = `w${k}`; while (pTaken.has(id)) id = `w${++k}`; pTaken.add(id); }
    return { ...w, id, saved: typeof sid === "string" ? sid : undefined };
  });
  return { walls, provenance, pr29 };
}

// ---------------------------------------------------------------------------------------------------------------
// Doors, windows and partitions on the chosen walls.
/** A saved count the migration cannot trust (B6-3, B7-4): a type the views coerce inconsistently, a non-finite number,
 *  or a string the views read as NaN / ±Infinity / beyond the safe integers. Numeric strings the views read one way
 *  (" 2", "1e3", "2.5") are counts like any other (an odd one is asked). */
export function countDamaged(raw: unknown): boolean {
  if (raw === undefined || raw === null) return false;
  if (typeof raw !== "number" && typeof raw !== "string") return true;          // boolean / list / object: coerced inconsistently
  if (typeof raw === "number" && !Number.isFinite(raw)) return true;            // NaN / ±Infinity: never written by the app (and not JSON)
  const n = Number(raw || 1);                                                    // the sketch's `count || 1`, ToNumber as the views use it
  return !Number.isFinite(n) || Math.abs(n) > Number.MAX_SAFE_INTEGER;           // "abc", "1e309": the wall's spread breaks / never ends
}
const describe = (v: unknown): string => (typeof v === "number" ? String(v) : typeof v === "string" ? JSON.stringify(v.slice(0, 40)) : typeof v);

type Pr29Wall = Wall & { saved?: string };
type OpenIn = { o: LegacyOpening; i: number; obj: boolean; placed: boolean; side: string; drawnSide: string; N: number; keep: number; nNum: number;
  ow: number | null; oh: number | null; name: string; skip: Code | null; pending: boolean; countOne: boolean; countDrawn: boolean; countBad: boolean };

function place(room: LegacyRoom, walls: Wall[], provenance: Provenance[], pr29Outline: Pr29Wall[] | null,
  L: number, W: number, H: number, ans: Answers, book: Book): Reading {
  const corner: P[] = [{ x: 0, y: 0 }, { x: L, y: 0 }, { x: L, y: W }, { x: 0, y: W }];
  const dir: P[] = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
  const len = [L, W, L, W];
  const idMap: Record<string, string[]> = {};

  // canonical IDs: every valid saved ID used exactly once is reserved first, for its own element; the rest get
  // generated IDs that are never a reserved one (M3)
  const taken = new Set<string>([ROOM_ID, ...walls.map(w => w.id)]);
  const savedCount = new Map<string, number>();
  for (const x of [...list(room.openings), ...list(room.walls)]) { const id = isObj(x) ? (x as { id?: unknown }).id : undefined; if (validId(id)) savedCount.set(id, (savedCount.get(id) ?? 0) + 1); }
  const reserved = new Set([...savedCount].filter(([id, n]) => n === 1 && !taken.has(id)).map(([id]) => id));
  const allocated = new Set<string>();
  const give = (saved: unknown, fallback: string): string => {
    if (validId(saved) && reserved.has(saved) && !allocated.has(saved)) { allocated.add(saved); taken.add(saved); return saved; }
    let id = fallback, k = 1;
    while (taken.has(id) || reserved.has(id)) id = `${fallback}~${k++}`;
    taken.add(id); allocated.add(id);
    return id;
  };

  // ---- every opening: wall and count first
  const items: OpenIn[] = list(room.openings).map((x, i) => {
    const obj = isObj(x), o = (obj ? x : {}) as LegacyOpening;
    const placed = typeof o.wallId === "string" && finite(o.at);
    const wall = wallText(o.wall), drawnSide = placed ? "" : wall || SIDES[i % 4]!;
    const nNum = Number((o.count as unknown) || 1);                                               // the sketch's `count || 1`
    const countBad = countDamaged(o.count), N = countBad ? 0 : nNum > 0 ? Math.ceil(nNum) : 0;
    return { o, i, obj, placed, side: drawnSide, drawnSide, N, keep: countBad ? 0 : N, nNum, ow: length(o.w), oh: length(o.h), name: wallText(o.name), skip: null, pending: false, countOne: false, countDrawn: false, countBad };
  });
  for (const it of items) {
    if (!it.obj || it.countBad) continue;                          // damaged: listed, never asked
    if (!it.placed && !wallText(it.o.wall) && it.i % 4 !== 0) {
      // contradiction 1: no saved wall — the sketch / 3D draw it by list place, the survey list and areas assume A
      const a = ans.ask(`opening/${it.i}/wall`, `opening ${it.i}`, "opening-wall", `no saved wall: the sketch draws it on ${it.drawnSide}, the survey list and areas put it on A`, ["sketch", "wall-A", "skip"]);
      if (a === "wall-A") it.side = "A";
      if (a === "skip") it.skip = "opening-skipped";
      if (a === null) it.pending = true;
    }
    if (it.skip) continue;                                          // B7-2: a skipped element is asked nothing more
    const raw = it.o.count;
    const ok = raw === undefined || raw === null || (Number.isInteger(raw) && (raw as number) >= 1 && (raw as number) <= LIMITS.count);
    if (!ok) {
      // contradiction 8 and the technical limit: a count drawn one way and measured another, or absurdly large
      const options = it.N >= 1 ? (it.N > 1 && it.N <= LIMITS.count ? ["drawn", "one", "skip"] : ["one", "skip"]) : ["skip"];
      const a = ans.ask(`opening/${it.i}/count`, `opening ${it.i}`, "opening-count", `count ${String(raw)}: drawn ${it.N > LIMITS.count ? `more than ${LIMITS.count}` : it.N} time(s)`, options);
      if (a === "one") { it.keep = 1; it.countOne = true; } else if (a === "skip") it.skip = "opening-skipped"; else if (a === "drawn") it.countDrawn = true; else { it.pending = true; it.keep = Math.min(it.N, 1); }
    }
  }
  if (items.reduce((s, it) => s + (it.skip || !it.obj || it.countBad ? 0 : it.keep), 0) > LIMITS.expanded) return { status: "incomplete", reasons: ["too-many-openings"] };

  // ---- where the sketch draws each copy (on the length × width rectangle) and its 3D height band
  type Copy = { c: number; a: P; b: P; z0: number; z1: number; door: boolean } | { c: number; unreadable: true };
  const band = (it: OpenIn) => {
    const oh0 = it.oh ?? 0, sill = it.o.sill, door = drawnFromFloor(it.name);
    const z0 = door ? 0 : typeof sill === "number" ? Math.max(0, Math.min(H - oh0, sill)) : Math.max(0, Math.min(H - oh0, H - oh0 - 12));
    return { z0, z1: door ? Math.min(oh0 || 80, H) : Math.min(H, z0 + oh0), door };
  };
  /** The spread on every wall with all openings where the app has them (leaving one out never moves the others). */
  const spread = (sideOf: (it: OpenIn) => string, emit: (it: OpenIn) => boolean): Map<OpenIn, Copy[]> => {
    const out = new Map<OpenIn, Copy[]>();
    for (let k = 0; k < 4; k++) {
      const onSide = items.filter(it => sideOf(it) === SIDES[k]);
      if (!onSide.some(emit)) continue;
      const total = onSide.reduce((s, it) => s + (it.ow ?? 0) * it.nNum, 0), gap = Math.max(0, (len[k]! - total) / (onSide.length + 1));
      let cur = gap, broken = false;
      for (const it of onSide) {
        const ow = it.ow ?? 0, n = it.nNum > 0 ? Math.min(Math.ceil(it.nNum), LIMITS.count) : 0;
        for (let c = 0; c < n; c++) {
          const fromT = typeof it.o.t === "number" && c === 0;
          if (fromT) broken = false;                                    // the app's cursor restarts at a place given by t (M3)
          const start = fromT ? Math.max(0, Math.min(len[k]! - ow, (it.o.t as number) * (len[k]! - ow))) : cur;
          if (emit(it)) { const list = out.get(it) ?? []; out.set(it, list); list.push(broken || !inRange(start) || !inRange(start + ow) ? { c, unreadable: true } : { c, a: add(corner[k]!, mul(dir[k]!, start)), b: add(corner[k]!, mul(dir[k]!, start + ow)), ...band(it) }); }
          cur = start + ow + gap;
        }
        if (it.nNum > LIMITS.count) broken = true;                     // after a count above the limit the spread is not followed
      }
    }
    return out;
  };
  const drawn = spread(it => it.drawnSide, () => true);
  const moved = new Map<OpenIn, Copy[]>();
  for (const it of items) if (it.side !== it.drawnSide) moved.set(it, spread(x => (x === it ? it.side : x.drawnSide), x => x === it).get(it) ?? []);

  // PR #29 format (wallId + at): the saved place on that engine's own walls — the stored outline when it counted for
  // that engine, else the rectangle — whatever shape the owner picks now (B6-2)
  const pr29Walls: Pr29Wall[] = pr29Outline ?? ([0, 1, 2, 3].map(k => ({ id: SIDES[k]!, a: corner[k]!, b: corner[(k + 1) % 4]! })) as Wall[]);
  type P29 = { c: number; a: P; b: P; z0: number; z1: number; door: boolean };
  /** The saved place: on the wall with that PR #29 ID; several edges saved with that ID (damaged IDs) → `ambiguous`
   *  with their indices, resolved by the owner (`edge-<k>`); an `at` / sill beyond ±12 000" is not readable (B7-3). */
  const pr29Copy = (it: OpenIn, edge?: number): P29 | "no-such-wall" | "no-width" | "place-unreadable" | "no-height-band" | { ambiguous: number[] } => {
    const w: Wall | undefined = edge !== undefined ? pr29Walls[edge] : pr29Walls.find(x => x.id === it.o.wallId);
    if (!w) {
      const cands = pr29Walls.map((x, k) => (x.saved !== undefined && x.saved === it.o.wallId ? k : -1)).filter(k => k >= 0);
      if (cands.length > 1) return { ambiguous: cands };
      return "no-such-wall";
    }
    if (it.ow === null) return "no-width";
    if (!inRange(it.o.at)) return "place-unreadable";
    if (typeof it.o.sill === "number" && !inRange(it.o.sill)) return "no-height-band";
    const l = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), u = { x: (w.b.x - w.a.x) / l, y: (w.b.y - w.a.y) / l }, oh0 = it.oh ?? 0, door = drawnFromFloor(it.name);
    const z0 = door ? 0 : typeof it.o.sill === "number" ? it.o.sill : H - oh0 - 12, at0 = it.o.at as number;
    return { c: 0, a: add(w.a, mul(u, at0)), b: add(w.a, mul(u, at0 + it.ow)), z0, z1: z0 + oh0, door };
  };
  // ---- each opening: entries for every copy (concrete up to the limit, one disjoint summary above it)
  const openings: Opening[] = [];
  type Live = { it: OpenIn; ids: string[] };
  const live: Live[] = [];
  for (const it of items) {
    if (!it.obj) { book.get({ kind: "opening", occurrence: it.i }, null); book.why({ kind: "opening", occurrence: it.i }, "opening-damaged", "not a readable door / window"); book.setOld({ kind: "opening", occurrence: it.i }, { unavailable: "damaged" }); continue; }
    if (it.countBad) {
      // B6-3: a count that is no finite, safe, plainly written number is damaged — no copies, no range, no guess
      const r: SourceRef = { kind: "opening", occurrence: it.i };
      book.get(r, it.o.id); book.why(r, "count-damaged", `count ${describe(it.o.count)} is not a readable number`); book.setOld(r, { unavailable: "count-damaged" });
      continue;
    }
    const conc = Math.min(it.N, LIMITS.count), copyRef = (c: number): SourceRef => ({ kind: "opening", occurrence: it.i, copy: c });
    const refs: SourceRef[] = it.N === 0 ? [{ kind: "opening", occurrence: it.i }] : Array.from({ length: conc }, (_, c) => copyRef(c));
    let p29 = it.placed ? pr29Copy(it) : null;
    const isPlace = (x: typeof p29): x is P29 => !!x && typeof x === "object" && "a" in x;
    const dc: Copy[] = it.placed ? (isPlace(p29) ? [p29] : []) : drawn.get(it) ?? [];
    for (const r of refs) {
      book.get(r, it.o.id);
      const c = r.copy !== undefined ? dc[r.copy] : undefined;
      const why = it.N === 0 ? "not-drawn" : typeof p29 === "string" ? p29 : p29 && "ambiguous" in p29 ? "ambiguous-wall" : "place-unreadable";
      book.setOld(r, c && !("unreadable" in c) ? { opening: { a: c.a, b: c.b, z0: Number.isFinite(c.z0) ? c.z0 : null, z1: Number.isFinite(c.z1) ? c.z1 : null } } : { unavailable: why });
    }
    let summary: SourceRef | null = null;
    if (it.N > LIMITS.count) {
      summary = copyRef(LIMITS.count);
      const e = book.get(summary, it.o.id); e.range = [LIMITS.count, it.N - 1];
      book.why(summary, "copies-summarized", `copies ${LIMITS.count + 1}–${it.N} of ${it.N} drawn by the app (above the limit of ${LIMITS.count})`);
      book.setOld(summary, { unavailable: "summarized" });
    }
    const everyone = summary ? [...refs, summary] : refs;
    const all = (code: Code, text: string) => everyone.forEach(r => book.why(r, code, text));
    const kept = refs.slice(0, it.countOne ? 1 : refs.length);
    const keptWhy = (code: Code, text: string) => kept.forEach(r => book.why(r, code, text));
    if (it.skip) { all(it.skip, "left out by the owner"); continue; }
    if (it.pending) continue;
    if (it.countDrawn) keptWhy("count-drawn", `count ${String(it.o.count)}: ${it.N} copies as the app draws them`);
    if (it.countOne) refs.slice(1).forEach(r => book.why(r, "copy-dropped", `copy ${r.copy! + 1} of ${it.N} drawn by the app: not migrated (the owner kept one)`));
    if (!it.placed && !(SIDES as readonly string[]).includes(it.side)) {
      if (ans.ask(`opening/${it.i}/place`, `opening ${it.i}`, "opening-place", `saved on wall "${it.side}", which the sketch does not have`, ["skip"])) all("no-such-wall", "on a wall the app does not have; left out by the owner");
      continue;
    }
    if (it.ow === null) { if (ans.ask(`opening/${it.i}/width`, `opening ${it.i}`, "opening-size", "no usable width", ["skip"])) all("no-width", "no usable width"); continue; }
    let copies: Copy[];
    if (it.placed) {
      // already in the PR #29 model (wallId + at): on that engine's own walls (see pr29Copy)
      if (p29 && typeof p29 === "object" && "ambiguous" in p29) {
        // B7-1: the saved wall ID is on several edges — the owner says which one (or leaves it out); never guessed
        const opts = p29.ambiguous.map(k => `edge-${k}`);
        const a = ans.ask(`opening/${it.i}/place`, `opening ${it.i}`, "opening-place", `saved on wall "${String(it.o.wallId)}", which ${opts.length} walls carry`, [...opts, "skip"]);
        if (a === "skip") { all("ambiguous-wall", "on a wall ID several walls carry; left out by the owner"); continue; }
        if (a === null) continue;
        p29 = pr29Copy(it, Number(a.slice(5)));
        keptWhy("wall-chosen", `wall "${String(it.o.wallId)}": edge ${a.slice(5)} chosen by the owner`);
        const chosen = p29;
        if (isPlace(chosen) && refs[0]) book.setOld(refs[0], { opening: { a: chosen.a, b: chosen.b, z0: chosen.z0, z1: chosen.z1 } });
      }
      if (p29 === "no-such-wall") { if (ans.ask(`opening/${it.i}/place`, `opening ${it.i}`, "opening-place", `saved on wall "${String(it.o.wallId)}", which this room does not have`, ["skip"])) all("no-such-wall", "on a wall this room does not have"); continue; }
      if (p29 === "place-unreadable") { if (ans.ask(`opening/${it.i}/place`, `opening ${it.i}`, "opening-place", `saved position ${String(it.o.at)}" is beyond ±${MAX_LENGTH}"`, ["skip"])) all("place-unreadable", "place cannot be read"); continue; }
      if (p29 === "no-height-band") { if (ans.ask(`opening/${it.i}/height`, `opening ${it.i}`, "opening-height", `saved sill ${String(it.o.sill)}" is beyond ±${MAX_LENGTH}"`, ["skip"])) all("no-height-band", "no usable height band"); continue; }
      copies = isPlace(p29) ? [p29] : [];
    } else copies = (it.side === it.drawnSide ? dc : moved.get(it) ?? []).slice(0, kept.length);
    if (copies.length < kept.length || copies.some(c => "unreadable" in c)) {
      if (ans.ask(`opening/${it.i}/place`, `opening ${it.i}`, "opening-place", "its place cannot be read (after a count above the limit on its wall)", ["skip"])) all("place-unreadable", "place cannot be read");
      continue;
    }
    const cs = copies as Exclude<Copy, { unreadable: true }>[];
    const { z0, z1, door } = cs[0]!, sill = it.o.sill;
    if (!finite(z0) || !finite(z1) || !(z1 > z0)) { if (ans.ask(`opening/${it.i}/height`, `opening ${it.i}`, "opening-height", "the stored height / sill give no usable height band", ["skip"])) all("no-height-band", "no usable height band"); continue; }
    const mis = it.oh === null || Math.abs(z1 - z0 - it.oh) > TOL ? "height" : !door && typeof sill === "number" && Math.abs(z0 - sill) > TOL ? "sill" : "";
    if (mis) {
      // contradiction 9 and its kin: the app draws something other than what is stored
      const text = mis === "height" ? `stored height ${it.oh ?? "none"}, drawn ${z1 - z0}"` : `stored sill ${String(sill)}", drawn at ${z0}"`;
      const a = ans.ask(`opening/${it.i}/height`, `opening ${it.i}`, "opening-height", text, ["as-drawn", "skip"]);
      if (a === "skip") { all("opening-skipped", `${text}; left out by the owner`); continue; }
      if (a === null) continue;
      keptWhy(mis === "height" ? "height-as-drawn" : "sill-as-drawn", `${text}: as drawn`);
    } else if (!door && typeof sill !== "number") keptWhy("sill-default", `no sill: ${z0}" (12" under the ceiling, as the 3D view draws it)`);
    const kr = readKind(it.name, sill);
    let kind: OpeningKind;
    if (kr.status === "inferred") { kind = kr.kind; keptWhy("kind-from-name", `kind "${kind}" from the name "${it.name}"`); }
    else {
      const a = ans.ask(`opening/${it.i}/kind`, `opening ${it.i}`, "opening-kind", `name "${it.name}" (${kr.reason}); drawn ${kr.drawnAs === "floor" ? "from the floor" : "as a window"}`, ["door", "window", "passage"]);
      if (a === null) continue;
      kind = a as OpeningKind;
      keptWhy("kind-chosen", `kind "${kind}" chosen by the owner`);
      if (kind !== "window" && z0 > TOL) keptWhy("kind-to-floor", `chosen as ${kind}: stands on the floor (drawn ${z0}" up)`);
    }
    if (it.side !== it.drawnSide) keptWhy("moved-to-A", `put on wall A by the owner (drawn on ${it.drawnSide})`);
    // every copy must lie on exactly one wall of the chosen shape (contradiction 3: not a cut corner or a niche mouth)
    const spots: { wall: Wall; offset: number; c: number }[] = [];
    let off = false;
    for (const cp of cs) { const on = walls.map(w => ({ w, t: placeOnWall([cp.a, cp.b], w) })).filter(x => x.t !== null); if (on.length !== 1) { off = true; break; } spots.push({ wall: on[0]!.w, offset: on[0]!.t!, c: cp.c }); }
    if (off) { if (ans.ask(`opening/${it.i}/place`, `opening ${it.i}`, "opening-place", "where the sketch draws it is not on one wall of this shape (a cut corner, a niche mouth, or off the drawn outline)", ["skip"])) all("not-on-wall", "not on a wall of the chosen shape; left out by the owner"); continue; }
    const swing = it.o.swing === "in" || it.o.swing === "out" ? it.o.swing : undefined, hinge = it.o.hinge === "left" || it.o.hinge === "right" ? it.o.hinge : undefined;
    const ids: string[] = [];
    for (const s of spots) {
      const id = give(s.c === 0 ? it.o.id : undefined, `op${it.i}${s.c ? `.${s.c}` : ""}`);
      const op: Opening = { id, kind, wallId: s.wall.id, offset: s.offset, width: it.ow, height: z1 - z0, sill: kind === "window" ? z0 : 0 };
      if (swing) op.swing = swing;
      if (hinge) op.hinge = hinge;
      if (it.name) op.label = it.name;
      openings.push(op); ids.push(id);
      const r = it.N === 0 ? { kind: "opening" as const, occurrence: it.i } : copyRef(s.c);
      book.target(r, { kind: "opening", id });
      if (s.c === 0 && validId(it.o.id) && id !== it.o.id) book.why(r, "id-renamed", `the saved ID "${it.o.id}" is repeated or taken: a new one was given`);
    }
    live.push({ it, ids });
  }
  // two openings may not overlap (contradiction 4): each one involved is asked; leaving one out may settle it
  let kept = openings;
  const left = new Set<string>();                               // answered "skip" and acted on: those answers stay used
  for (;;) {
    ans.drop(q => q.id.endsWith("/overlap") && !left.has(q.id));
    const draft: RoomGeo = { version: GEO_VERSION, height: H, walls, openings: kept, partitions: [] };
    const badIds = new Set<string>([...overlapping(kept), ...kept.filter(o => openingErrors(o, draft).length).map(o => o.id)]);
    let gone: Live | null = null;
    for (const x of live) {
      if (!x.ids.some(id => badIds.has(id)) || !x.ids.some(id => kept.some(o => o.id === id))) continue;
      const a = ans.ask(`opening/${x.it.i}/overlap`, `opening ${x.it.i}`, "opening-overlap", "overlaps another opening, or is not valid on its wall", ["skip"]);
      if (a === "skip" && !gone) gone = x;
    }
    if (!gone) break;
    const g = gone;
    left.add(`opening/${g.it.i}/overlap`);
    kept = kept.filter(o => !g.ids.includes(o.id));
    for (const e of book.entries()) if (e.ref.kind === "opening" && e.ref.occurrence === g.it.i) { book.why(e.ref, "overlap", "overlapped another opening; left out by the owner"); const be = book.get(e.ref); be.targets = []; }
    g.ids = [];
  }
  for (const x of live) if (x.ids.length) setOwn(idMap, mapKey("opening", x.it.i), x.ids);

  // ---- partitions (order of the checks fixed; a "skip" stops the questions after it)
  const partitions: Partition[] = [];
  const corners = walls.map(w => w.a);
  list(room.walls).forEach((x, i) => {
    const ref: SourceRef = { kind: "partition", occurrence: i }, w = (isObj(x) ? x : {}) as LegacyInnerWall;
    book.get(ref, w.id);
    if (!isObj(x)) { book.why(ref, "partition-damaged", "not a readable partition"); book.setOld(ref, { unavailable: "damaged" }); return; }
    const subRef = (sub: string): SourceRef => ({ kind: "partition", occurrence: i, sub });
    const hasDoor = w.door !== undefined && w.door !== null, hasNiche = w.niche !== undefined && w.niche !== null;
    if (hasDoor) book.get(subRef("door"), w.id);
    if (hasNiche) book.get(subRef("niche"), w.id);
    if (w.glassTop) { book.get(subRef("glassTop"), w.id); book.why(subRef("glassTop"), "attribute-unsupported", "glass above the partition: kept in the old fields (not in the model yet)"); }
    if (w.access) { book.get(subRef("access"), w.id); book.why(subRef("access"), "attribute-unsupported", "access hatch: kept in the old fields (not in the model yet)"); }
    if (isObj(w.niche) && (w.niche as Record<string, unknown>).shelves !== undefined) { book.get(subRef("shelves"), w.id); book.why(subRef("shelves"), "attribute-unsupported", "niche shelves: kept in the old fields (not in the model yet)"); }
    const whole = (code: Code, text: string) => { book.why(ref, code, text); if (hasDoor) book.why(subRef("door"), code, text); if (hasNiche) book.why(subRef("niche"), code, text); };
    const q = (topic: string, reason: string, options: string[]) => ans.ask(`partition/${i}/${topic}`, `partition ${i}`, `partition-${topic}`, reason, options);
    // coordinates: numbers within ±12 000" (the views add strings as text, and nothing larger can be measured: B7-3)
    if (![w.x1, w.y1, w.x2, w.y2].every(inRange)) { whole("partition-damaged", [w.x1, w.y1, w.x2, w.y2].every(finite) ? `coordinates beyond ±${MAX_LENGTH}"` : "no usable coordinates"); book.setOld(ref, { unavailable: "damaged" }); return; }
    const a: P = { x: w.x1 as number, y: w.y1 as number }, b: P = { x: w.x2 as number, y: w.y2 as number }, l = Math.hypot(b.x - a.x, b.y - a.y);
    // thickness / height as both views compute them: `(th || 4.5) * k`, `Math.min(H, h > 0 ? h : H)` — ToNumber (B7-4)
    const thC = coerced(w.th || undefined), hC = coerced(w.h);
    const th2d = thC === undefined ? DEFAULT_THICKNESS : typeof thC === "number" && Number.isFinite(thC) && Math.abs(thC) <= MAX_LENGTH ? thC : null;
    const h3d = hC === "not-a-number" ? null : Math.min(H, typeof hC === "number" && hC > 0 ? hC : H);
    book.setOld(ref, { partition: { a, b, th2d, h3d, drawn3d: l >= 1 } });
    let thickness = DEFAULT_THICKNESS;
    if (thC === undefined) book.why(ref, "thickness-default", `no thickness: ${DEFAULT_THICKNESS}" as both views draw it`);
    else if (typeof thC === "number" && Number.isFinite(thC) && thC > 0 && thC < 48) thickness = thC;
    else { whole("partition-damaged", `thickness ${describe(w.th)} is not usable`); return; }
    if (hC === "not-a-number") { whole("partition-damaged", `height ${describe(w.h)} is not a number`); return; }
    const glass = w.glass === "panel" || w.glass === "door" ? w.glass : w.glass ? "panel" : undefined;
    if (w.glass && w.glass !== "panel" && w.glass !== "door") book.why(ref, "glass-as-panel", `glass "${String(w.glass)}": drawn as a glass panel by both views`);
    let height: number | undefined;
    if (typeof hC === "number" && !(typeof w.h === "string" && w.h.trim() === "")) {
      if (Number.isFinite(hC) && hC > 0 && hC <= H + TOL) height = hC;
      else {
        const ans2 = q("height", `height ${describe(w.h)}: the 3D view draws it ${hC > H ? "at the ceiling" : "full height"}`, ["as-drawn", "skip"]);
        if (ans2 === "skip") { whole("partition-skipped", "left out by the owner"); return; }
        if (ans2 === null) return;
        book.why(ref, "height-capped", `height ${describe(w.h)}: as the 3D view draws it`);
        height = hC > H ? H : undefined;                    // exactly the old 3D height: H for both (B7-4)
      }
    }
    const wh = height ?? H;
    let float: number | undefined;
    const fC = coerced(w.float);                            // the views: `w.float && w.float > 0`, `wh - w.float` (ToNumber)
    if (w.float !== undefined && w.float !== null && w.float !== 0 && w.float !== "") {
      if (fC === "not-a-number") { whole("partition-damaged", `float ${describe(w.float)} is not a number`); return; }
      if (typeof fC === "number" && Number.isFinite(fC) && fC > 0) {
        if (fC > wh + TOL) {
          const ans2 = q("float", `bench slab ${describe(w.float)}" is thicker than the partition (${wh}"): the 3D view draws it from the floor`, ["as-drawn", "skip"]);
          if (ans2 === "skip") { whole("partition-skipped", "left out by the owner"); return; }
          if (ans2 === null) return;
          book.why(ref, "float-capped", `slab ${describe(w.float)}" drawn as ${wh}"`); float = wh;
        } else float = fC;
      } else {
        const ans2 = q("float", `float ${describe(w.float)}: the plan draws a bench, the 3D view a plain partition`, ["without-float", "skip"]);
        if (ans2 === "skip") { whole("partition-skipped", "left out by the owner"); return; }
        if (ans2 === null) return;
        book.why(ref, "float-dropped", `float ${String(w.float)} not kept`);
      }
    }
    if (l < MIN_PARTITION) { if (q("short", `${l}" long: shorter than ${MIN_PARTITION}"`, ["skip"])) whole("too-short", `shorter than ${MIN_PARTITION}"`); return; }
    // the doorway: both views clamp it to the partition; glass hides it in both views; float hides it in 3D only
    let door: PartitionFeature | null = null;
    if (hasDoor) {
      const d = w.door as Record<string, unknown>, dr = subRef("door");
      const ok = isObj(d) && [d.at, d.w, d.h].every(inRange) && (d.w as number) > 0 && (d.h as number) > 0;   // numbers only: the views add them (B7-4)
      if (!ok || glass) {
        const ans2 = q("door", !ok ? "the doorway has no usable sizes" : "glass: neither view draws the doorway", ["without-door", "skip"]);
        if (ans2 === "skip") { whole("partition-skipped", "left out by the owner"); return; }
        if (ans2 === null) return;
        book.why(dr, "door-dropped", !ok ? "damaged doorway: not migrated (kept in the old fields)" : "glass partition: the doorway is not drawn, not migrated");
      } else {
        const at = d.at as number, dw = d.w as number, dh0 = d.h as number;
        const a0 = Math.max(0, Math.min(l, at)), a1 = Math.max(a0, Math.min(l, at + dw)), dh = Math.min(wh, dh0);
        const clamped = Math.abs(a0 - at) > TOL || Math.abs(a1 - a0 - dw) > TOL, capped = Math.abs(dh - dh0) > TOL;
        const options = float !== undefined ? ["keep-door", "without-door", "skip"] : clamped || capped ? (a1 - a0 > TOL ? ["as-drawn", "without-door", "skip"] : ["without-door", "skip"]) : null;
        if (options) {
          const text = [float !== undefined ? "the 3D view hides the doorway of a bench" : "", clamped ? `doorway ${at}…${at + dw}" drawn as ${a0}…${a1}"` : "", capped ? `doorway ${dh0}" high drawn ${dh}"` : ""].filter(Boolean).join("; ");
          const ans2 = q("door", text, options);
          if (ans2 === "skip") { whole("partition-skipped", "left out by the owner"); return; }
          if (ans2 === null) return;
          if (ans2 === "without-door") book.why(dr, "door-dropped", `${text}: not migrated`);
          else {
            if (ans2 === "keep-door") book.why(dr, "door-kept-float", "kept as the plan draws it (the 3D view hides it)");
            if (clamped) book.why(dr, "door-clamped", `drawn as ${a0}…${a1}" (stored ${at}…${at + dw}")`);
            if (capped) book.why(dr, "door-height-capped", `${dh}" high (stored ${dh0}")`);
            door = { offset: a0, width: a1 - a0, height: dh };
          }
        } else door = { offset: at, width: dw, height: dh0 };
      }
    }
    let niche: (PartitionFeature & { sill: number; side: 1 | -1 }) | null = null;
    if (hasNiche) {
      const n = w.niche as Record<string, unknown>, nr = subRef("niche");
      const side = n?.side === -1 ? -1 : n?.side === 1 || n?.side === undefined || n?.side === null ? 1 : 0;
      const ok = isObj(n) && [n.at, n.w, n.h, n.y].every(inRange) && (n.w as number) > 0 && (n.h as number) > 0 && side !== 0;
      const fits = ok && (n.at as number) >= -TOL && (n.at as number) + (n.w as number) <= l + TOL && (n.y as number) >= -TOL && (n.y as number) + (n.h as number) <= wh + TOL;
      if (!ok || !fits) {
        const ans2 = q("niche", !ok ? "the niche has no usable sizes" : "the niche does not fit in the partition", ["without-niche", "skip"]);
        if (ans2 === "skip") { whole("partition-skipped", "left out by the owner"); return; }
        if (ans2 === null) return;
        book.why(nr, "niche-dropped", !ok ? "damaged niche: not migrated (kept in the old fields)" : "does not fit: not migrated");
      } else {
        if (n.side === undefined || n.side === null) book.why(nr, "niche-side-default", "no side: side 1, as both views draw it");
        const nn = { offset: n.at as number, width: n.w as number, height: n.h as number, sill: n.y as number, side: side as 1 | -1 };
        if (glass) {
          const ans2 = q("niche", "glass: the plan draws the niche, the 3D view does not", ["keep-niche", "without-niche", "skip"]);
          if (ans2 === "skip") { whole("partition-skipped", "left out by the owner"); return; }
          if (ans2 === null) return;
          if (ans2 === "without-niche") book.why(nr, "niche-dropped", "glass partition: not migrated");
          else { book.why(nr, "niche-kept-glass", "kept as the plan draws it (the 3D view hides it)"); niche = nn; }
        } else niche = nn;
      }
    }
    // clipping (H2): the stretches of the stored segment inside the room, directed from its stored start; the run with
    // the midpoint, else the longest; a tie is asked; features are kept, trimmed or omitted, never moved
    let A = a, B = b;
    const ts = boundaryCuts(corners, a, b), runs: [number, number][] = [];
    const cuts = [...new Set(ts.map(t => Math.round(t * 1e12) / 1e12))].sort((x, y) => x - y);
    for (let k = 0; k + 1 < cuts.length; k++) {
      const t0 = cuts[k]!, t1 = cuts[k + 1]!;
      if (t1 - t0 < 1e-12 || !inside(corners, add(a, mul({ x: b.x - a.x, y: b.y - a.y }, (t0 + t1) / 2)))) continue;
      const last = runs[runs.length - 1];
      if (last && Math.abs(last[1] - t0) < 1e-12) last[1] = t1; else runs.push([t0, t1]);
    }
    if (!(runs.length === 1 && runs[0]![0] === 0 && runs[0]![1] === 1)) {
      // usable: the clipped segment as built below is at least MIN_PARTITION long — measured exactly as the model's
      // check measures it (no tolerance), so a run offered here is never refused afterwards
      const endOf = (t: number) => add(a, mul({ x: b.x - a.x, y: b.y - a.y }, t));
      const usable = runs.filter(r => Math.hypot(endOf(r[1]).x - endOf(r[0]).x, endOf(r[1]).y - endOf(r[0]).y) >= MIN_PARTITION);
      let pick: [number, number][] = [], options = ["skip"];
      if (usable.length) {
        const mid = usable.find(r => r[0] < 0.5 - 1e-12 && r[1] > 0.5 + 1e-12);
        if (mid) { pick = [mid]; options = ["fit", "skip"]; }
        else { const best = Math.max(...usable.map(r => r[1] - r[0])); pick = usable.filter(r => Math.abs(r[1] - r[0] - best) < 1e-12); options = pick.length === 1 ? ["fit", "skip"] : [...pick.map((_, k) => `run-${k}`), "skip"]; }
      }
      const ans2 = q("fit", usable.length ? `partly outside the room: ${usable.length} stretch(es) inside` : "outside the room", options);
      if (ans2 === "skip") { whole("partition-skipped", "left out by the owner"); return; }
      if (ans2 === null) return;
      const run = ans2 === "fit" ? pick[0]! : pick[Number(ans2.slice(4))]!;
      const dv = { x: b.x - a.x, y: b.y - a.y };
      A = add(a, mul(dv, run[0])); B = add(a, mul(dv, run[1]));
      book.why(ref, "clipped", `clipped to ${(run[1] - run[0]) * l}" inside the room`);
      const shift = run[0] * l, nl = (run[1] - run[0]) * l;
      const fit = <F extends PartitionFeature>(f: F | null, s: string): F | null => {
        if (!f) return f;
        const o = f.offset - shift, lo = Math.max(0, o), hi = Math.min(nl, o + f.width);
        if (hi - lo <= 1e-9) { book.why(subRef(s), "feature-omitted", "outside the clipped partition: not migrated"); return null; }
        if (Math.abs(lo - o) > TOL || Math.abs(hi - lo - f.width) > TOL) book.why(subRef(s), "feature-trimmed", `trimmed to ${hi - lo}"`);
        return { ...f, offset: lo, width: hi - lo };
      };
      door = fit(door, "door"); niche = fit(niche, "niche");
    }
    const part: Partition = { id: "", a: A, b: B, thickness };
    if (height !== undefined) part.height = height;
    if (door) part.door = door;
    if (niche) part.niche = niche;
    if (glass) part.glass = glass;
    if (float !== undefined) part.float = float;
    if (str(w.label)) part.label = str(w.label);
    const errs = partitionErrors(part, { version: GEO_VERSION, height: H, walls, openings: [], partitions: [] });
    if (errs.length) { if (q("invalid", `not valid (${errs.join(", ")})`, ["skip"])) whole("partition-invalid", `not valid (${errs[0]})`); return; }
    const id = give(w.id, `pt${i}`);
    part.id = id;
    partitions.push(part);
    setOwn(idMap, mapKey("partition", i), [id]);
    book.target(ref, { kind: "partition", id });
    if (door) book.target(subRef("door"), { kind: "partition", id });
    if (niche) book.target(subRef("niche"), { kind: "partition", id });
    if (validId(w.id) && id !== w.id) book.why(ref, "id-renamed", `the saved ID "${w.id}" is repeated or taken: a new one was given`);
  });

  // ---- not in the model yet
  list(room.fixtures).forEach((f, k) => {
    book.get({ kind: "fixture", occurrence: k }, isObj(f) ? (f as { id?: unknown }).id : undefined);
    book.why({ kind: "fixture", occurrence: k }, "unsupported", "fixture kept in the old fields (not in the model yet, L-3)");
  });
  if (room.ceiling !== undefined && room.ceiling !== null) {
    if (isObj(room.ceiling)) {
      book.why({ kind: "ceiling", occurrence: 0 }, "unsupported", "tray ceiling kept in the old fields (not in the model yet, L-2)");
      list((room.ceiling as { tiers?: unknown }).tiers).forEach((_, k) => book.why({ kind: "ceiling", occurrence: 0, sub: `tier-${k}` }, "unsupported", `ceiling tier ${k + 1} kept in the old fields`));
    } else if (room.ceiling) book.why({ kind: "collection", occurrence: 0, sub: "ceiling" }, "damaged-collection", "the ceiling is not readable");
  }

  if (ans.asked.length) return { status: "questions", questions: ans.asked, used: ans.used };
  const geo: RoomGeo = { version: GEO_VERSION, height: H, walls, openings: kept, partitions };
  const errs = validate(geo);
  if (errs.length) return { status: "incomplete", reasons: errs.map(e => `invalid:${e}`) };
  for (const pr of provenance) if (pr.spans.some(s => s.ref.kind === "part")) {
    const ids = [...new Set(pr.spans.filter(s => s.ref.kind === "part").map(s => s.ref.occurrence))];
    for (const occ of ids) { const k = mapKey("part", occ), cur = getOwn(idMap, k) ?? []; if (!cur.includes(pr.wallId)) setOwn(idMap, k, [...cur, pr.wallId]); }
  }
  const sources = book.entries();
  const complete = sources.every(e => e.disposition === "migrated" || e.disposition === "adjusted");
  return { status: "built", geo, shape: book.shape, sources, provenance, idMap, old: book.old, used: ans.used, complete };
}
