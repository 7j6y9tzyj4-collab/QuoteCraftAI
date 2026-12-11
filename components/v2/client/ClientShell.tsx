"use client";
import { createContext, useContext, type ReactNode } from "react";
import { LayoutDashboard, FileText, CreditCard, Images } from "lucide-react";
import Shell, { type TabDef } from "@/components/v2/Shell";
import type { ClientPortalData } from "@/lib/v2/dto";

// Client Portal preview. The contractor's brand comes first; the page receives a ClientPortalData DTO built on the
// server side: the client's own project, contract, payments, shared documents and photos — never costs, profit or wages.
const TABS: TabDef[] = [
  { href: "/v2/client", label: "Overview", Icon: LayoutDashboard },
  { href: "/v2/client/documents", label: "Documents", Icon: FileText, also: ["/v2/client/doc"] },
  { href: "/v2/client/payments", label: "Payments", Icon: CreditCard },
  { href: "/v2/client/photos", label: "Photos", Icon: Images },
];
const Ctx = createContext<ClientPortalData | null>(null);
export function useClientData(): ClientPortalData {
  const d = useContext(Ctx);
  if (!d) throw new Error("Client portal data is not available");
  return d;
}
export default function ClientShell({ data, children }: { data: ClientPortalData; children: ReactNode }) {
  return <Ctx.Provider value={data}><Shell scope="client" tabs={TABS} brand={data.company.name} footer={<span>Powered by QuoteMaister</span>}>{children}</Shell></Ctx.Provider>;
}
