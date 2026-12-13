// QuoteMaister Geometry Engine v2 — the operations (Stage A). Pure: no storage, no network, no randomness.
//
// apply(geo, op, { confirm }):
//   1. the room must be valid (check.ts) and the operation's values usable — otherwise refused, nothing changes;
//   2. the operation is computed on copies; everything it moves along is reconciled: an opening whose exact segment
//      is still on its wall keeps its place; anything else (a wall that follows a lock, an opening that must move,
//      be narrowed, lowered, re-bound to another wall or removed with its wall, a partition clipped or removed, a
//      wall split or merged in a new drawing) becomes a listed change that needs the owner's confirmation;
//   3. the result must be valid, and diff(before, after) may contain nothing that is not listed — otherwise the
//      operation is refused as "unexpected-change" (the one generic guard);
//   4. with changes to confirm, the result is a preview with a token; confirming with that token applies exactly
//      the preview. The token is bound to the room as it was and the operation, so if the room changed in between,
//      the old confirmation is refused ("stale-confirmation").
// Nothing changed → the same room object comes back (no Undo step). A refusal returns the input untouched.
import type { Lock, Opening, P, Partition, RoomGeo, Wall } from "./types";
import { OPENING_KINDS } from "./types";
import { box, corners, lockHolds, loopErrors, moveCorner, setLength } from "./walls";
import { matchWalls, type WallFate } from "./match";
import { nearestOnWall, openingErrors, overlapping, placeOnWall, segOf, underCeiling } from "./openings";
import { fitPartition, partitionErrors } from "./partitions";
import { diff, partitionHeight, validate } from "./check";
import { validLength } from "../geometry/units";

export type Op =
  | { type: "setWallLength"; wallId: string; length: number; anchor?: "a" | "b" }
  | { type: "moveCorner"; wallId: string; to: P }                 // the corner at the start of that wall
  | { type: "setBox"; length?: number; width?: number }          // rectangles only; the left and top walls stay
  | { type: "replaceOutline"; points: P[]; locks?: (Lock | null)[] }
  | { type: "setHeight"; height: number }
  | { type: "addOpening"; opening: Opening }
  | { type: "updateOpening"; id: string; patch: Partial<Omit<Opening, "id">> }
  | { type: "removeOpening"; id: string }
  | { type: "addPartition"; partition: Partition }
  | { type: "updatePartition"; id: string; patch: Partial<Omit<Partition, "id">> }
  | { type: "removePartition"; id: string };

export type Change = { id: string; type: "wall" | "opening" | "partition" | "room"; action: string; confirm: boolean; before?: unknown; after?: unknown };
export type Result =
  | { ok: true; geo: RoomGeo; changes: Change[] }
  | { ok: false; reason: "needs-confirm"; preview: RoomGeo; changes: Change[]; token: string }
  | { ok: false; reason: "invalid"; error: string };

const bad = (error: string): Result => ({ ok: false, reason: "invalid", error });
const finiteP = (p: unknown): p is P => !!p && Number.isFinite((p as P).x) && Number.isFinite((p as P).y);

/** A stable text of any value (object keys sorted), for the confirmation token. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}
/** FNV-1a, twice with different seeds: a deterministic token, not a security measure. */
function token(geo: RoomGeo, what: unknown): string {
  const s = stable(geo) + "|" + stable(what);
  let h1 = 0x811c9dc5, h2 = 0x9747b28c;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 0x01000193); h2 = Math.imul(h2 ^ c, 0x01000193) ^ (h2 >>> 13); }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

/** Openings and partitions after the walls (and maybe the height) changed: kept where they are when possible,
 *  otherwise a listed proposal. Returns the new lists and the proposals, or an error when the result cannot work. */
