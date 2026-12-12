// QuoteMaister 2.0 — CSV import for a user's OWN exported lists (e.g. their Homewyse Lists export).
// A real parser (RFC 4180): quoted fields, escaped quotes (""), line breaks inside quotes, CRLF / LF / CR,
// UTF-8 BOM, and , ; or TAB as the delimiter. Nothing is uploaded or saved by this module.
// It must not be used to import a vendor's standard commercial library — only the user's own data.

export type CsvIssue = { row: number; code: "unterminated-quote" | "stray-quote" | "column-count" | "cell-too-long" | "too-many-rows" | "too-many-columns" | "empty" | "not-utf8" | "no-header"; detail?: string };
// Row numbers everywhere (issues, problems, preview) count non-blank records: the header is 1, rows[i] is i + 2.
export type CsvTable = { delimiter: "," | ";" | "\t"; header: string[]; rows: string[][]; issues: CsvIssue[]; truncated: boolean };
export const CSV_LIMITS = { bytes: 5_000_000, rows: 20_000, cols: 60, cell: 4_000 };

export function stripBom(text: string) { return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text; }

export function detectDelimiter(text: string): "," | ";" | "\t" {
  // Count candidates on the first non-blank record only, outside quotes. Blank lines before the header (empty, or
  // spaces only) are skipped here exactly as parseCsv skips them — otherwise the scan stopped at the first line break
  // and a ";" or TAB file that starts with an empty line was read as one comma-separated column.
  const count: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
  let start = 0;
  for (;;) {
    let j = start;
    while (text[j] === " ") j++;
    if (text[j] === "\n" || text[j] === "\r") start = j + 1; else break;
  }
  let q = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '"') { if (q && text[i + 1] === '"') i++; else q = !q; }
    else if (!q && (ch === "\n" || ch === "\r")) break;
    else if (!q && ch in count) count[ch]!++;
  }
  return count[";"]! > count[","]! && count[";"]! >= count["\t"]! ? ";" : count["\t"]! > count[","]! ? "\t" : ",";
}

export function parseCsv(input: string, limits = CSV_LIMITS): CsvTable {
  const issues: CsvIssue[] = [];
  const text = stripBom(input);
  if (text.includes("�")) issues.push({ row: 0, code: "not-utf8" });
  const delimiter = detectDelimiter(text);
  const records: string[][] = [];
  let rec: string[] = [], cell = "", q = false, wasQuoted = false, truncated = false;
  const rowNo = () => records.length + 1;                  // number the record being read will get
  const endCell = () => {
    if (cell.length > limits.cell) { issues.push({ row: rowNo(), code: "cell-too-long" }); cell = cell.slice(0, limits.cell); }
    rec.push(wasQuoted ? cell : cell.trim()); cell = ""; wasQuoted = false;
  };
  const endRecord = () => { endCell(); if (rec.length > 1 || rec[0] !== "") records.push(rec); rec = []; };   // a blank line is skipped; ",," is a real (empty) record
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
      continue;
    }
    if (ch === '"') {
      if (cell.trim() === "") { cell = ""; q = true; wasQuoted = true; }
      else { issues.push({ row: rowNo(), code: "stray-quote" }); cell += ch; }
    } else if (ch === delimiter) endCell();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRecord();
      if (records.length > limits.rows) { truncated = true; issues.push({ row: rowNo(), code: "too-many-rows" }); break; }
    } else if (wasQuoted) { if (ch.trim() !== "") { issues.push({ row: rowNo(), code: "stray-quote" }); cell += ch; } }
    else cell += ch;
  }
  if (q) issues.push({ row: rowNo(), code: "unterminated-quote" });
  if (!truncated && (cell !== "" || rec.length > 0 || q)) endRecord();
  if (records.length === 0) return { delimiter, header: [], rows: [], issues: [...issues, { row: 0, code: "empty" }], truncated };
  let header = records[0]!.map(h => h.trim());
  if (header.length > limits.cols) { issues.push({ row: 1, code: "too-many-columns" }); header = header.slice(0, limits.cols); }
  if (header.every(h => h === "")) issues.push({ row: 1, code: "no-header" });
  const rows: string[][] = [];
  records.slice(1).forEach((r, i) => {
    if (r.length !== records[0]!.length) issues.push({ row: i + 2, code: "column-count", detail: `${r.length}/${records[0]!.length}` });
    const fixed = r.slice(0, header.length); while (fixed.length < header.length) fixed.push("");
    rows.push(fixed);
  });
  return { delimiter, header, rows, issues, truncated };
}

