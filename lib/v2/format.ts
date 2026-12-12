// QuoteMaister 2.0 — formatting helpers shared by all three portals. No data in this file.
export const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;
export function money(n: number, cents = false) {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
}
export function initials(name: string) {
  return name.split(/[\s&]+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join("");
}
export function monthOf(d: string) { return d.slice(0, 7); }