function reconcile(before: RoomGeo, walls: Wall[], height: number, fates?: Map<string, WallFate>): { openings: Opening[]; partitions: Partition[]; changes: Change[] } | { error: string } {
  const changes: Change[] = [];
  const draft: RoomGeo = { ...before, walls, height };
  const openings: Opening[] = [];
  for (const o of before.openings) {
    const oldWall = before.walls.find(w => w.id === o.wallId)!, seg = segOf(o, oldWall);
    let next: Opening | null = o, action = "";
    const same = walls.find(w => w.id === o.wallId);
    if (same) {
      const off = placeOnWall(seg, same);
      if (off !== null) next = off === o.offset ? o : { ...o, offset: off };          // exactly where it was
      else { const p = nearestOnWall(seg, o.width, same); next = { ...o, ...p }; action = p.width < o.width ? "narrowed" : "moved"; }
    } else {
      // its wall is gone from the new drawing: re-bound only to a new wall that holds its exact segment
      const cands = (fates?.get(o.wallId)?.newIds ?? []).map(id => walls.find(w => w.id === id)!).filter(Boolean);
      const holds = cands.map(w => ({ w, off: placeOnWall(seg, w) })).filter(x => x.off !== null);
      if (holds.length === 1) { next = { ...o, wallId: holds[0]!.w.id, offset: holds[0]!.off! }; action = "rebound"; }
      else { next = null; action = "removed-with-wall"; }
    }
    if (next) {
      const low = underCeiling(next, height);
      if (low) { if (!action) action = low.height < next.height ? "shortened" : "lowered"; next = low; }
    }
    if (action) changes.push({ id: o.id, type: "opening", action, confirm: true, before: o, after: next ?? undefined });
    if (next) openings.push(next);
  }
  const clash = [...overlapping(openings)].filter(id => changes.some(c => c.id === id));
  if (clash.length) return { error: `openings-overlap:${clash.sort().join(",")}` };
  const partitions: Partition[] = [];
  for (const p of before.partitions) {
    const f = fitPartition(p, draft);
    if (f === p) {
      // a full-height partition (no stored height) follows the ceiling: that is a physical change, shown for confirmation
      const h0 = partitionHeight(p, before.height), h1 = partitionHeight(p, height);
      if (Math.abs(h0 - h1) > 1e-9) changes.push({ id: p.id, type: "partition", action: h1 < h0 ? "lowered" : "raised", confirm: true, before: h0, after: h1 });
      partitions.push(p); continue;
    }
    const action = !f ? "removed" : f.a === p.a && f.b === p.b ? "lowered" : "clipped";
    changes.push({ id: p.id, type: "partition", action, confirm: true, before: p, after: f ?? undefined });
    if (f) partitions.push(f);
  }
  return { openings, partitions, changes };
}

/** The walls that changed between two loops (same IDs), as changes: asked ones need no confirmation. */
function wallChanges(before: Wall[], after: Wall[], asked: Set<string>, action: string): Change[] {
  const out: Change[] = [];
  for (const w of after) {
    const o = before.find(x => x.id === w.id);
    if (o && o.a.x === w.a.x && o.a.y === w.a.y && o.b.x === w.b.x && o.b.y === w.b.y) continue;
    const ask = asked.has(w.id);
    out.push({ id: w.id, type: "wall", action: ask ? action : "follows", confirm: !ask, before: o, after: w });
  }
  return out;
}

type Plan = { geo: RoomGeo; changes: Change[] } | { error: string };

