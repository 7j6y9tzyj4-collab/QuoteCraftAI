// QuoteMaister Geometry Engine v2 — Stage C: validated measurements (owner, 13 December 2026; plan: issue #36; spec:
// docs/QM2-GEO-MEASURE.md). C1: the room loop; C2: walls and openings; C3a: partition geometry. The single source of room measurements for
// future drawings, 3D, LiDAR imports, the material calculator and AI Estimate; existing screens and estimate formulas
// do not read it yet. Pure: no UI, storage, network or AI. Inches inside; no rounding (display.ts rounds for showing).
// Measuring never changes the geometry it reads.
import { loopArea, loopPerimeter, wallLengthOf } from "./area";
import { gate, type Dep, type MeasureInput } from "./gate";
import { quantity, worst, type MeasureReason, type Quantity, type Status } from "./quantity";
import { KINDS, wallNumbers } from "./walls";
import { areaOf, correction, nominal, rectOf, unionArea, type Rect } from "./openings";
import { GEO_TOL, clipConvex, junction, partitionGeometry, polyArea, type End, type JunctionKind, type PartitionGeometry } from "./partitions";
import { resolveJunctions, type Cap, type Resolution, type Resolved } from "./junctions";
import { partitionFaces, type Neighbour } from "./faces";
import { coverOf, faceStretches, stretchSide, volumeOf, wallCover, type Solid } from "./room";
import { inSlab, surfaceNumbers, type Stacked, type SurfaceNumbers, type Unmeasured } from "./surfaces";
import { crashed, validate, type RuntimeChecks } from "./runtime";
import type { OpeningKind, RoomGeo } from "../types";
import type { SourceRef } from "../migrate/sources";

type Corrections = { nominal: Quantity; inWall: Quantity; union: Quantity; protrusion: Quantity; overlap: Quantity };
type ByKind = Record<OpeningKind, { nominal: Quantity; union: Quantity }>;
export type WallMeasurement = {
  id: string; length: Quantity;
  gross: Quantity;                       // length × room height
  openings: Corrections;                 // union = the area deducted; protrusion / overlap within Stage A's tolerance
  byKind: ByKind;                        // the kinds' unions may add up to more than the wall's union: see crossKind
  crossKind: Quantity;
  netOfOpenings: Quantity;               // gross − openings.union; NOT the exposed area (partition contacts: C3)
  openingIds: string[];                  // the openings on this wall, by offset
  contacts: WallContacts;                // C3a: where partitions meet this wall
};
/** C3a: the partitions' contacts on one room wall — their union (never counted twice), the overlap between them, and
 *  whether a contact meets an opening (C3c decides what that means for the exposed area). */
export type WallContacts = { partitionIds: string[]; nominal: Quantity; union: Quantity; overlap: Quantity; overlapsOpening: boolean };
export type ContactMeasurement = { wallId: string; end: "a" | "b"; along: [number, number]; up: [number, number]; area: Quantity };
export type PartitionMeasurement = {
  id: string; glass: boolean;
  bottom: Quantity; top: Quantity;                  // vertical extent: a bench slab (float) starts above the floor
  touchesFloor: boolean; touchesCeiling: { value: boolean | null; status: Status; reasons: MeasureReason[] };
  ends: End[];                                      // free / on a wall (with the angle) / at a corner; gap to the nearest wall
  footprint: { corners: { x: number; y: number }[] | null; area: Quantity };   // the actual (mitred) polygon
  penetration: number;                              // sq in of the footprint outside the room (diagnostic)
  depth: number;                                    // inches it leaves the room by (> 1e-6" → partition-outside)
  contacts: ContactMeasurement[];
  junctions: { with: string; kind: JunctionKind; overlapArea: number; gap: number; verticalGap: number; resolution: Resolution }[];
  status: Status; reasons: MeasureReason[];         // the worst of the above and of its junctions
  // ---- C3a.1: junction resolution (the stored geometry is never changed)
  effective: { corners: { x: number; y: number }[] | null; pieces: { x: number; y: number }[][] | null; area: Quantity; volume: Quantity };   // trimmed (T, L) / split (X)
  hidden: { strips: HiddenStrip[]; status: Status; reasons: MeasureReason[] };                     // strips of its faces
  caps: { a: Cap; b: Cap };                         // what each end meets: free / wall / corner / butt / trimmed
  // ---- C3b.1: the two vertical faces (glass faces flagged: never finish surfaces)
  faces: FaceMeasurement[];
  niche: { opening: Quantity; inner: Quantity } | null;   // inner surfaces unavailable: the model has no niche depth
  // ---- C3b.2: ends, top, bottom, reveals; glass edges apart; the partition's totals
  surfaces: PartitionSurfaces;
  volume: Quantity;                                 // C3c: pieces × interval − doorway box; unknown with a niche (no depth)
};
export type SurfaceTotal = {
  total: Quantity;                                  // unavailable while a required part is unknown (Q4)
  known: Quantity;                                  // the measurable parts only — explicitly incomplete: provisional at best
  unknown: { part: string; reasons: MeasureReason[] }[];   // never for purchasing or a final estimate as a total
};
export type PartitionSurfaces = {
  ends: Record<"a" | "b", { kind: Cap["kind"]; internal: boolean; edge: number | null; gross: Quantity; hidden: Quantity; doorCut: Quantity; exposed: Quantity }>;
  top: { exists: boolean | null; gross: Quantity; doorCut: Quantity; contact: Quantity; exposed: Quantity; by: string[] };
  bottom: { exists: boolean | null; gross: Quantity; doorCut: Quantity; contact: Quantity; exposed: Quantity; by: string[] };
  jambs: Quantity; head: Quantity;
  cuts: Quantity;                                   // X cut ends: internal, 0 — unavailable if the through partition is not measured
  glassEdges: Quantity;                             // a glass partition's ends, top and bottom (never finish)
  finish: SurfaceTotal;                             // faces net + ends + top + bottom + jambs + head (glass: 0)
  glass: SurfaceTotal;                              // glass faces net + glass edges
  numbers: SurfaceNumbers | null;                   // the raw numbers and the boundary identity (null: no measured pieces)
};
export type FaceMeasurement = {
  face: 1 | -1; glass: boolean;
  gross: Quantity;                                  // the face's actual edges (from the measured pieces) × height
  items: { kind: "doorway" | "niche" | "strip"; by: string | null; nominal: number; inFace: number }[];
  union: Quantity;                                  // doorway ∪ niche opening ∪ hidden strips, within the face
  overlap: Quantity;                                // Σ in-face − union: subtracted once, shown
  net: Quantity;                                    // gross − union
};
export type HiddenStrip = { face: 1 | -1; along: [number, number]; up: [number, number]; by: string; area: Quantity };
export type OpeningMeasurement = { id: string; kind: OpeningKind; wallId: string; width: number; height: number; sill: number; area: Quantity };
export type RoomMeasurement = {
  status: Status;                                   // the worst status of every quantity (consumers read each one's own)
  reasons: MeasureReason[];
  height: Quantity; perimeter: Quantity; walls: WallMeasurement[];
  grossFloor: Quantity; grossCeiling: Quantity; grossVolume: Quantity;
  openings: OpeningMeasurement[];
  totals: { wallsGross: Quantity; openings: Corrections; byKind: ByKind; crossKind: Quantity; wallsNetOfOpenings: Quantity };
  partitions: PartitionMeasurement[];               // C3a: geometry only; surfaces C3b, room totals C3c
  partitionsMissing: { status: Status; reasons: MeasureReason[] };   // old partitions not in the model
  // C3a.2: the outer notch of each mitred L corner — once per pair, already inside both partitions' effective
  // footprints; information only, never to be added to an area, volume, material or floor quantity again
  cornerFills: { a: string; b: string; area: Quantity }[];
  // C3b.1: the faces only (caps, tops, bottoms, reveals and niche insides come in C3b.2) — never the full total
  partitionFaces: { scope: "faces"; finish: { gross: Quantity; union: Quantity; net: Quantity }; glass: { gross: Quantity; union: Quantity; net: Quantity } };
  // C3b.2: every finish surface of every partition (glass apart); total unavailable while any required part is unknown
  partitionSurfaces: { finish: SurfaceTotal; glass: SurfaceTotal };
  // C3c: what the partitions leave of the room — floor, ceiling and walls exposed, occupied and net air volume
  exposed: {
    floor: CoverMeasurement; ceiling: CoverMeasurement;
    walls: { id: string; gross: Quantity; openings: Quantity; contacts: Quantity; covered: Quantity; exposed: Quantity }[];
    wallsTotal: Quantity;                             // Σ walls' exposed (reveals of wall openings not included: no wall thickness)
  };
  volume: {
    gross: Quantity;                                  // = grossVolume (C1)
    occupied: { finish: VolumeTotal; glass: VolumeTotal };
    netAir: { total: Quantity; atMost: Quantity | null };   // atMost: an upper bound while some occupied volume is unknown — never the volume
  };
  checks: RuntimeChecks;                              // G2: the runtime checks of this measurement (passed, failed, rounded, scope)
};
export type CoverMeasurement = { gross: Quantity; covered: Quantity; coveredFinish: Quantity; coveredGlass: Quantity; exposed: Quantity; by: string[] };
export type VolumeTotal = { total: Quantity; known: Quantity; unknown: { part: string; reasons: MeasureReason[] }[] };