// ---- Column mapping ----
export type Field = "name" | "category" | "unit" | "quantity" | "unitPrice" | "total" | "notes";
export const FIELDS: Field[] = ["name", "category", "unit", "quantity", "unitPrice", "total", "notes"];
export type Mapping = Partial<Record<Field, number>>;      // field → column index
const SYN: Record<Field, RegExp> = {
  name: /^(item|name|description|task|work|title|line ?item)s?$/i,
  category: /^(category|group|section|trade)$/i,
  unit: /^(unit|uom|units?|measure)$/i,
  quantity: /^(qty|quantity|amount|count)$/i,
  unitPrice: /^(unit ?(price|cost)|price|rate|cost per unit|each)$/i,
  total: /^(total|line ?total|extended|subtotal|sum)( ?(price|cost))?$/i,
  notes: /^(notes?|comments?|remarks?)$/i,
};
export function suggestMapping(header: string[]): Mapping {
  const m: Mapping = {}, used = new Set<number>();
  for (const f of FIELDS) {
    const i = header.findIndex((h, idx) => !used.has(idx) && SYN[f].test(h.trim()));
    if (i >= 0) { m[f] = i; used.add(i); }
  }
  return m;
}

// ---- Numbers ----
// "1,234" can be one thousand two hundred thirty-four (US) or one point two three four (decimal comma). The parser
// never guesses: a file has ONE number convention, detected from values that can be read only one way or chosen by
// the user, and a value that stays ambiguous is reported, not imported.
export type NumberFormat = "dot" | "comma";                 // which character is the decimal separator
export type ParsedNumber = { ok: true; value: number } | { ok: false; code: "empty" | "not-a-number" | "ambiguous-number" };
const clean = (raw: string) => { const t = raw.trim(); const neg = /^\(.*\)$/.test(t) || /^-/.test(t); return { neg, s: t.replace(/^[(-]|\)$/g, "").replace(/[$€£\s ]/g, "") }; };
const grouped = (text: string, sep: "," | ".") => (sep === "," ? /^\d{1,3}(,\d{3})+$/ : /^\d{1,3}(\.\d{3})+$/).test(text);

export function parseNumber(raw: string, format: NumberFormat | "unknown"): ParsedNumber {
  const { neg, s } = clean(raw);
  if (!s) return { ok: false, code: "empty" };
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return { ok: false, code: "not-a-number" };
  const done = (digits: string): ParsedNumber => { const n = Number(digits); return Number.isFinite(n) ? { ok: true, value: neg ? -n : n } : { ok: false, code: "not-a-number" }; };
  const hasC = s.includes(","), hasD = s.includes(".");
  if (!hasC && !hasD) return done(s);
  if (hasC && hasD) {                                        // both: the LAST one is the decimal separator
    const dec = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : ".", grp = dec === "," ? "." : ",";
    if (format !== "unknown" && (format === "comma") !== (dec === ",")) return { ok: false, code: "not-a-number" };
    const [intPart = "", frac = "", ...more] = s.split(dec);
    if (more.length || !/^\d+$/.test(frac) || !grouped(intPart, grp)) return { ok: false, code: "not-a-number" };
    return done(intPart.split(grp).join("") + "." + frac);
  }
  const sep = hasC ? "," : ".", parts = s.split(sep);
  if (parts.some(x => !/^\d+$/.test(x))) return { ok: false, code: "not-a-number" };
  const looksGrouped = grouped(s, sep) && !parts[0]!.startsWith("0");
  if (format !== "unknown") {
    const isDecimal = (format === "comma") === (sep === ",");
    if (isDecimal) return parts.length === 2 ? done(parts[0] + "." + parts[1]) : { ok: false, code: "not-a-number" };
    return looksGrouped ? done(parts.join("")) : { ok: false, code: "not-a-number" };
  }
  if (parts.length > 2) return looksGrouped ? done(parts.join("")) : { ok: false, code: "not-a-number" };   // 1,234,567
  if (!looksGrouped) return done(parts[0] + "." + parts[1]);                                               // 12,5  0,125  3.75
  return sep === "." ? done(parts[0] + "." + parts[1]) : { ok: false, code: "ambiguous-number" };          // 1.125 is a decimal; 1,125 cannot be decided
}

// Which decimal separator does this file use? Decided only by values that can be read one way.
export function detectNumberFormat(values: string[], delimiter: CsvTable["delimiter"] = ","): NumberFormat | "unknown" {
  let comma = 0, dot = 0;
  for (const raw of values) {
    const { s } = clean(raw);
    if (!/^[\d.,]+$/.test(s)) continue;
    const c = s.includes(","), d = s.includes(".");
    if (c && d) { if (s.lastIndexOf(",") > s.lastIndexOf(".")) comma++; else dot++; continue; }
    if (!c && !d) continue;
    const sep = c ? "," : ".", parts = s.split(sep);
    if (parts.length === 2 && (parts[1]!.length !== 3 || parts[0]!.startsWith("0"))) { if (sep === ",") comma++; else dot++; }   // 12,5  0,125
    else if (parts.length > 2 && grouped(s, sep)) { if (sep === ",") dot++; else comma++; }                                       // 1,234,567 → groups
  }
  if (comma > 0 && dot === 0) return "comma";
  if (dot > 0 && comma === 0) return "dot";
  if (comma === 0 && dot === 0) return delimiter === ";" ? "comma" : "unknown";
  return "unknown";                                           // mixed evidence: each value must be readable on its own
}