function plan(g: RoomGeo, op: Op): Plan {
  switch (op?.type) {
    case "setWallLength": case "moveCorner": {
      const i = g.walls.findIndex(w => w.id === op.wallId);
      if (i < 0) return { error: "no-such-wall" };
      let walls: Wall[], asked: Set<string>;
      if (op.type === "setWallLength") {
        if (!validLength(op.length)) return { error: "not-a-length" };
        if (op.anchor !== undefined && op.anchor !== "a" && op.anchor !== "b") return { error: "unknown-anchor" };
        walls = setLength(g.walls, i, op.length, op.anchor ?? "a"); asked = new Set([op.wallId]);
      } else {
        if (!finiteP(op.to)) return { error: "not-a-number" };
        walls = moveCorner(g.walls, i, op.to); asked = new Set([op.wallId, g.walls[(i - 1 + g.walls.length) % g.walls.length]!.id]);
      }
      return withWalls(g, walls, wallChanges(g.walls, walls, asked, "edited"));
    }
    case "setBox": {
      const b = box(g.walls);
      if (g.walls.length !== 4 || !g.walls.every(w => w.lock && lockHolds(w))) return { error: "not-a-rectangle" };
      if (op.length === undefined && op.width === undefined) return { error: "nothing-to-change" };
      if ((op.length !== undefined && !validLength(op.length)) || (op.width !== undefined && !validLength(op.width))) return { error: "not-a-length" };
      const pts = corners(g.walls).map(p => ({ x: op.length !== undefined && p.x === b.x1 ? b.x0 + op.length : p.x, y: op.width !== undefined && p.y === b.y1 ? b.y0 + op.width : p.y }));
      const walls = g.walls.map((w, k) => ({ ...w, a: pts[k]!, b: pts[(k + 1) % 4]! }));
      return withWalls(g, walls, wallChanges(g.walls, walls, new Set(g.walls.map(w => w.id)), "edited"));
    }
    case "replaceOutline": {
      if (!Array.isArray(op.points) || op.points.length < 3 || !op.points.every(finiteP)) return { error: "not-a-number" };
      const taken = new Set([...g.walls, ...g.openings, ...g.partitions].map(x => x.id));
      const { walls, fates } = matchWalls(g.walls, op.points, op.locks, taken);
      const errs = loopErrors(walls); if (errs.length) return { error: errs[0]! };
      const changes: Change[] = [];
      for (const [id, f] of fates) {
        if (f.kind === "same") {
          const was = g.walls.find(w => w.id === id), now = walls.find(w => w.id === id);
          if ((was?.lock ?? null) !== (now?.lock ?? null)) changes.push({ id, type: "wall", action: "lock", confirm: false, before: was?.lock ?? null, after: now?.lock ?? null });
          continue;
        }
        // reversed / resized keep the ID (the drawing asked for it); a split, merge, ambiguity or removal of a wall
        // is shown to the owner — the engine does not decide which new wall "is" the old one
        changes.push({ id, type: "wall", action: f.kind, confirm: f.kind !== "reversed" && f.kind !== "resized", before: g.walls.find(w => w.id === id), after: f.newIds });
      }
      for (const w of walls) if (!g.walls.some(o => o.id === w.id)) changes.push({ id: w.id, type: "wall", action: "added", confirm: false, after: w });
      return withWalls(g, walls, changes, fates);
    }
    case "setHeight": {
      if (!validLength(op.height)) return { error: "not-a-length" };
      if (op.height === g.height) return { geo: g, changes: [] };
      const rec = reconcile(g, g.walls, op.height);
      if ("error" in rec) return rec;
      return { geo: { ...g, height: op.height, openings: rec.openings, partitions: rec.partitions }, changes: [{ id: "room", type: "room", action: "height", confirm: false, before: g.height, after: op.height }, ...rec.changes] };
    }
    case "addOpening": case "updateOpening": {
      const o: Opening = op.type === "addOpening" ? { ...op.opening } : { ...(g.openings.find(x => x.id === op.id) as Opening), ...op.patch, id: op.id };
      if (op.type === "updateOpening" && !g.openings.some(x => x.id === op.id)) return { error: "no-such-element" };
      if (op.type === "addOpening") {
        if (!o || typeof o.id !== "string" || !o.id) return { error: "missing-id" };
        if ([...g.walls, ...g.openings, ...g.partitions].some(x => x.id === o.id) || o.id === "room") return { error: "duplicate-id" };
        if (!(OPENING_KINDS as readonly string[]).includes(o.kind)) return { error: "unknown-kind" };
      }
      const openings = op.type === "addOpening" ? [...g.openings, o] : g.openings.map(x => (x.id === o.id ? o : x));
      const next = { ...g, openings };
      const e = openingErrors(o, next); if (e.length) return { error: e[0]! };
      if (overlapping(openings).has(o.id)) return { error: "openings-overlap" };
      return { geo: next, changes: [{ id: o.id, type: "opening", action: op.type === "addOpening" ? "added" : "edited", confirm: false, after: o }] };
    }
    case "removeOpening": case "removePartition": {
      const list = op.type === "removeOpening" ? g.openings : g.partitions, el = (list as { id: string }[]).find(x => x.id === op.id);
      if (!el) return { error: "no-such-element" };
      const geo = op.type === "removeOpening" ? { ...g, openings: g.openings.filter(x => x.id !== op.id) } : { ...g, partitions: g.partitions.filter(x => x.id !== op.id) };
      return { geo, changes: [{ id: op.id, type: op.type === "removeOpening" ? "opening" : "partition", action: "removed", confirm: true, before: el }] };
    }
    case "addPartition": case "updatePartition": {
      const p: Partition = op.type === "addPartition" ? { ...op.partition } : { ...(g.partitions.find(x => x.id === op.id) as Partition), ...op.patch, id: op.id };
      if (op.type === "updatePartition" && !g.partitions.some(x => x.id === op.id)) return { error: "no-such-element" };
      if (op.type === "addPartition") {
        if (!p || typeof p.id !== "string" || !p.id) return { error: "missing-id" };
        if ([...g.walls, ...g.openings, ...g.partitions].some(x => x.id === p.id) || p.id === "room") return { error: "duplicate-id" };
      }
      const next = { ...g, partitions: op.type === "addPartition" ? [...g.partitions, p] : g.partitions.map(x => (x.id === p.id ? p : x)) };
      const e = partitionErrors(p, next); if (e.length) return { error: e[0]! };
      return { geo: next, changes: [{ id: p.id, type: "partition", action: op.type === "addPartition" ? "added" : "edited", confirm: false, after: p }] };
    }
    default:
      return { error: "unknown-operation" };
  }
}

