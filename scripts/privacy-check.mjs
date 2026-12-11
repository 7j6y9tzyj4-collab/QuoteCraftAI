// node scripts/privacy-check.mjs [--self-test]
// Keeps personal data of real people out of the repository. Runs in CI (job `web`) and can be run locally.
//
// Checks every tracked text file for:
//   1. names from a private deny-list — PRIVACY_DENYLIST, a comma-separated GitHub Actions secret. The list itself
//      is never stored in the repository and a match is reported without printing the name;
//   2. phone numbers that are not 555 placeholders or listed in .privacy-allow.json;
//   3. e-mail addresses that are not placeholders or listed in .privacy-allow.json;
//   4. street addresses.
// Files listed under samplePaths in .privacy-allow.json hold invented fixtures: checks 2-4 skip them, check 1 does not.
// It is a guard against accidents, not proof of absence: free-text notes with unusual formats can still slip through.
import fs from "node:fs"; import path from "node:path"; import { execFileSync } from "node:child_process";

const SKIP = /(^|\/)(package-lock\.json|\.gitleaksignore|\.privacy-allow\.json)$|\.min\.(m?js|css)$|\.(png|jpe?g|gif|ico|webp|svg|woff2?|ttf|pdf|gz|zip|p8|mp3|mp4|wasm)$|^_to_delete\//i;
const SAFE_DOMAINS = /(^|\.)(example\.(com|org|net)|test|example|invalid|localhost|local)$|^(users\.noreply\.github\.com|anthropic\.com|noreply\.[a-z.]+|company\.com|email\.com|domain\.com|mail\.com)$/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const PHONE = /(?<![\w.$#/,-])(?:\+?1[\s.-]?)?\(?\b[2-9]\d{2}\)?[\s.-]\d{3}[\s.-]\d{4}\b(?![\d-])/g;
const ADDRESS = /\b\d{2,5}\s+(?:[NSEW]\.?\s+)?[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s+(?:St|Ave|Rd|Dr|Ln|Blvd|Ct|Pl|Way|Street|Avenue|Road|Drive|Lane|Court)\b\.?/g;
const digits = s => s.replace(/\D/g, "").slice(-10);

export function loadAllow(file = ".privacy-allow.json") {
  const a = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  return { emails: new Set((a.emails || []).map(x => x.toLowerCase())), phones: new Set((a.phones || []).map(digits)), samplePaths: (a.samplePaths || []).map(p => new RegExp(p)) };
}
export function parseDenylist(raw) { return (raw || "").split(/[,\n]/).map(x => x.trim()).filter(x => x.length >= 3); }

// Returns findings as { file, line, kind, detail } — detail never contains a deny-listed name.
export function scanText(file, text, allow, deny) {
  const out = [], sample = allow.samplePaths.some(r => r.test(file));
  const denyRx = deny.length ? new RegExp("(?<![\\p{L}\\p{N}])(" + deny.map(d => d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")(?![\\p{L}\\p{N}])", "giu") : null;
  text.split("\n").forEach((ln, i) => {
    if (ln.length > 20000) return;                                  // generated / minified line
    if (denyRx) for (const m of ln.matchAll(denyRx)) out.push({ file, line: i + 1, kind: "deny-listed name", detail: `entry #${deny.findIndex(d => d.toLowerCase() === m[1].toLowerCase()) + 1}` });
    for (const m of ln.matchAll(EMAIL)) { const e = m[0].toLowerCase(), dom = e.split("@")[1]; if (/\.(png|jpe?g|svg|js|ts|css)$/.test(dom) || /^\d/.test(dom)) continue; if (!sample && !SAFE_DOMAINS.test(dom) && !allow.emails.has(e)) out.push({ file, line: i + 1, kind: "e-mail address", detail: `…@${dom}` }); }
    for (const m of ln.matchAll(PHONE)) { const d = digits(m[0]); if (sample || d.slice(3, 6) === "555" || d.slice(0, 3) === "555" || new Set(d).size <= 2 || d === "1234567890" || allow.phones.has(d)) continue; out.push({ file, line: i + 1, kind: "phone number", detail: `(${d.slice(0, 3)}) …${d.slice(-2)}` }); }
    if (!sample) for (const m of ln.matchAll(ADDRESS)) out.push({ file, line: i + 1, kind: "street address", detail: m[0].replace(/[A-Za-z]{3,}/g, w => w[0] + "…") });
  });
  return out;
}

function selfTest() {
  const allow = { emails: new Set(["office@acme.test", "owner@gmail.com"]), phones: new Set(["3125551234", "7735550100"]), samplePaths: [/^samples\//] };
  const deny = parseDenylist("Zelda, Ганна ,ab");
  const t = (name, text, kinds, file = "src/a.ts") => { const got = scanText(file, text, allow, deny).map(f => f.kind).join("|"); if (got !== kinds) { console.error(`self-test failed: ${name}: got "${got}", want "${kinds}"`); process.exit(1); } };
  t("clean", "const x = 1; // call 312-555-0100, mail a@example.com", "");
  t("deny-listed name", "note: Zelda paid", "deny-listed name"); t("case-insensitive", "ZELDA.pdf", "deny-listed name"); t("cyrillic", "чек Ганна", "deny-listed name");
  t("not inside a word", "Zeldas grizelda", ""); t("short entries ignored", "ab abc", "");
  t("real phone", "tel: (773) 957-1234", "phone number"); t("allowed phone formats", "773.555.0100 +1 773 555 0100", ""); t("not a phone", "$1,773-957-1234 id 20261211-123-4567 v1.773.957.1234", "");
  t("real e-mail", "write to jane.doe@gmail.com", "e-mail address"); t("allowed e-mail", "owner@gmail.com, x@users.noreply.github.com, a@b.test", ""); t("not an e-mail", "icon@2x.png sprite@3x.jpg", "");
  t("address", "at 1418 Maple Ave, Oak Park", "street address"); t("address in sample data", "at 1418 Maple Ave", "", "samples/demo.ts");
  t("fixtures: patterns skipped, names not", "Zelda 773-957-1234 j@gmail.com 12 Oak St", "deny-listed name", "samples/x.ts"); t("555 area code", "(555) 123-4567", "");
  const d = scanText("a.ts", "Zelda", allow, deny)[0].detail; if (/zelda/i.test(d)) { console.error("self-test failed: a name leaked into the report"); process.exit(1); }
  console.log("privacy-check self-test: 16 cases passed");
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  if (process.argv.includes("--self-test")) { selfTest(); process.exit(0); }
  const allow = loadAllow(), deny = parseDenylist(process.env.PRIVACY_DENYLIST);
  const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\0").filter(f => f && !SKIP.test(f));
  const findings = [];
  for (const f of files) { let text; try { text = fs.readFileSync(f, "utf8"); } catch { continue; } if (text.includes("\u0000")) continue; findings.push(...scanText(f, text, allow, deny)); }
  if (!deny.length) console.log("privacy-check: PRIVACY_DENYLIST is not set — name check skipped (phones, e-mails and addresses are still checked)");
  if (findings.length) {
    console.error(`privacy-check: ${findings.length} possible personal-data item(s):`);
    for (const x of findings.slice(0, 60)) console.error(` - ${x.file}:${x.line}  ${x.kind}  ${x.detail}`);
    console.error("Replace real data with invented data, or — for the company's own public contact details or invented sample data — add it to .privacy-allow.json.");
    process.exit(1);
  }
  console.log(`privacy-check: ${files.length} files clean${deny.length ? ` (deny-list: ${deny.length} entries)` : ""}`);
}
