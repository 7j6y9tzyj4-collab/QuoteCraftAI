"use client";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { LayoutDashboard, FileText, CreditCard, Images } from "lucide-react";
import Shell, { type TabDef } from "@/components/v2/Shell";
import type { ClientPortalData } from "@/lib/v2/dto";
import type { Approval } from "@/lib/v2/clientDocs";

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
// What the client approved during this visit (demo): kept in memory only, so the Documents list can show the approved
// amount. Nothing is stored or sent; in the app the approval comes back from the server with the document.
type Approvals = { approved: Record<string, Approval>; approve: (docId: string, a: Approval) => void };
const ApprovalCtx = createContext<Approvals>({ approved: {}, approve: () => {} });
export const useApprovals = () => useContext(ApprovalCtx);

export default function ClientShell({ data, children }: { data: ClientPortalData; children: ReactNode }) {
  const [approved, setApproved] = useState<Record<string, Approval>>({});
  const approve = useCallback((docId: string, a: Approval) => setApproved(x => ({ ...x, [docId]: a })), []);
  const approvals = useMemo(() => ({ approved, approve }), [approved, approve]);
  return <Ctx.Provider value={data}><ApprovalCtx.Provider value={approvals}><Shell scope="client" tabs={TABS} brand={data.company.name} footer={<span>Powered by QuoteMaister</span>}>{children}</Shell></ApprovalCtx.Provider></Ctx.Provider>;
}