const NEAR_GAP = 1;                        // inches: separated partitions closer than this are listed with their gap
const NEG_TOL = 1e-6;                      // sq in: a net area below 0 by no more than this is float rounding → 0
const corr = (q: (k: keyof Omit<Corrections, never>) => Quantity): Corrections => ({ nominal: q("nominal"), inWall: q("inWall"), union: q("union"), protrusion: q("protrusion"), overlap: q("overlap") });

/** The room's measurements. G2: every result passes the runtime checks (lib/geo/measure/runtime.ts) and the room
 *  boundary catches any exception — `measureRoom` never throws; a failure is a reasoned `unavailable`, never a wrong
 *  number. */
export function measureRoom(input: MeasureInput): RoomMeasurement {
  try { return validate(measureUnchecked(input)); }
  catch (e) { return crashed(noneMeasurement({ status: "unavailable", reasons: [] }), e); }
}
function noneMeasurement(base: Dep): Omit<RoomMeasurement, "checks"> {
  const none = (unit: Quantity["unit"] = "sqin") => quantity(0, unit, [base]);
  const kinds = () => Object.fromEntries(KINDS.map(k => [k, { nominal: none(), union: none() }])) as ByKind;
  return {
    status: "unavailable", reasons: base.reasons, height: none("in"), perimeter: none("in"), walls: [], grossFloor: none(), grossCeiling: none(), grossVolume: none("cuin"),
    openings: [], totals: { wallsGross: none(), openings: corr(() => none()), byKind: kinds(), crossKind: none(), wallsNetOfOpenings: none() }, partitions: [], partitionsMissing: { status: "unavailable", reasons: base.reasons }, cornerFills: [], partitionFaces: { scope: "faces", finish: { gross: none(), union: none(), net: none() }, glass: { gross: none(), union: none(), net: none() } },
    partitionSurfaces: { finish: { total: none(), known: none(), unknown: [] }, glass: { total: none(), known: none(), unknown: [] } },
    exposed: { floor: noneCover(none), ceiling: noneCover(none), walls: [], wallsTotal: none() },
    volume: { gross: none("cuin"), occupied: { finish: { total: none("cuin"), known: none("cuin"), unknown: [] }, glass: { total: none("cuin"), known: none("cuin"), unknown: [] } }, netAir: { total: none("cuin"), atMost: null } },
  };
}
function measureUnchecked(input: MeasureInput): Omit<RoomMeasurement, "checks"> {
  const g = gate(input);
  if (!g.geo) {
    const none = (unit: Quantity["unit"] = "sqin") => quantity(0, unit, [g.base]);
    const kinds = () => Object.fromEntries(KINDS.map(k => [k, { nominal: none(), union: none() }])) as ByKind;
    return {
      status: "unavailable", reasons: g.base.reasons, height: none("in"), perimeter: none("in"), walls: [], grossFloor: none(), grossCeiling: none(), grossVolume: none("cuin"),
      openings: [], totals: { wallsGross: none(), openings: corr(() => none()), byKind: kinds(), crossKind: none(), wallsNetOfOpenings: none() }, partitions: [], partitionsMissing: { status: "unavailable", reasons: g.base.reasons }, cornerFills: [], partitionFaces: { scope: "faces", finish: { gross: none(), union: none(), net: none() }, glass: { gross: none(), union: none(), net: none() } },
      partitionSurfaces: { finish: { total: none(), known: none(), unknown: [] }, glass: { total: none(), known: none(), unknown: [] } },
      exposed: { floor: noneCover(none), ceiling: noneCover(none), walls: [], wallsTotal: none() },
      volume: { gross: none("cuin"), occupied: { finish: { total: none("cuin"), known: none("cuin"), unknown: [] }, glass: { total: none("cuin"), known: none("cuin"), unknown: [] } }, netAir: { total: none("cuin"), atMost: null } },
    };
  }
  const geo = g.geo;
  const spans = new Map(g.provenance.map(p => [p.wallId, p.spans.map(s => s.ref)]));
  const loopSources = uniq(geo.walls.flatMap(w => spans.get(w.id) ?? []));
  const heightSources: SourceRef[] = g.provenance.length ? [{ kind: "height", occurrence: 0 }] : [];
  // ---- C1: the loop
  const floor = loopArea(geo);
  const height = quantity(geo.height, "in", [g.base, g.height], heightSources);
  const perimeter = quantity(loopPerimeter(geo), "in", [g.base, g.shape], loopSources);
  const grossFloor = quantity(floor, "sqin", [g.base, g.shape], loopSources);
  const grossCeiling = quantity(floor, "sqin", [g.base, g.shape, g.ceiling], loopSources);
  const grossVolume = quantity(floor * geo.height, "cuin", [g.base, g.shape, g.height, g.ceiling], uniq([...loopSources, ...heightSources]));
  // ---- C2: openings and walls
  const oc = g.openings, sillDep: Dep = { status: "provisional", reasons: [{ code: "sill-from-default-height", text: "a sill computed from the default room height: where the opening sits on the wall rests on an assumption" }] };
  const openingDep = (id: string): Dep => oc.partial.get(id) ?? { status: "exact", reasons: [] };
  const openings: OpeningMeasurement[] = geo.openings.map(o => ({ id: o.id, kind: o.kind, wallId: o.wallId, width: o.width, height: o.height, sill: o.sill, area: quantity(nominal(o), "sqin", [g.base, openingDep(o.id)], oc.sources.get(o.id) ?? []) }));
  const grossDeps = [g.base, g.shape, g.height, g.wallHeight];
  // ---- C3a: partitions
  const pc = g.partitions, pgs = geo.partitions.map(p => partitionGeometry(geo, p));
  const joints: PartitionMeasurement["junctions"][] = pgs.map(() => []);
  for (let i = 0; i < pgs.length; i++) for (let j = i + 1; j < pgs.length; j++) {
    const k = junction(pgs[i]!, pgs[j]!);
    // every pair that meets, overlaps or comes within NEAR_GAP of meeting is listed (gaps reported, never hidden)
    if (!k || (k.kind === "separated" && k.gap > NEAR_GAP)) continue;
    { const none = undefined as unknown as Resolution; joints[i]!.push({ with: k.b, kind: k.kind, overlapArea: k.overlapArea, gap: k.gap, verticalGap: k.verticalGap, resolution: none }); joints[j]!.push({ with: k.a, kind: k.kind, overlapArea: k.overlapArea, gap: k.gap, verticalGap: k.verticalGap, resolution: none }); }
  }
  // ---- C3a.1: which junctions are resolved, the trimmed footprints and the hidden strips
  const idx = new Map(geo.partitions.map((p, i) => [p.id, i]));
  const pairs = joints.flatMap((js, i) => js.map(j => ({ i, j: idx.get(j.with)!, kind: j.kind as string })).filter(x => x.i < x.j));
  // what a junction may not rest on (C3a.2): a full-height top from an assumed room height / tray ceiling, a slab bottom
  // measured down from it, a thickness taken from the default
  const hUnsure = g.height.status !== "exact" || g.ceiling.status === "unavailable";
  const topU = geo.partitions.map(p => p.height === undefined && hUnsure);   // a stored height is a confirmed value
  const rj = resolveJunctions(geo.partitions, pgs, pairs, geo.walls.map(w => w.a), {
    topUncertain: topU, bottomUncertain: geo.partitions.map((p, i) => p.float !== undefined && topU[i]!), thicknessUncertain: geo.partitions.map(p => pc.thicknessDefault.has(p.id)),
  });
  const cornerFills: RoomMeasurement["cornerFills"] = [];
  for (const [key, r] of rj.pairs) {
    if (r.cornerFill === null || !r.ok) continue;
    const [i, j] = key.split("|").map(Number) as [number, number], a = geo.partitions[i]!, b = geo.partitions[j]!;
    const deps: Dep[] = [g.base, pc.per.get(a.id) ?? { status: "exact", reasons: [] }, pc.per.get(b.id) ?? { status: "exact", reasons: [] }];
    cornerFills.push({ a: a.id, b: b.id, area: quantity(r.cornerFill, "sqin", deps, uniq([...(pc.sources.get(a.id) ?? []), ...(pc.sources.get(b.id) ?? [])])) });
  }
  for (const [i, js] of joints.entries()) for (const j of js) { const k = idx.get(j.with)!; j.resolution = rj.pairs.get(i < k ? `${i}|${k}` : `${k}|${i}`)!; }
  // a partition whose own geometry failed still stands there: its drawn rectangle (square ends) is what may touch a face
  const drawnRect = (q: RoomGeo["partitions"][number]) => { const dx = q.b.x - q.a.x, dy = q.b.y - q.a.y, l = Math.hypot(dx, dy), t = q.thickness; if (!(l > GEO_TOL) || !(t > 0) || !Number.isFinite(t)) return null; const nx = (-dy / l) * (t / 2), ny = (dx / l) * (t / 2); return [{ x: q.a.x + nx, y: q.a.y + ny }, { x: q.b.x + nx, y: q.b.y + ny }, { x: q.b.x - nx, y: q.b.y - ny }, { x: q.a.x - nx, y: q.a.y - ny }]; };
  const neighbours = (i: number): Neighbour[] => geo.partitions.flatMap((q, k): Neighbour[] => {
    if (k === i) return [];
    const pr = rj.pairs.get(i < k ? `${i}|${k}` : `${k}|${i}`), resolved = !!pr && pr.ok && ["t", "butt", "l", "x", "edge"].includes(pr.kind);
    if (pgs[k]!.corners) return [{ id: q.id, polygons: rj.per[k]!.pieces ?? [pgs[k]!.corners!], z0: pgs[k]!.z0, z1: pgs[k]!.z1, measured: true, resolved }];
    const r = drawnRect(q), H0 = geo.height, hq = q.height ?? H0;
    return r ? [{ id: q.id, polygons: [r], z0: 0, z1: Math.max(hq, H0), measured: false, resolved: false }] : [];
  });
  // C3b.2 Q1: a T (snapped or butt) whose height comparison or strip rests on an assumed room height — one side's top
  // (or slab bottom) is assumed, the other's stored — makes every surface depending on it unavailable
  const botU = geo.partitions.map((p, i) => p.float !== undefined && topU[i]!);
  const tUnsure: { main: string; butting: string; kind: "t" | "butt" }[] = [];
  for (const [key, r] of rj.pairs) {
    if (!r.ok || (r.kind !== "t" && r.kind !== "butt") || !r.main || !r.butting) continue;
    const [i, j] = key.split("|").map(Number) as [number, number];
    if (topU[i] !== topU[j] || botU[i] !== botU[j]) tUnsure.push({ main: r.main, butting: r.butting, kind: r.kind });
  }
  // C3b.2: partitions in horizontal contact — resting on a partition's top, or carrying its bottom
  const stackedOf = (k: number): Stacked | null => {
    const q = geo.partitions[k]!, pcs = rj.per[k]!.pieces;
    if (!pcs) return null;
    const dx = q.b.x - q.a.x, dy = q.b.y - q.a.y, l = Math.hypot(dx, dy);
    return { id: q.id, pieces: pcs, door: q.door ? { a: q.a, u: { x: dx / l, y: dy / l }, s0: q.door.offset, s1: q.door.offset + q.door.width, reachesTop: q.door.height >= pgs[k]!.z1 - GEO_TOL } : null };
  };
  const stacks = (i: number) => {
    const above: Stacked[] = [], below: Stacked[] = [], blind: string[] = [];
    for (const j of joints[i]!) {
      if (j.kind !== "horizontal-contact") continue;
      const k = idx.get(j.with)!, st = stackedOf(k);
      if (!st) { blind.push(j.with); continue; }
      if (Math.abs(pgs[k]!.z0 - pgs[i]!.z1) <= GEO_TOL) above.push(st); else below.push(st);
    }
    // a partition whose own geometry failed is not listed among the junctions: its drawn rectangle resting on (or
    // carrying) this partition's measured pieces still makes that surface unknown
    for (const [k, q] of geo.partitions.entries()) {
      if (k === i || pgs[k]!.corners || !rj.per[i]!.pieces) continue;
      const r = drawnRect(q), hq = q.height ?? geo.height, z0q = q.float !== undefined ? hq - q.float : 0;
      if (!r || !(Math.abs(z0q - pgs[i]!.z1) <= GEO_TOL || Math.abs(hq - pgs[i]!.z0) <= GEO_TOL)) continue;
      if (rj.per[i]!.pieces!.some(pc => { const sh = clipConvex(pc, r); return sh.length >= 3 && polyArea(sh) > GEO_TOL; })) blind.push(q.id);
    }
    return { above, below, blind };
  };
  // C3b.2: partitions with no measured outline (their junctions or geometry failed): what they may touch is unknown
  const unmeasured = (i: number): Unmeasured[] => geo.partitions.flatMap((q, k) => {
    if (k === i || rj.per[k]!.pieces) return [];
    const poly = pgs[k]!.corners ?? drawnRect(q), hq = q.height ?? geo.height;
    return poly ? [{ id: q.id, poly, z0: pgs[k]!.corners ? pgs[k]!.z0 : 0, z1: pgs[k]!.corners ? pgs[k]!.z1 : Math.max(hq, geo.height) }] : [];
  });
  // partitions whose bottom is measured down from an assumed room height, lying over this partition's footprint
  const assumedOver = (i: number): string[] => !rj.per[i]!.pieces ? [] : geo.partitions.flatMap((q, k) => {
    if (k === i || !botU[k] || !pgs[k]!.corners) return [];
    const polys = rj.per[k]!.pieces ?? [pgs[k]!.corners!];
    return rj.per[i]!.pieces!.some(pc => polys.some(po => { const sh = clipConvex(pc, po); return sh.length >= 3 && polyArea(sh) > GEO_TOL; })) ? [q.id] : [];
  });
  const partitions = geo.partitions.map((p, i) => partitionMeasurement(g, p, pgs[i]!, joints[i]!, pc.per.get(p.id), pc.sources.get(p.id) ?? [], rj.per[i]!, geo.walls, neighbours(i), tUnsure, stacks(i), unmeasured(i), assumedOver(i), id => {
    const k = idx.get(id)!; return { p: geo.partitions[k]!, pg: pgs[k]!, own: pc.per.get(id), measured: !!rj.per[k]!.pieces };
  }));
  const wallDeps: Dep[][] = [];
  const raw = geo.walls.map(w => wallNumbers(geo, w));
  const walls: WallMeasurement[] = geo.walls.map((w, i) => {
    const x = raw[i]!, src = uniq(spans.get(w.id) ?? []);
    const opSrc = uniq([...src, ...x.openings.flatMap(o => oc.sources.get(o.id) ?? [])]);
    const opDeps = [g.base, oc.missing, ...x.openings.map(o => openingDep(o.id)), ...(g.height.status !== "exact" && x.openings.some(o => oc.sillDefault.has(o.id)) ? [sillDep] : [])];
    wallDeps.push(opDeps);
    const gross = quantity(x.gross, "sqin", grossDeps, src);
    const op = (v: number) => quantity(v, "sqin", opDeps, opSrc);
    const net = netQuantity(x.net, [...grossDeps, ...opDeps], opSrc);
    return {
      id: w.id, length: quantity(wallLengthOf(w), "in", [g.base, g.shape], src), gross,
      openings: corr(k => op(x[k])),
      byKind: Object.fromEntries(KINDS.map(k => [k, { nominal: op(x.byKind[k].nominal), union: op(x.byKind[k].union) }])) as ByKind,
      crossKind: op(x.crossKind), netOfOpenings: net, openingIds: x.openingIds,
      contacts: wallContacts(g, w.id, x.openings.map(rectOf), pgs, partitions),
    };
  });
  // ---- totals: sums of the exact per-wall values; statuses from their parts and the openings not placed
  const allOp = [g.base, oc.missing, ...wallDeps.flat()], allSrc = uniq(walls.flatMap(w => w.openings.union.sources));
  const wallsGross = quantity(raw.reduce((s, x) => s + x.gross, 0), "sqin", grossDeps, loopSources);
  const totals: RoomMeasurement["totals"] = {
    wallsGross,
    openings: corr(k => quantity(raw.reduce((s, x) => s + x[k], 0), "sqin", allOp, allSrc)),
    byKind: Object.fromEntries(KINDS.map(k => [k, { nominal: quantity(raw.reduce((s, x) => s + x.byKind[k].nominal, 0), "sqin", allOp, allSrc), union: quantity(raw.reduce((s, x) => s + x.byKind[k].union, 0), "sqin", allOp, allSrc) }])) as ByKind,
    crossKind: quantity(raw.reduce((s, x) => s + x.crossKind, 0), "sqin", allOp, allSrc),
    wallsNetOfOpenings: netQuantity(raw.reduce((s, x) => s + x.net, 0), [...grossDeps, ...allOp], uniq([...loopSources, ...allSrc])),
  };
  const sumFaces = (glass: boolean, k: "gross" | "union" | "net") => { const fs = partitions.flatMap(p2 => p2.faces.filter(f => f.glass === glass)); return quantity(fs.reduce((t, f) => t + (f[k].value ?? 0), 0), "sqin", [g.base, pc.missing, ...fs.map(f => ({ status: f[k].status, reasons: f[k].reasons }))], uniq(fs.flatMap(f => f[k].sources))); };
  const partitionFaces: RoomMeasurement["partitionFaces"] = { scope: "faces", finish: { gross: sumFaces(false, "gross"), union: sumFaces(false, "union"), net: sumFaces(false, "net") }, glass: { gross: sumFaces(true, "gross"), union: sumFaces(true, "union"), net: sumFaces(true, "net") } };
  const roomTotal = (k: "finish" | "glass"): SurfaceTotal => {
    const ts = partitions.map(p2 => p2.surfaces[k]), unknown = partitions.flatMap(p2 => p2.surfaces[k].unknown.map(x => ({ part: `${p2.id}: ${x.part}`, reasons: x.reasons })));
    const src = uniq(ts.flatMap(t => t.known.sources)), deps: Dep[] = [g.base, pc.missing, ...ts.map(t => ({ status: t.total.status, reasons: t.total.reasons }))];
    const known = quantity(ts.reduce((t, x) => t + (x.known.value ?? 0), 0), "sqin", [g.base, pc.missing, ...ts.map(t => ({ status: t.known.status, reasons: t.known.reasons }))], src);
    return { total: quantity(ts.reduce((t, x) => t + (x.total.value ?? 0), 0), "sqin", deps, src), known, unknown };
  };
  const partitionSurfaces: RoomMeasurement["partitionSurfaces"] = { finish: roomTotal("finish"), glass: roomTotal("glass") };
  // ---- C3c: floor, ceiling and walls exposed; occupied and net air volume (approved results only, one union each)
  const c3c = (() => {
    const solids: Solid[] = partitions.flatMap((pm, i) => (rj.per[i]!.pieces ? [{ id: pm.id, glass: pm.glass, p: geo.partitions[i]!, pieces: rj.per[i]!.pieces!, z0: pgs[i]!.z0, z1: pgs[i]!.z1 }] : []));
    const byId = new Map(partitions.map(pm => [pm.id, pm]));
    const H = geo.height;
    const dep = (q: { status: Status; reasons: MeasureReason[] }): Dep => ({ status: q.status, reasons: q.reasons });
    const trimU = (id: string): Dep[] => (tUnsure.some(t => t.kind === "t" && t.butting === id) ? [unavailable("junction-t-uncertain", `the footprint of ${id} is trimmed at a T whose comparison rests on an assumed room height`)] : []);
    // partitions with no measured outline (failed junctions or geometry): their drawn reach
    const lost = geo.partitions.flatMap((q, k) => {
      if (rj.per[k]!.pieces) return [];
      const hq = q.height ?? H, z0 = pgs[k]!.corners ? pgs[k]!.z0 : q.float !== undefined ? hq - q.float : 0, z1 = pgs[k]!.corners ? pgs[k]!.z1 : hq;
      return [{ id: q.id, z0, z1, poly: pgs[k]!.corners ?? drawnRect(q) }];
    });
    const lostDep = (ids: string[], what: string): Dep[] => ids.map(id => unavailable("junction-partner-unresolved", `${id}, with no measured outline, may cover the ${what}`));
    const nicheTo = (s: Solid, z: number) => !!s.p.niche && (Math.abs(s.p.niche.sill - z) <= GEO_TOL || Math.abs(s.p.niche.sill + s.p.niche.height - z) <= GEO_TOL);
    const cover = (side: "floor" | "ceiling"): CoverMeasurement => {
      const n = coverOf(solids, side, H), on = solids.filter(s => n.by.includes(s.id));
      const gross = side === "floor" ? grossFloor : grossCeiling;
      const deps: Dep[] = [dep(gross), pc.missing,
        ...on.map(s => dep(byId.get(s.id)!.effective.area)), ...on.flatMap(s => trimU(s.id)),
        ...(side === "ceiling" ? on.map(s => dep(byId.get(s.id)!.touchesCeiling)) : []),
        // a stored height compared with an assumed room height (C3a touchesCeiling), or a slab whose bottom is measured
        // from it: whether it meets the ceiling / floor rests on the assumption
        ...(side === "ceiling" ? partitions.filter(pm => !n.by.includes(pm.id) && pm.touchesCeiling.status !== "exact").map(pm => dep(pm.touchesCeiling)) : []),
        ...(side === "floor" ? geo.partitions.filter((_, k) => botU[k]).map(() => g.height) : []),
        ...lostDep(lost.filter(l => (side === "floor" ? l.z0 <= GEO_TOL : l.z1 >= H - GEO_TOL)).map(l => l.id), side),
        ...on.filter(s => nicheTo(s, side === "floor" ? 0 : H)).map(s => unavailable("niche-depth-unknown", `the niche of ${s.id} reaches the ${side}: the ${side} inside it is not known (no depth)`)),
      ];
      const src = gross.sources, cq = (v: number) => quantity(v, "sqin", deps, src);
      const raw = (gross.value ?? 0) - n.covered;
      return { gross, covered: cq(n.covered), coveredFinish: cq(n.finish), coveredGlass: cq(n.glass), exposed: netQuantity(raw, deps, src, `the partitions cover more than the ${side}`), by: n.by };
    };
    const wallsE = geo.walls.map((w, i) => {
      const x = raw[i]!, wm = walls[i]!, L = wallLengthOf(w);
      const ends = partitions.flatMap(pm => pm.contacts.filter(c => c.wallId === w.id).map(c => ({ x0: c.along[0], x1: c.along[1], y0: c.up[0], y1: c.up[1] })));
      const st = solids.flatMap(s => faceStretches(s, w.a, w.b).map(r => ({ s, r })));
      const stDeps: Dep[] = st.flatMap(({ s }) => {
        const pm = byId.get(s.id)!, side = stretchSide(s, w.a, w.b), f = pm.faces.find(ff => ff.face === side)!;
        // Q3: the wall behind a face along it — exact only with a reliable contact and height (the face's own gross)
        return [dep(f.gross), ...(s.p.niche && s.p.niche.side === side ? [unavailable("niche-depth-unknown", `the niche of ${s.id} faces wall ${w.id}: the wall inside it is not known (no depth)`)] : [])];
      });
      const lostOn = lost.filter(l => l.poly && l.poly.some((q, k) => { const r = l.poly![(k + 1) % l.poly!.length]!; return Math.abs((w.b.x - w.a.x) * (q.y - w.a.y) - (w.b.y - w.a.y) * (q.x - w.a.x)) / L <= GEO_TOL && Math.abs((w.b.x - w.a.x) * (r.y - w.a.y) - (w.b.y - w.a.y) * (r.x - w.a.x)) / L <= GEO_TOL && Math.hypot(r.x - q.x, r.y - q.y) > GEO_TOL; })).map(l => l.id);
      const n = wallCover(L, H, x.openings.map(rectOf), ends, st.map(({ r }) => r));
      const deps: Dep[] = [dep(wm.gross), ...wallDeps[i]!, dep(wm.contacts.union), ...stDeps, ...lostDep(lostOn, `wall ${w.id}`)];
      const src = uniq([...wm.gross.sources, ...wm.openings.union.sources]), cq = (v: number) => quantity(v, "sqin", deps, src);
      return { id: w.id, gross: wm.gross, openings: wm.openings.union, contacts: cq(n.contacts), covered: cq(n.union), exposed: netQuantity(x.gross - n.union, deps, src, `the openings and contacts exceed wall ${w.id}`) };
    });
    const wallsTotal = quantity(wallsE.reduce((t, w) => t + (w.exposed.value ?? 0), 0), "sqin", wallsE.map(w => dep(w.exposed)), uniq(wallsE.flatMap(w => w.exposed.sources)));
    const occ = (glass: boolean): VolumeTotal => {
      const ps = partitions.filter(pm => pm.glass === glass), unknown = ps.filter(pm => pm.volume.status === "unavailable").map(pm => ({ part: pm.id, reasons: pm.volume.reasons }));
      const kn = ps.filter(pm => pm.volume.status !== "unavailable"), sum = kn.reduce((t, pm) => t + pm.volume.value!, 0), src = uniq(ps.flatMap(pm => pm.volume.sources));
      const incomplete: Dep[] = unknown.length ? [{ status: "provisional", reasons: [{ code: "known-incomplete", text: `known part only — missing: ${unknown.map(u2 => u2.part).join(", ")}; never the volume` }] }] : [];
      return { total: quantity(sum, "cuin", [g.base, pc.missing, ...ps.map(pm => dep(pm.volume))], src), known: quantity(sum, "cuin", [g.base, pc.missing, ...kn.map(pm => dep(pm.volume)), ...incomplete], src), unknown };
    };
    const occupied = { finish: occ(false), glass: occ(true) };
    const occSum = (occupied.finish.total.value ?? 0) + (occupied.glass.total.value ?? 0), vsrc = uniq([...grossVolume.sources, ...occupied.finish.total.sources, ...occupied.glass.total.sources]);
    const netDeps: Dep[] = [dep(grossVolume), dep(occupied.finish.total), dep(occupied.glass.total)];
    const netRaw = (grossVolume.value ?? 0) - occSum;
    const total = netRaw < -NEG_TOL ? quantity(0, "cuin", [...netDeps, unavailable("out-of-range", "the partitions occupy more than the room")], vsrc) : quantity(netRaw, "cuin", netDeps, vsrc);
    const someUnknown = occupied.finish.total.status === "unavailable" || occupied.glass.total.status === "unavailable";
    const atMost = someUnknown && grossVolume.status !== "unavailable"
      ? quantity((grossVolume.value ?? 0) - (occupied.finish.known.value ?? 0) - (occupied.glass.known.value ?? 0), "cuin", [dep(grossVolume), { status: "provisional", reasons: [{ code: "upper-bound", text: "an upper bound: the room volume less only the occupied volume that is known — never the net air volume" }] }], vsrc)
      : null;
    return { exposed: { floor: cover("floor"), ceiling: cover("ceiling"), walls: wallsE, wallsTotal }, volume: { gross: grossVolume, occupied, netAir: { total, atMost } } };
  })();
  const all = [height, perimeter, grossFloor, grossCeiling, grossVolume, ...walls.flatMap(w => [w.length, w.gross, w.openings.union, w.netOfOpenings, w.contacts.union]), ...openings.map(o => o.area), totals.wallsGross, totals.openings.union, totals.wallsNetOfOpenings];
  const extra = [...partitions.map(p => ({ status: p.status, reasons: p.reasons })), pc.missing];
  return {
    status: worst(...all.map(q => q.status), ...extra.map(d => d.status)), reasons: uniqReasons([...all.flatMap(q => q.reasons), ...extra.flatMap(d => d.reasons)]),
    height, perimeter, walls, grossFloor, grossCeiling, grossVolume, openings, totals, partitions, partitionsMissing: { status: pc.missing.status, reasons: pc.missing.reasons }, cornerFills, partitionFaces, partitionSurfaces, exposed: c3c.exposed, volume: c3c.volume,
  };
}
const noneCover = (none: () => Quantity): CoverMeasurement => ({ gross: none(), covered: none(), coveredFinish: none(), coveredGlass: none(), exposed: none(), by: [] });