// One value with no file context ("$1,234.50", "1 234,50", "(120)"); not a number or ambiguous → null.
export function parseAmount(raw: string): number | null { const r = parseNumber(raw, "unknown"); return r.ok ? r.value : null; }

export type ImportRow = { row: number; name: string; category: string; unit: string; quantity: number | null; unitPrice: number | null; total: number | null; notes: string };
// field "row": the problem is about the whole line as it was read from the file (see ROW_ISSUES)
export type RowProblem = { row: number; field: Field | "row"; code: "required" | "not-a-number" | "ambiguous-number" | "negative" | "total-mismatch" | "cell-too-long" | "column-count" | "stray-quote" };
// Parser issues that changed or may have changed a row's content: such a row is never "ready to import".
export const ROW_ISSUES = ["cell-too-long", "column-count", "stray-quote"] as const;
export type ImportPreview = { rows: ImportRow[]; problems: RowProblem[]; duplicates: { row: number; firstRow: number }[]; valid: number; numberFormat: NumberFormat | "unknown" };
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const centsOf = (n: number) => Math.round(Number((n * 100).toPrecision(12)));

// A row with ANY problem — including quantity × unit price ≠ total — is not counted as ready to import.
// numberFormat: the user's choice; when omitted it is detected from the file (detectNumberFormat).
export function mapRows(table: CsvTable, mapping: Mapping, numberFormat?: NumberFormat): ImportPreview {
  const rows: ImportRow[] = [], problems: RowProblem[] = [], duplicates: { row: number; firstRow: number }[] = [];
  const seen = new Map<string, number>(), bad = new Set<number>();
  const get = (r: string[], f: Field) => (mapping[f] === undefined ? "" : r[mapping[f]!] ?? "");
  const NUM = ["quantity", "unitPrice", "total"] as const;
  const format = numberFormat ?? detectNumberFormat(table.rows.flatMap(r => NUM.map(f => get(r, f))), table.delimiter);
  // the parser shortened, padded or could not cleanly read these rows: carry that into the preview
  for (const is of table.issues) {
    const code = ROW_ISSUES.find(c => c === is.code);
    if (code && is.row >= 2 && !problems.some(x => x.row === is.row && x.code === code)) { problems.push({ row: is.row, field: "row", code }); bad.add(is.row); }
  }
  table.rows.forEach((r, i) => {
    const row = i + 2;                                   // 1 = header
    const num = (f: (typeof NUM)[number]) => {
      const p = parseNumber(get(r, f), format);
      if (!p.ok) { if (p.code !== "empty") { problems.push({ row, field: f, code: p.code }); bad.add(row); } return null; }
      if (p.value < 0) { problems.push({ row, field: f, code: "negative" }); bad.add(row); return null; }
      return p.value;
    };
    const item: ImportRow = { row, name: get(r, "name").trim(), category: get(r, "category").trim(), unit: get(r, "unit").trim(), quantity: num("quantity"), unitPrice: num("unitPrice"), total: num("total"), notes: get(r, "notes").trim() };
    if (!item.name) { problems.push({ row, field: "name", code: "required" }); bad.add(row); }
    if (item.quantity !== null && item.unitPrice !== null && item.total !== null && Math.abs(centsOf(item.quantity * item.unitPrice) - centsOf(item.total)) > 1) { problems.push({ row, field: "total", code: "total-mismatch" }); bad.add(row); }
    if (item.name) {
      const key = [norm(item.name), norm(item.category), norm(item.unit)].join("|");
      const first = seen.get(key);
      if (first !== undefined) duplicates.push({ row, firstRow: first }); else seen.set(key, row);
    }
    rows.push(item);
  });
  return { rows, problems, duplicates, valid: rows.filter(x => !bad.has(x.row)).length, numberFormat: format };
}

// ---- Export safety (for a future export) ----
// A cell that starts with = + - @ TAB or CR is run as a formula by spreadsheet apps. Prefix it with an apostrophe,
// then quote as usual.
export function escapeCsvCell(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (typeof value !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n;\t]/.test(s) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
export function toCsv(rows: (string | number | null | undefined)[][]): string { return rows.map(r => r.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n"; }

// ---- Reading the file ----
export type FileLike = { name: string; size: number; text(): Promise<string> };
export type ReadResult = { ok: true; text: string } | { ok: false; code: "too-large" | "empty-file" | "read-failed" | "not-csv" };
export async function readCsvFile(file: FileLike | null | undefined, limits = CSV_LIMITS): Promise<ReadResult> {
  if (!file) return { ok: false, code: "read-failed" };
  if (!/\.(csv|txt)$/i.test(file.name)) return { ok: false, code: "not-csv" };
  if (file.size > limits.bytes) return { ok: false, code: "too-large" };
  if (file.size === 0) return { ok: false, code: "empty-file" };
  try { const text = await file.text(); return text.trim() ? { ok: true, text } : { ok: false, code: "empty-file" }; }
  catch { return { ok: false, code: "read-failed" }; }
}
