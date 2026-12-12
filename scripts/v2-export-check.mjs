// node scripts/v2-export-check.mjs [dir]  — checks the built static demo (demo-site/out):
//  1. no production SDK, keys, hosts or API calls anywhere in the export;
//  2. no real company / owner names;
//  3. the Worker and Client pages — their HTML, RSC payload and every script they load — contain none of the owner's
//     financial data (other clients' contracts, payment notes, expenses, client contacts).
import fs from "node:fs"; import path from "node:path";
const out = path.resolve(process.argv[2] || "demo-site/out");
if (!fs.existsSync(out)) { console.error("no export at " + out); process.exit(2); }
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const files = walk(out), text = f => fs.readFileSync(f, "utf8");
const fail = []; let checks = 0;
const ok = (c, m) => { checks++; if (!c) fail.push(m); };

const FORBIDDEN = [/supabase/i, /uqzhhoknbfqzkqqmwmhc/, /sb_(secret|publishable)_/, /service_role/, /sk_(live|test)_/, /pk_(live|test)_/, /whsec_/, /stripe\.com/i, /eyJhbGciOi[A-Za-z0-9_-]{20}/, /quotecraftai-app\.vercel\.app/, /quotemaister\.com/, /["'`]\/api\//, /K&V|Koiat|Vasyl/];
for (const f of files.filter(f => /\.(html|js|txt|json|css)$/.test(f))) {
  const s = text(f);
  for (const re of FORBIDDEN) ok(!re.test(s), `${path.relative(out, f)} matches ${re}`);
}

// everything a page loads: its html, its RSC payload files and the scripts referenced from the html
function pageBundle(route) {
  const dir = path.join(out, route), html = path.join(dir, "index.html");
  if (!fs.existsSync(html)) { fail.push("missing page " + route); return ""; }
  const h = text(html);
  const scripts = [...h.matchAll(/(?:src|href)="(\/_next\/[^"]+\.js)"/g)].map(m => path.join(out, m[1]));
  const rsc = fs.readdirSync(dir).filter(n => n.endsWith(".txt")).map(n => path.join(dir, n));
  return [html, ...rsc, ...new Set(scripts)].filter(f => fs.existsSync(f)).map(text).join("\n");
}
// owner-only facts from lib/v2/demo.ts that must never reach the Worker / Client pages
const OWNER_ONLY = ["LW-50117", "Brooks kitchen", "Reyes master bath", "Grout and seal the floor", "Reinstall the toe-kick", "Final coat on the accent wall", "HD-0612-4471", "FD-118270", "Thinset, cement board, screws", "Tile complete", "\"matPlan\"", "\"paidBy\"", "Deposit 25%", "Progress payment", "Helper hours", "Floor & Decor", "Lowe's", "Prefers text. Dog in the yard", "Sofia approves finishes", "daniel.brooks@example.com", "grace.chen@example.com", "mturner@example.com", "+13125550101", "+16305550103", "Basement Bathroom", "Kids Bathroom — Option B\",\"total\""];
const WORKER_NEVER = [...OWNER_ONLY, "Shower niche kit", "contractor price", "estCost", "supplierNote", "Another company's item", "24800", "\"contract\"", "reyes.family@example.com", "+17085550102", "Paid in full"];
const CLIENT_NEVER = [...OWNER_ONLY, "Schluter edge trim", "Shower niche kit", "estCost", "Kitchen Floor Tile", "1418 Maple Ave", "Shower Rebuild", "Mudroom Built-in Bench", "\"expenses\"", "\"rate\":", "Mark Nowak", "Luis Ortega", // the contractor's build-up of an estimate and another client's estimate (lib/v2/demoEstimate.ts)
  "laborRate", "materialRate", "finishRate", "suppliesPct", "difficultyMultipliers", "locationMultiplier", "internalNote", "Keep margin above 30%", "Chen shower rebuild", "\"mult\""];
for (const r of ["v2/worker", "v2/worker/jobs", "v2/worker/hours", "v2/worker/receipts", "v2/worker/more"]) { if (r === "v2/worker/jobs") ok(pageBundle(r).includes("Schluter edge trim"), "the helper's jobs page has his own shopping list"); const b = pageBundle(r); for (const s of WORKER_NEVER) ok(!b.includes(s), `worker page /${r} contains owner data: ${s}`); ok(b.includes("Kitchen Floor Tile"), `/${r} has the worker's own job`); }
for (const r of ["v2/client", "v2/client/documents", "v2/client/doc", "v2/client/payments", "v2/client/photos", "v2/client/signoff"]) { const b = pageBundle(r); for (const s of CLIENT_NEVER) ok(!b.includes(s), `client page /${r} contains data of others: ${s}`); ok(b.includes("Master Bathroom Remodel"), `/${r} has the client's own project`); }
// the client's own estimate with a choice does reach the client document page: option names, lines and final amounts
{ const b = pageBundle("v2/client/doc"); for (const must of ["Better", "Wall & floor tile", "Recessed shampoo niche", "\"depositPct\":25", "\"range\""]) ok(b.includes(must) || b.includes(must.replace(/"/g, '\\"')), "client document page has its estimate choice: " + must); }
for (const r of ["v2", "v2/projects", "v2/estimates", "v2/clients", "v2/finances", "v2/more", "v2/tools/pricing", "v2/estimates/new"]) ok(fs.existsSync(path.join(out, r, "index.html")), "owner page exists: /" + r);
ok(pageBundle("v2").includes("Lakeview Home Renovation") || pageBundle("v2/more").includes("Lakeview Home Renovation"), "the demo company is the fictional one");

if (fail.length) { console.error(`v2 export check: ${fail.length} problem(s)\n - ` + fail.slice(0, 40).join("\n - ")); process.exit(1); }
console.log(`v2 export check: ${checks} checks passed on ${files.length} files (no production SDK / keys / API, fictional company, Worker and Client pages free of owner data)`);