const PROBLEM_CODE = { "end-corner": "partition-end-corner", mitre: "partition-mitre", outside: "partition-outside", float: "partition-float", height: "partition-height", door: "partition-door" } as const;
const EXACT_DEP: Dep = { status: "exact", reasons: [] };
const unavailable = (code: MeasureReason["code"], text: string): Dep => ({ status: "unavailable", reasons: [{ code, text }] });

function partitionMeasurement(g: ReturnType<typeof gate>, p: RoomGeo["partitions"][number], pg: PartitionGeometry, joints: PartitionMeasurement["junctions"], own: Dep | undefined, sources: SourceRef[], rj: Resolved["per"][number], walls: RoomGeo["walls"], nbs: Neighbour[], tUnsure: { main: string; butting: string; kind: "t" | "butt" }[], stack: { above: Stacked[]; below: Stacked[]; blind: string[] }, unmeas: Unmeasured[], assumedOver: string[], other: (id: string) => { p: RoomGeo["partitions"][number]; pg: PartitionGeometry; own: Dep | undefined; measured: boolean }): PartitionMeasurement {
  const ownDep = own ?? { status: "exact", reasons: [] };
  const problems: Dep[] = pg.problems.map(x => unavailable(PROBLEM_CODE[x.code], x.text));
  const fullHeight = p.height === undefined || p.height >= g.geo!.height - GEO_TOL;
  // the top of a full-height partition is the room height: an assumed height, or a tray ceiling, carries over
  const topDeps: Dep[] = [g.base, ownDep, ...problems, ...(fullHeight ? [g.height, g.wallHeight] : [])];
  const geomDeps: Dep[] = [g.base, ownDep, ...problems];
  const top = quantity(pg.problems.length ? 0 : pg.z1, "in", topDeps, sources);
  const bottom = quantity(pg.problems.length ? 0 : pg.z0, "in", p.float !== undefined ? topDeps : geomDeps, sources);
  const area = quantity(pg.area ?? 0, "sqin", geomDeps, sources);
  const contacts: ContactMeasurement[] = pg.contacts.map(c => ({ wallId: c.wallId, end: c.end, along: c.along, up: c.up, area: quantity(c.area, "sqin", [...topDeps, g.shape], sources) }));
  let tc: PartitionMeasurement["touchesCeiling"];
  if (pg.problems.length) tc = { value: null, status: "unavailable", reasons: problems.flatMap(d => d.reasons) };
  else if (g.ceiling.status === "unavailable") tc = { value: null, status: "unavailable", reasons: g.ceiling.reasons };
  else { const d = [g.base, ownDep, g.height]; const st = worst(...d.map(x => x.status)); tc = { value: pg.touchesCeiling, status: st, reasons: st === "exact" ? [] : uniqReasons(d.flatMap(x => x.reasons)) }; }
  // C3a.1: an unresolved junction (L / X / multiple / a T condition not met) makes the partition unavailable
  const jointDep: Dep[] = rj.problems.map(x => unavailable(x.code, x.text));
  const parts = [top, bottom, area, ...contacts.map(c => c.area), { status: tc.status, reasons: tc.reasons }, ...jointDep];
  const status = worst(...parts.map(q => q.status));
  // the measured (effective) footprint: trimmed at its mains, so it also rests on their own coverage
  const mainDeps: Dep[] = rj.trimmedBy.map(id => other(id).own ?? { status: "exact", reasons: [] });
  const effDeps = [...geomDeps, ...jointDep, ...mainDeps];
  const effArea = quantity(rj.pieces && !pg.problems.length ? rj.pieces.reduce((t, pc) => t + polyArea(pc), 0) : 0, "sqin", effDeps, sources);
  const volDeps = [...effDeps, ...topDeps, ...(p.float !== undefined ? topDeps : [])];
  const effVolume = quantity(effArea.value !== null ? effArea.value * (pg.z1 - pg.z0) : 0, "cuin", volDeps, sources);
  // hidden strips on this partition's faces (from the partitions butting into it)
  // a strip's vertical bounds come from whichever partition sets them: its top / bottom statuses carry over
  // (a full-height top, or a slab bottom measured down from it, rests on the room height — Codex C3a.1-2)
  const H = g.geo!.height, isFull = (q: RoomGeo["partitions"][number]) => q.height === undefined || q.height >= H - GEO_TOL;
  const topOf = (q: RoomGeo["partitions"][number]): Dep[] => (isFull(q) ? [g.height, g.wallHeight] : []);
  const bottomOf = (q: RoomGeo["partitions"][number]): Dep[] => (q.float !== undefined ? topOf(q) : []);
  const strips: HiddenStrip[] = pg.problems.length ? [] : rj.strips.map(st => {
    const b = other(st.by), near = (x: number, y: number) => Math.abs(x - y) <= GEO_TOL;
    const deps: Dep[] = [g.base, ownDep, b.own ?? { status: "exact", reasons: [] },
      ...(near(st.up[0], pg.z0) ? bottomOf(p) : []), ...(near(st.up[0], b.pg.z0) ? bottomOf(b.p) : []),
      ...(near(st.up[1], pg.z1) ? topOf(p) : []), ...(near(st.up[1], b.pg.z1) ? topOf(b.p) : [])];
    return { ...st, area: quantity((st.along[1] - st.along[0]) * (st.up[1] - st.up[0]), "sqin", deps, sources) };
  });
  const hidDeps: Dep[] = [g.base, ownDep, ...problems, ...jointDep, ...rj.hiddenUnknown.map(x => unavailable(x.code, x.text)), ...strips.map(s2 => ({ status: s2.area.status, reasons: s2.area.reasons }))];
  const hidStatus = worst(...hidDeps.map(d => d.status));
  // ---- C3b.1: faces from the measured pieces; doorway, niche opening and strips as one union per face
  const faceDeps: Dep[] = [...effDeps, ...(fullHeight ? [g.height, g.wallHeight] : []), ...(p.float !== undefined ? topDeps : [])];
  const others: Dep[] = rj.hiddenUnknown.filter(x => x.code !== "junction-contact-face").map(x => unavailable(x.code, x.text));   // side not known → both faces
  // safety net: a side-by-side contact C3a found (junction-contact-face) that no face of this partition locates keeps
  // both faces' subtraction unavailable — a contact is never dropped because its face could not be told
  const faceContacts = joints.filter(j => j.resolution.kind === "face").map(j => j.with);
  // Q1: an uncertain T — the butting side of a snapped T loses every surface whose size follows the trim; the main
  // loses the face carrying the strip; a butt's branch loses only its end
  const tAsButt = tUnsure.filter(t => t.butting === p.id), tAsMain = tUnsure.filter(t => t.main === p.id);
  // a surface hidden by a partner whose own junctions were not resolved: the partner's outline there is not known
  const partnerGone = (ids: (string | null)[]): Dep[] => [...new Set(ids)].filter((id): id is string => !!id && !other(id).measured).map(id => unavailable("junction-partner-unresolved", `${id}, which hides part of ${p.id}, has no measured outline (another of its junctions is unresolved)`));
  const tDep = (t: { main: string; butting: string }) => unavailable("junction-t-uncertain", `whether ${t.butting} is measured to ${t.main}'s face, and where, rests on an assumed room height`);
  const trimUnsure: Dep[] = tAsButt.filter(t => t.kind === "t").map(tDep);
  const fn = effArea.value !== null && rj.pieces ? partitionFaces(p, rj.pieces, pg.z0, pg.z1, rj.strips.filter(st => strips.some(s2 => s2.by === st.by && s2.face === st.face)), walls, nbs) : null;
  const faces: FaceMeasurement[] = ([1, -1] as const).map(face => {
    const f = fn?.find(x => x.face === face) ?? null;
    const stripDeps: Dep[] = strips.filter(st => st.face === face).map(st => ({ status: st.area.status, reasons: st.area.reasons }));
    const lost = fn ? faceContacts.filter(id => !fn.some(x => x.touching.includes(id))) : [];
    const lostDeps = lost.map(id => unavailable("junction-contact-face", `${p.id} touches ${id} along its length, on a face that could not be told: both faces kept unavailable`));
    const stripUnsure: Dep[] = [...tAsMain.filter(t => strips.some(st => st.face === face && st.by === t.butting)).map(tDep), ...partnerGone(strips.filter(st => st.face === face).map(st => st.by))];
    const subDeps: Dep[] = [...faceDeps, ...trimUnsure, ...stripUnsure, ...stripDeps, ...others, ...lostDeps, ...(f?.contact ? [unavailable(f.contact.code, f.contact.text)] : []), ...(f?.outside ? [unavailable("face-opening-outside", f.outside)] : [])];
    return {
      face, glass: pg.glass, gross: quantity(f?.gross ?? 0, "sqin", f ? [...faceDeps, ...trimUnsure] : [...faceDeps, unavailable("invalid-geometry", "no measured footprint")], sources),
      items: f?.items ?? [], union: quantity(f?.union ?? 0, "sqin", f ? subDeps : [...subDeps, unavailable("invalid-geometry", "no measured footprint")], sources),
      overlap: quantity(f?.overlap ?? 0, "sqin", f ? subDeps : [...subDeps, unavailable("invalid-geometry", "no measured footprint")], sources),
      net: quantity(f ? Math.max(0, f.net) : 0, "sqin", f ? subDeps : [...subDeps, unavailable("invalid-geometry", "no measured footprint")], sources),
    };
  });
  const niche = p.niche ? {
    opening: quantity(p.niche.width * p.niche.height, "sqin", [g.base, ownDep, ...problems], sources),
    inner: quantity(0, "sqin", [unavailable("niche-depth-unknown", "the model stores no niche depth: its back, sides, sill and head are not measured")], sources),
  } : null;
  // ---- C3b.2: ends, top, bottom, reveals, glass edges, totals
  const fullOf = isFull;
  const sn = fn && rj.pieces ? surfaceNumbers(p, rj.pieces, pg.z0, pg.z1, H, rj.caps, fn, stack.above, stack.below, unmeas) : null;
  const nearDeps = (k: keyof SurfaceNumbers["near"]): Dep[] => [...(sn?.near[k] ?? []).map(id => unavailable("junction-partner-unresolved", `${id}, with no measured outline, touches this surface of ${p.id}`)),
    ...(sn?.niche[k] ? [unavailable("niche-depth-unknown", `the niche of ${p.id} opens into this surface by a depth the model does not store`)] : [])];
  const noFoot = unavailable("invalid-geometry", "no measured footprint");
  const sDeps: Dep[] = sn ? [...faceDeps] : [...faceDeps, noFoot];
  const q = (v: number | undefined, deps: Dep[]) => quantity(sn ? (v ?? 0) : 0, "sqin", sn ? deps : [...deps, noFoot], sources);
  const endLost: Dep[] = fn ? faceContacts.filter(id => !fn.some(x => x.touching.includes(id))).map(id => unavailable("junction-contact-face", `${p.id} touches ${id} along its length, not on a face: its ends are not known either`)) : [];
  const endQ = (e: "a" | "b") => {
    const n = sn?.ends[e], cap = rj.caps[e], partner = cap.by && cap.kind !== "wall" ? other(cap.by) : null;
    const pDeps: Dep[] = partner ? [partner.own ?? EXACT_DEP, ...(cap.kind === "butt" ? [...(fullOf(partner.p) ? [g.height, g.wallHeight] : []), ...(partner.p.float !== undefined && fullOf(partner.p) ? [g.height, g.wallHeight] : [])] : [])] : [];
    const unsure: Dep[] = tAsButt.filter(t => t.main === cap.by && (cap.kind === "trimmed" || cap.kind === "butt")).map(tDep);
    const corner: Dep[] = cap.kind === "corner" ? [unavailable("partition-end-corner", `end ${e} of ${p.id} is at a room corner: the joint is not measurable`)] : [];
    // an unresolved hidden contact of this partition (any kind) not located on one of its faces may lie on an end
    const gone = cap.kind === "trimmed" || cap.kind === "butt" || cap.kind === "mitre" ? partnerGone([cap.by]) : [];
    const ex = [...sDeps, ...trimUnsure, ...pDeps, ...unsure, ...corner, ...others, ...endLost, ...gone, ...nearDeps(e)];
    return { kind: cap.kind, internal: n?.internal ?? cap.kind === "mitre", edge: n?.edge ?? null, gross: q(n?.gross, [...sDeps, ...trimUnsure, ...corner]), hidden: q(n?.hidden, ex), doorCut: q(n?.doorCut, [...sDeps, ...corner]), exposed: q(n?.exposed, ex) };
  };
  const ends = { a: endQ("a"), b: endQ("b") };
  const horiz = (side: "top" | "bottom") => {
    const n = side === "top" ? sn?.top : sn?.bottom, list = side === "top" ? stack.above : stack.below;
    const blind = stack.blind.filter(id => { const o = other(id).p, hq = o.height ?? g.geo!.height, z0q = o.float !== undefined ? hq - o.float : 0; return side === "top" ? Math.abs(z0q - pg.z1) <= GEO_TOL : Math.abs(hq - pg.z0) <= GEO_TOL; });
    const exists = sn ? !!n : null;
    // no top: at the ceiling — of a full-height partition under a tray ceiling it is not known (the ceiling's shape)
    const trayTop = side === "top" && fullHeight && g.ceiling.status === "unavailable" ? [unavailable("tray-wall-height", "a full-height partition under a tray ceiling: whether and where its top meets the ceiling is not known")] : [];
    // Q2: a top that exists only because a stored height is below an assumed room height → provisional
    const assumed = side === "top" && !fullHeight ? [g.height] : [];
    const bottomOfSlab = side === "bottom" && p.float !== undefined ? topDeps : [];
    // a contact rests on the partner's own interval: a slab bottom measured down from an assumed room height (Codex
    // C3b.2-1); and a slab with such a bottom above this top may touch it or not — the contact is then not certain
    const pz = (id: string): Dep[] => { const o = other(id).p; return o.float !== undefined && isFull(o) ? [g.height, g.wallHeight] : []; };
    const unsureAbove: Dep[] = side === "top" ? assumedOver.flatMap(pz) : [];
    // a partner's niche reaching the touching surface opens it by an unknown depth: this surface is not known (Codex
    // C3b.2-3)
    // — only where the niche's stretch of the partner (its full thickness there) meets this partition's footprint
    const pNiche = (id: string): Dep[] => {
      const o = other(id), n = o.p.niche, st = list.find(x => x.id === id);
      if (!n || !st || !rj.pieces) return [];
      if (!(side === "top" ? Math.abs(n.sill - o.pg.z0) <= GEO_TOL : Math.abs(n.sill + n.height - o.pg.z1) <= GEO_TOL)) return [];
      const dx = o.p.b.x - o.p.a.x, dy = o.p.b.y - o.p.a.y, l = Math.hypot(dx, dy), sl = { a: o.p.a, u: { x: dx / l, y: dy / l }, s0: n.offset, s1: n.offset + n.width };
      const meets = st.pieces.some(pc => { const r = inSlab(pc, sl); return r.length >= 3 && rj.pieces!.some(mine => { const sh = clipConvex(r, mine); return sh.length >= 3 && polyArea(sh) > GEO_TOL; }); });
      return meets ? [unavailable("niche-depth-unknown", `the niche of ${id} opens into its contact with ${p.id} by a depth the model does not store`)] : [];
    };
    const contactDeps: Dep[] = [...list.map(o => other(o.id).own ?? EXACT_DEP), ...list.flatMap(o => pz(o.id)), ...list.flatMap(o => pNiche(o.id)), ...unsureAbove, ...blind.map(id => unavailable("contact-horizontal-unresolved", `${p.id}'s ${side} touches ${id}, whose own footprint is not measured`))];
    const base: Dep[] = [...sDeps, ...trimUnsure, ...trayTop, ...assumed, ...bottomOfSlab];
    const nd = nearDeps(side);
    return { exists, gross: q(n?.gross, base), doorCut: q(n?.doorCut, base), contact: q(n?.contact, [...base, ...contactDeps, ...nd]), exposed: q(n?.exposed, [...base, ...contactDeps, ...nd]), by: n?.by ?? [] };
  };
  const topS = horiz("top"), bottomS = horiz("bottom");
  const jambs = q(sn?.jambs.reduce((t, j) => t + j.area, 0), [...sDeps, ...nearDeps("jambs")]), head = q(sn?.head ?? 0, [...sDeps, ...nearDeps("head")]);
  const glassEdges = pg.glass ? quantity(sn ? ends.a.exposed.value! + ends.b.exposed.value! + topS.exposed.value! + bottomS.exposed.value! : 0, "sqin", [ends.a.exposed, ends.b.exposed, topS.exposed, bottomS.exposed].map(x => ({ status: x.status, reasons: x.reasons })), sources) : quantity(0, "sqin", [], sources);
  const totalOf = (parts: [string, Quantity][], extraUnknown: { part: string; reasons: MeasureReason[] }[]): SurfaceTotal => {
    const unk = [...parts.filter(([, x]) => x.status === "unavailable").map(([part, x]) => ({ part, reasons: x.reasons })), ...extraUnknown];
    const kn = parts.filter(([, x]) => x.status !== "unavailable"), sum = kn.reduce((t, [, x]) => t + x.value!, 0);
    const incomplete: Dep[] = unk.length ? [{ status: "provisional", reasons: [{ code: "known-incomplete", text: `known part only — missing: ${unk.map(u2 => u2.part).join(", ")}; never a total, never for purchasing or a final estimate` }] }] : [];
    return {
      total: quantity(sum, "sqin", [...parts.map(([, x]) => ({ status: x.status, reasons: x.reasons })), ...extraUnknown.map(u2 => ({ status: "unavailable" as const, reasons: u2.reasons }))], sources),
      known: quantity(sum, "sqin", [...kn.map(([, x]) => ({ status: x.status, reasons: x.reasons })), ...incomplete], sources), unknown: unk,
    };
  };
  const nicheUnknown = niche ? [{ part: "niche insides", reasons: niche.inner.reasons }] : [];
  const throughGone = partnerGone(joints.filter(j => j.resolution.kind === "x" && j.resolution.ok && j.resolution.butting === p.id).map(j => j.resolution.main));
  const cutsQ = q(0, [...sDeps, ...throughGone]);   // X cut ends: internal (on the through partition's faces) — 0, unless that partition is not measured
  const allParts: [string, Quantity][] = [["X cut ends", cutsQ], ["face +", faces[0]!.net], ["face −", faces[1]!.net], ["end a", ends.a.exposed], ["end b", ends.b.exposed], ["top", topS.exposed], ["bottom", bottomS.exposed], ["jambs", jambs], ["head", head]];
  const zero = (): SurfaceTotal => ({ total: quantity(0, "sqin", [], sources), known: quantity(0, "sqin", [], sources), unknown: [] });
  const surfaces: PartitionSurfaces = {
    ends, top: topS, bottom: bottomS, jambs, head, cuts: cutsQ, glassEdges,
    finish: pg.glass ? zero() : totalOf(allParts, nicheUnknown),
    glass: pg.glass ? totalOf(allParts, nicheUnknown) : zero(),
    numbers: sn,
  };
  // ---- C3c: occupied volume — the measured pieces × interval less the doorway box; a niche (no depth) leaves it unknown
  // a float result within 1e-6 cu in below 0 is rounding (0); anything further below is reported, never clamped
  const vRaw = rj.pieces ? volumeOf({ id: p.id, glass: pg.glass, p, pieces: rj.pieces, z0: pg.z0, z1: pg.z1 }) : 0;
  const volume = quantity(vRaw < 0 && vRaw >= -NEG_TOL ? 0 : vRaw, "cuin",
    [{ status: faces[0]!.gross.status, reasons: faces[0]!.gross.reasons }, ...(rj.pieces ? [] : [noFoot]), ...(p.niche ? [unavailable("niche-depth-unknown", `the niche of ${p.id} removes material to a depth the model does not store`)] : []),
      ...(vRaw < -NEG_TOL ? [unavailable("out-of-range", `the doorway box of ${p.id} exceeds its solid`)] : [])], sources);
  return {
    faces, niche, surfaces, volume,
    id: p.id, glass: pg.glass, bottom, top, touchesFloor: pg.problems.length ? false : pg.touchesFloor, touchesCeiling: tc, ends: pg.ends.map(e => ({ ...e, gap: Number.isFinite(e.gap) ? e.gap : 0 })),
    footprint: { corners: pg.corners, area }, penetration: pg.penetration, depth: pg.depth, contacts, junctions: joints, status, reasons: status === "exact" ? [] : uniqReasons(parts.flatMap(q => q.reasons)),
    effective: { corners: effArea.value !== null && rj.pieces?.length === 1 ? rj.pieces[0]! : null, pieces: effArea.value !== null ? rj.pieces : null, area: effArea, volume: effVolume },
    hidden: { strips, status: hidStatus, reasons: hidStatus === "exact" ? [] : uniqReasons(hidDeps.flatMap(d => d.reasons)) },
    caps: rj.caps,
  };
}

