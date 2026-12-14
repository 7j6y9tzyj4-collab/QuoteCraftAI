// QuoteMaister Geometry Engine v2 — C3b.2 Q1 for the tests: a resolved T (snapped or butt, from the C3a.1 oracle) whose
// height comparison rests on an assumed room height — one side's top (or slab bottom) assumed, the other's stored.
export function tUnsureOf(X, cert) {
  const out = [];
  for (const [key, w] of X.pairs) {
    if (w.code || (w.kind !== "t" && w.kind !== "butt") || !w.main) continue;
    const [i, j] = key.split("|").map(Number);
    if (cert.top[i] !== cert.top[j] || cert.bottom[i] !== cert.bottom[j]) out.push({ main: w.main, butting: w.butting, kind: w.kind });
  }
  return out;
}
