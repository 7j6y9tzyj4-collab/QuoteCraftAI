import type { Route } from "next";
import { L } from "./i18n";
// QuoteMaister 2.0 demo — fictional sample data only. Never imports Supabase; nothing here touches production.
// People, addresses and phone numbers are invented (555-01xx numbers are reserved for fiction).

export type Status = "active" | "upcoming" | "completed";
export type DemoClient = { id: string; name: string; phone: string; email: string; address: string; city: string; since: string; notes: string };
export type DemoPayment = { id: string; date: string; amount: number; method: "Zelle" | "Check" | "Card" | "Cash"; note: string };
export type DemoExpense = { id: string; date: string; amount: number; category: "Materials" | "Labor" | "Tools" | "Other"; vendor: string };
export type DemoProject = {
  id: string; clientId: string; title: string; status: Status; address: string; city: string;
  contract: number; payments: DemoPayment[]; expenses: DemoExpense[];
  tasks?: { done: number; total: number };               // real progress only when a punch list exists
  start: string; end?: string; hours: number; photos: number; documents: number; estimates: number;
};

export const clients: DemoClient[] = [
  { id: "c-brooks", name: "Daniel Brooks", phone: "+13125550101", email: "daniel.brooks@example.com", address: "1418 Maple Ave", city: "Oak Park, IL", since: "2025-09", notes: "Prefers text. Dog in the yard — ring first." },
  { id: "c-reyes", name: "Ethan & Sofia Reyes", phone: "+17085550102", email: "reyes.family@example.com", address: "722 Linden St", city: "Elmhurst, IL", since: "2026-03", notes: "Two-bath remodel; Sofia approves finishes." },
  { id: "c-chen", name: "Grace Chen", phone: "+16305550103", email: "grace.chen@example.com", address: "38 Willow Ct", city: "Naperville, IL", since: "2026-06", notes: "Works from home 9–5; quiet hours before 9." },
  { id: "c-martin", name: "Olivia Martin", phone: "+17735550104", email: "olivia.m@example.com", address: "2960 N Kedzie Blvd", city: "Chicago, IL", since: "2026-10", notes: "" },
  { id: "c-turner", name: "Michael Turner", phone: "+18475550105", email: "mturner@example.com", address: "511 Oak Ridge Dr", city: "Park Ridge, IL", since: "2024-11", notes: "Repeat client — basement next spring." },
];

export const projects: DemoProject[] = [
  { id: "p-master", clientId: "c-reyes", title: "Master Bathroom Remodel", status: "active", address: "722 Linden St", city: "Elmhurst, IL",
    contract: 24800, start: "2026-11-27", hours: 96, photos: 48, documents: 6, estimates: 2, tasks: { done: 14, total: 22 },
    payments: [
      { id: "pm1", date: "2026-11-27", amount: 6200, method: "Check", note: "Deposit 25%" },
      { id: "pm2", date: "2026-12-05", amount: 6200, method: "Zelle", note: "Progress payment" },
    ],
    expenses: [
      { id: "e1", date: "2026-11-28", amount: 1844.12, category: "Materials", vendor: "Home Depot" },
      { id: "e2", date: "2026-12-02", amount: 912.4, category: "Materials", vendor: "Floor & Decor" },
      { id: "e3", date: "2026-12-06", amount: 2870, category: "Labor", vendor: "Helper hours" },
    ] },
  { id: "p-kitchen", clientId: "c-brooks", title: "Kitchen Floor Tile", status: "active", address: "1418 Maple Ave", city: "Oak Park, IL",
    contract: 6400, start: "2026-12-07", hours: 38, photos: 19, documents: 3, estimates: 1,
    payments: [{ id: "pm3", date: "2026-12-07", amount: 1600, method: "Zelle", note: "Deposit 25%" }],
    expenses: [
      { id: "e4", date: "2026-12-07", amount: 982.4, category: "Materials", vendor: "Home Depot" },
      { id: "e5", date: "2026-12-09", amount: 640, category: "Labor", vendor: "Helper hours" },
    ] },
  { id: "p-stairs", clientId: "c-martin", title: "Basement Stairway Refresh", status: "upcoming", address: "2960 N Kedzie Blvd", city: "Chicago, IL",
    contract: 3850, start: "2026-12-16", hours: 0, photos: 6, documents: 1, estimates: 1, payments: [], expenses: [] },
  { id: "p-shower", clientId: "c-chen", title: "Shower Rebuild", status: "upcoming", address: "38 Willow Ct", city: "Naperville, IL",
    contract: 9400, start: "2027-01-06", hours: 0, photos: 4, documents: 1, estimates: 1,
    payments: [{ id: "pm4", date: "2026-12-03", amount: 2350, method: "Card", note: "Deposit 25%" }], expenses: [] },
  { id: "p-fire", clientId: "c-turner", title: "Living Room Accent Wall", status: "completed", address: "511 Oak Ridge Dr", city: "Park Ridge, IL",
    contract: 5600, start: "2026-10-12", end: "2026-10-30", hours: 64, photos: 31, documents: 4, estimates: 1, tasks: { done: 9, total: 9 },
    payments: [
      { id: "pm5", date: "2026-10-12", amount: 1400, method: "Check", note: "Deposit" },
      { id: "pm6", date: "2026-11-02", amount: 3800, method: "Zelle", note: "Final" },
    ],
    expenses: [
      { id: "e6", date: "2026-10-13", amount: 1210.55, category: "Materials", vendor: "Lowe's" },
      { id: "e7", date: "2026-10-30", amount: 1540, category: "Labor", vendor: "Helper hours" },
    ] },
  { id: "p-pantry", clientId: "c-turner", title: "Mudroom Built-in Bench", status: "completed", address: "511 Oak Ridge Dr", city: "Park Ridge, IL",
    contract: 2900, start: "2026-11-02", end: "2026-11-06", hours: 22, photos: 12, documents: 2, estimates: 1,
    payments: [{ id: "pm7", date: "2026-11-06", amount: 2900, method: "Zelle", note: "Paid in full" }],
    expenses: [{ id: "e8", date: "2026-11-03", amount: 486.2, category: "Materials", vendor: "Home Depot" }] },
];

