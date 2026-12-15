// Stage A, step 1 (owner, 12 December 2026): before the new engine exists, prove that the independent oracle
// (tests/unit/geo/oracle.mjs) sees the three critical audit findings in the PR #29 engine (lib/geometry, 712a870).
// Each case asserts that the old engine reports the operation as fine and lists nothing for the opening, and that
// the oracle finds the opening moved. If a later change to the oracle made it blind to these cases, this test fails.
import assert from "node:assert/strict";
import { apply } from "../../lib/geometry/ops.ts";
import { legacyFootprint, unlisted, moved } from "./geo/oracle.mjs";

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const room = (o = {}) => ({ id: "r", name: "", length: "120", width: "96", height: "96", openings: [], photos: [], notes: "", ...o });
const listedIds = res => (res.ok ? res.changes : res.changes ?? []).flatMap(c => [c.id, ...(Array.isArray(c.after) ? c.after.map(x => x.id) : [])]);

// C-1: the same rectangle re-entered from another corner (and reversed) — the door changes wall
for (const pts of [[[120, 0], [120, 96], [0, 96], [0, 0]], [[0, 0], [0, 96], [120, 96], [120, 0]]]) {
  const r = room({ outline: { pts: [[0, 0], [120, 0], [120, 96], [0, 96]], ids: ["w0", "w1", "w2", "w3"] }, openings: [{ id: "d", name: "Door", w: "32", h: "80", count: 1, wallId: "w0", at: 10, wall: "A", t: 10 / 88 }] });
  const res = apply(r, { type: "setOutline", pts });
  ok(res.ok && res.changes.length === 0, "C-1: the old engine accepts the re-entered outline and lists nothing");
  ok(unlisted(legacyFootprint(r), legacyFootprint(res.room), listedIds(res)).includes("d"), "C-1: the oracle sees the door moved without being listed");
}
// C-2: a height change pins only old windows; the old door on the same wall is spread again and moves
{ const r = room({ openings: [{ id: "door", name: "Door", w: "32", h: "70", count: 1, wall: "A" }, { id: "win", name: "Window", w: "32", h: "12", count: 1, wall: "A", sill: 80 }] });
  const res = apply(r, { type: "setSize", dim: "height", value: 120 });
  ok(res.ok && !listedIds(res).includes("door"), "C-2: the old engine accepts the height change and does not list the door");
  ok(unlisted(legacyFootprint(r), legacyFootprint(res.room), listedIds(res)).includes("door"), "C-2: the oracle sees the door moved"); }
// C-3: openings are anchored to their wall's start — a longer room moves the door on wall C; a slanted-wall edit moves
// the door on the wall whose start corner moved
{ const r = room({ openings: [{ id: "a", name: "Door", w: "32", h: "80", count: 1, wallId: "A", at: 20 }, { id: "c", name: "Door", w: "32", h: "80", count: 1, wallId: "C", at: 20 }] });
  const res = apply(r, { type: "setSize", dim: "length", value: 150 });
  const u = unlisted(legacyFootprint(r), legacyFootprint(res.room), listedIds(res));
  ok(res.ok && u.includes("c") && !u.includes("a"), "C-3: the oracle sees the door on wall C moved (and the one on A not)"); }
{ const r = room({ outline: { pts: [[0, 0], [120, 0], [120, 60], [84, 96], [0, 96]], ids: ["n", "e", "diag", "s", "w"] }, openings: [{ id: "dw", name: "Door", w: "30", h: "80", count: 1, wallId: "w", at: 10 }] });
  const res = apply(r, { type: "setWall", wall: "diag", value: 40 }, { confirm: true });
  ok(res.ok && unlisted(legacyFootprint(r), legacyFootprint(res.room), listedIds(res)).includes("dw"), "C-3: the oracle sees the door on the left wall moved after the slanted wall was changed"); }
// and the oracle is not trigger-happy: an operation that moves nothing shows nothing
{ const r = room({ openings: [{ id: "a", name: "Door", w: "32", h: "80", count: 1, wallId: "A", at: 20 }] });
  const res = apply(r, { type: "setSize", dim: "height", value: 100 });
  ok(res.ok && moved(legacyFootprint(r), legacyFootprint(res.room)).length === 0, "no false alarm when nothing moves"); }

console.log(`geo oracle vs old engine: C-1, C-2, C-3 detected; ${n} checks passed`);
