"use client";
import { createContext, useContext, type ReactNode } from "react";
import { House, BriefcaseBusiness, Clock, Receipt, Ellipsis } from "lucide-react";
import Shell, { type TabDef } from "@/components/v2/Shell";
import type { WorkerPortalData } from "@/lib/v2/dto";

// Worker Portal preview. The page receives a WorkerPortalData DTO built on the server side — own jobs, hours and
// receipts only. Contract values, payments, expenses and profit are not in the payload at all.
const TABS: TabDef[] = [
  { href: "/v2/worker", label: "Home", Icon: House },
  { href: "/v2/worker/jobs", label: "Jobs", Icon: BriefcaseBusiness },
  { href: "/v2/worker/hours", label: "Hours", Icon: Clock },
  { href: "/v2/worker/receipts", label: "Receipts", Icon: Receipt },
  { href: "/v2/worker/more", label: "More", Icon: Ellipsis },
];
const Ctx = createContext<WorkerPortalData | null>(null);
export function useWorkerData(): WorkerPortalData {
  const d = useContext(Ctx);
  if (!d) throw new Error("Worker portal data is not available");
  return d;
}
export default function WorkerShell({ data, children }: { data: WorkerPortalData; children: ReactNode }) {
  return <Ctx.Provider value={data}><Shell scope="worker" tabs={TABS} brand={data.company.name}>{children}</Shell></Ctx.Provider>;
}
