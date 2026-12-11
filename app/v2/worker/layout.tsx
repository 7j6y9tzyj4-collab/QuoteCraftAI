"use client";
import type { ReactNode } from "react";
import { House, BriefcaseBusiness, Clock, Receipt, Ellipsis } from "lucide-react";
import Shell, { type TabDef } from "@/components/v2/Shell";
import { portal } from "@/lib/v2/demo2";

// Worker Portal preview. Shows only what a helper may see: own jobs, hours, receipts — no contract values, profit or owner finances.
const TABS: TabDef[] = [
  { href: "/v2/worker", label: "Home", Icon: House },
  { href: "/v2/worker/jobs", label: "Jobs", Icon: BriefcaseBusiness },
  { href: "/v2/worker/hours", label: "Hours", Icon: Clock },
  { href: "/v2/worker/receipts", label: "Receipts", Icon: Receipt },
  { href: "/v2/worker/more", label: "More", Icon: Ellipsis },
];
export default function WorkerLayout({ children }: { children: ReactNode }) {
  return <Shell scope="worker" tabs={TABS} brand={portal.company.name}>{children}</Shell>;
}