export type DemoEstimate = { id: string; clientId: string; title: string; total: number; status: "draft" | "sent" | "viewed" | "accepted"; date: string };
export const estimates: DemoEstimate[] = [
  { id: "q-1042", clientId: "c-martin", title: "Basement Stairway Refresh", total: 3850, status: "accepted", date: "2026-12-04" },
  { id: "q-1043", clientId: "c-chen", title: "Shower Rebuild", total: 9400, status: "accepted", date: "2026-12-01" },
  { id: "q-1046", clientId: "c-brooks", title: "Laundry Room Backsplash", total: 1280, status: "viewed", date: "2026-12-08" },
  { id: "q-1047", clientId: "c-turner", title: "Basement Bathroom", total: 18650, status: "sent", date: "2026-12-09" },
  { id: "q-1048", clientId: "c-reyes", title: "Kids Bathroom — Option B", total: 11320, status: "draft", date: "2026-12-10" },
];

export const today = {
  date: "2026-12-10",
  jobs: [
    { id: "j1", time: "8:00 AM", projectId: "p-kitchen", what: "Set tile — kitchen, east side" },
    { id: "j2", time: "2:30 PM", projectId: "p-master", what: "Niche framing walkthrough with clients" },
  ],
  attention: [
    { id: "a1", kind: "helper", title: L("New from helper"), sub: "Mark · 9.5 h · Master Bathroom Remodel", href: "/v2/projects/p-master" as Route },
    { id: "a2", kind: "estimate", title: L("Estimates awaiting reply"), sub: "Basement Bathroom · Laundry Room Backsplash", href: "/v2/estimates" as Route },
    { id: "a3", kind: "payment", title: L("Payment reminders"), sub: "Kitchen Floor Tile", href: "/v2/projects/p-kitchen" as Route },
  ],
};

// ---- derived numbers (simple sums over the demo data; the real app's formulas are not touched) ----
export const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;
export const received = (p: DemoProject) => sum(p.payments.map(x => x.amount));
export const spent = (p: DemoProject) => sum(p.expenses.map(x => x.amount));
export const balance = (p: DemoProject) => Math.max(0, p.contract - received(p));
export const clientById = (id: string) => clients.find(c => c.id === id) || null;
export const projectById = (id: string) => projects.find(p => p.id === id) || null;
export const projectsOf = (clientId: string) => projects.filter(p => p.clientId === clientId);   // by clientId only