function wallContacts(g: ReturnType<typeof gate>, wallId: string, openingRects: Rect[], pgs: PartitionGeometry[], pms: PartitionMeasurement[]): WallContacts {
  const mine = pms.flatMap(pm => pm.contacts.filter(c => c.wallId === wallId).map(c => ({ pm, c })));
  const rects: Rect[] = mine.map(({ c }) => ({ x0: c.along[0], x1: c.along[1], y0: c.up[0], y1: c.up[1] }));
  const deps: Dep[] = [g.base, g.partitions.missing, ...mine.map(({ c }) => ({ status: c.area.status, reasons: c.area.reasons }))];
  // a partition whose end lies on this wall but whose joint could not be measured: the wall's contacts are unknown
  const blind = pgs.filter(pg => pg.problems.length && pg.touchWalls.includes(wallId)).map(pg => pg.id);
  if (blind.length) deps.push(unavailable("partition-mitre", `the joint of ${blind.join(", ")} with this wall is not measurable`));
  const nom = rects.reduce((s, r) => s + areaOf(r), 0), uni = unionArea(rects);
  const meets = rects.some(r => openingRects.some(o => Math.min(r.x1, o.x1) - Math.max(r.x0, o.x0) > GEO_TOL && Math.min(r.y1, o.y1) - Math.max(r.y0, o.y0) > GEO_TOL));
  const src = uniq(mine.flatMap(({ c }) => c.area.sources));
  return { partitionIds: [...new Set(mine.map(({ pm }) => pm.id))], nominal: quantity(nom, "sqin", deps, src), union: quantity(uni, "sqin", deps, src), overlap: quantity(correction(nom - uni), "sqin", deps, src), overlapsOpening: meets };
}

/** A net area: never negative — a float result below 0 by at most NEG_TOL is 0; anything below that is unavailable. */
function netQuantity(v: number, deps: Dep[], sources: SourceRef[], text = "the openings exceed the wall"): Quantity {
  if (v < -NEG_TOL) return quantity(0, "sqin", [...deps, { status: "unavailable", reasons: [{ code: "out-of-range", text }] }], sources);
  return quantity(v < 0 ? 0 : v, "sqin", deps, sources);
}
const key = (r: SourceRef) => `${r.kind}/${r.occurrence}/${r.copy ?? ""}/${r.sub ?? ""}`;
function uniq(refs: SourceRef[]): SourceRef[] { const m = new Map<string, SourceRef>(); for (const r of refs) if (!m.has(key(r))) m.set(key(r), r); return [...m.values()]; }
function uniqReasons(r: MeasureReason[]): MeasureReason[] { const m = new Map<string, MeasureReason>(); for (const x of r) if (!m.has(x.code + x.text)) m.set(x.code + x.text, x); return [...m.values()]; }