function withWalls(g: RoomGeo, walls: Wall[], wallCh: Change[], fates?: Map<string, WallFate>): Plan {
  const errs = loopErrors(walls); if (errs.length) return { error: errs[0]! };
  const rec = reconcile(g, walls, g.height, fates);
  if ("error" in rec) return rec;
  return { geo: { ...g, walls, openings: rec.openings, partitions: rec.partitions }, changes: [...wallCh, ...rec.changes] };
}

export function apply(geo: RoomGeo, op: Op, opts: { confirm?: string } = {}): Result {
  const inErr = validate(geo);
  if (inErr.length) return bad(`invalid-room:${inErr[0]}`);
  // a confirmation is only ever valid for this very room and this very operation
  if (opts.confirm !== undefined && opts.confirm !== token(geo, op)) return bad("stale-confirmation");
  let p: Plan;
  try { p = plan(geo, op); } catch { return bad("unknown-operation"); }
  if ("error" in p) return bad(p.error);
  const outErr = validate(p.geo);
  if (outErr.length) return bad(outErr[0]!);
  // the one guard: every physical difference must be a listed change
  const listed = new Set(p.changes.map(c => c.id));
  const d = diff(geo, p.geo);
  const unlisted = d.filter(x => !listed.has(x.id));
  if (unlisted.length) return bad(`unexpected-change:${unlisted.map(x => x.id).join(",")}`);
  if (!d.length) return { ok: true, geo, changes: [] };
  const changes = p.changes;
  if (changes.some(c => c.confirm)) {
    const t = token(geo, op);
    if (opts.confirm === t) return { ok: true, geo: p.geo, changes };
    return { ok: false, reason: "needs-confirm", preview: p.geo, changes, token: t };
  }
  return { ok: true, geo: p.geo, changes };
}

/** Several operations as one: all are applied, or none. Their changes are confirmed together with one token. */
export function applyAll(geo: RoomGeo, ops: Op[], opts: { confirm?: string } = {}): Result {
  if (opts.confirm !== undefined && opts.confirm !== token(geo, ops)) return bad("stale-confirmation");
  let cur = geo; const all: Change[] = [];
  for (const op of ops) {
    const r = apply(cur, op);
    if (r.ok) { cur = r.geo; all.push(...r.changes); continue; }
    if (r.reason === "invalid") return r;
    const ok = apply(cur, op, { confirm: r.token });
    if (!ok.ok) return ok;
    cur = ok.geo; all.push(...ok.changes);
  }
  if (!diff(geo, cur).length) return { ok: true, geo, changes: [] };   // steps that cancel out are no change (no Undo step)
  if (all.some(c => c.confirm)) {
    const t = token(geo, ops);                          // bound to the room and the whole list
    if (opts.confirm === t) return { ok: true, geo: cur, changes: all };
    return { ok: false, reason: "needs-confirm", preview: cur, changes: all, token: t };
  }
  return { ok: true, geo: cur, changes: all };
}