export function money(n: number, cents = false) {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
}
export function initials(name: string) {
  return name.split(/[\s&]+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join("");
}
export function monthOf(d: string) { return d.slice(0, 7); }
export const THIS_MONTH = "2026-12";

export function homeFinance() {
  const pays = projects.flatMap(p => p.payments);
  const receivedMonth = sum(pays.filter(p => monthOf(p.date) === THIS_MONTH).map(p => p.amount));
  const outstanding = sum(projects.filter(p => p.status !== "completed").map(balance));
  const dueNow = 3200; // demo: progress payment requested on the active kitchen job
  return { receivedMonth, outstanding, dueNow };
}

export const estimateStatus: Record<DemoEstimate["status"], { label: string; tone: "gray" | "blue" | "orange" | "green" }> = {
  draft: { label: L("Draft"), tone: "gray" }, sent: { label: L("Sent"), tone: "blue" }, viewed: { label: L("Viewed"), tone: "orange" }, accepted: { label: L("Accepted"), tone: "green" },
};
export const projectStatus: Record<Status, { label: string; tone: "blue" | "orange" | "green" }> = {
  active: { label: L("Active"), tone: "blue" }, upcoming: { label: L("Upcoming"), tone: "orange" }, completed: { label: L("Completed"), tone: "green" },
};

// Finances by period (demo data aggregated by week buckets / months)
export type Period = "week" | "month" | "year";
export function finance(period: Period) {
  const pays = projects.flatMap(p => p.payments), exps = projects.flatMap(p => p.expenses);
  const inRange = (d: string) => period === "week" ? d >= "2026-12-04" && d <= "2026-12-10" : period === "month" ? monthOf(d) === THIS_MONTH : d.startsWith("2026");
  const rec = sum(pays.filter(p => inRange(p.date)).map(p => p.amount));
  const exp = sum(exps.filter(e => inRange(e.date)).map(e => e.amount));
  const profit = Math.round((rec - exp) * 100) / 100;
  const margin = rec > 0 ? Math.round((profit / rec) * 100) : 0;
  let bars: { label: string; rec: number; exp: number }[];
  if (period === "week") {
    const days = ["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"];
    bars = days.map(d => ({ label: d, rec: sum(pays.filter(p => p.date === d).map(p => p.amount)), exp: sum(exps.filter(e => e.date === d).map(e => e.amount)) }));
  } else if (period === "month") {
    const weeks = [["01", "07"], ["08", "14"], ["15", "21"], ["22", "31"]];
    bars = weeks.map(([a, b]) => {
      const r = (d: string) => monthOf(d) === THIS_MONTH && d.slice(8) >= a! && d.slice(8) <= b!;
      return { label: `${Number(a)}–${Number(b)}`, rec: sum(pays.filter(p => r(p.date)).map(p => p.amount)), exp: sum(exps.filter(e => r(e.date)).map(e => e.amount)) };
    });
  } else {
    const months = ["09", "10", "11", "12"];
    bars = months.map(m => ({ label: `2026-${m}`, rec: sum(pays.filter(p => monthOf(p.date) === `2026-${m}`).map(p => p.amount)), exp: sum(exps.filter(e => monthOf(e.date) === `2026-${m}`).map(e => e.amount)) }));
  }
  return { rec, exp, profit, margin, bars, pays: pays.filter(p => inRange(p.date)), exps: exps.filter(e => inRange(e.date)) };
}

// AI Estimate demo output (the real AI pipeline is not called from the demo)
export type DemoItem = { id: string; name: string; kind: "labor" | "materials"; qty: number; unit: string; price: number };
export function demoEstimateItems(includeMaterials: boolean): DemoItem[] {
  const labor: DemoItem[] = [
    { id: "i1", name: "Demolition & haul-away", kind: "labor", qty: 1, unit: "job", price: 850 },
    { id: "i2", name: "Subfloor repair (¾″ plywood)", kind: "labor", qty: 24, unit: "sq ft", price: 13 },
    { id: "i3", name: "Uncoupling membrane install", kind: "labor", qty: 280, unit: "sq ft", price: 2.5 },
    { id: "i4", name: "Tile install 12×24 porcelain", kind: "labor", qty: 280, unit: "sq ft", price: 9 },
    { id: "i5", name: "Grout & seal", kind: "labor", qty: 280, unit: "sq ft", price: 1.75 },
  ];
  const mats: DemoItem[] = [
    { id: "i6", name: "Membrane rolls + thinset", kind: "materials", qty: 1, unit: "lot", price: 1040 },
    { id: "i7", name: "Leveling clips & wedges", kind: "materials", qty: 1, unit: "lot", price: 106 },
  ];
  return includeMaterials ? [...labor, ...mats] : labor;
}

export const expenseCats = [L("Materials"), L("Labor"), L("Tools"), L("Other")] as const;
